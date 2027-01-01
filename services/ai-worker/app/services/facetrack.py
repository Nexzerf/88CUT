"""MediaPipe Face-Track Auto Reframe (5fps detection + exponential smoothing)."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from app.services.audio import probe_duration_sec

logger = logging.getLogger("88cut.facetrack")


def track_face_centers(
    file_path: str,
    sample_fps: float = 5.0,
    target_fps: int = 30,
    smoothing_alpha: float = 0.22,
) -> dict[str, Any]:
    if not os.path.isfile(file_path):
        raise FileNotFoundError(f"Video file not found: {file_path}")

    duration = probe_duration_sec(file_path)
    tmp_dir = tempfile.mkdtemp(prefix="88cut_ft_")

    try:
        # Sample frames at 5fps (downscaled for high throughput)
        cmd = [
            "ffmpeg",
            "-hide_banner",
            "-y",
            "-i",
            file_path,
            "-vf",
            f"fps={sample_fps},scale=320:-2",
            os.path.join(tmp_dir, "f_%05d.jpg"),
        ]
        subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=180)
        frames = sorted(Path(tmp_dir).glob("f_*.jpg"))

        if not frames:
            return {
                "keyframes": [{"frame": 0, "time_sec": 0.0, "center_x_percent": 50.0}],
                "face_detected_ratio": 0.0,
                "used_mediapipe": False,
            }

        raw_centers: list[float | None] = []
        used_mediapipe = False

        try:
            import mediapipe as mp  # type: ignore

            used_mediapipe = True
            detector = mp.solutions.face_detection.FaceDetection(
                model_selection=0, min_detection_confidence=0.45
            )
            try:
                for fp in frames:
                    img = np.array(Image.open(fp).convert("RGB"))
                    res = detector.process(img)
                    if res.detections:
                        # Pick largest/most confident face
                        best = max(
                            res.detections,
                            key=lambda d: (
                                d.location_data.relative_bounding_box.width
                                * d.location_data.relative_bounding_box.height
                            ),
                        )
                        bbox = best.location_data.relative_bounding_box
                        cx = (bbox.xmin + bbox.width * 0.5) * 100.0
                        raw_centers.append(float(np.clip(cx, 15.0, 85.0)))
                    else:
                        raw_centers.append(None)
            finally:
                detector.close()
        except Exception as exc:
            logger.warning("MediaPipe face detection unavailable (%s); centering at 50%%.", exc)
            raw_centers = [None] * len(frames)

        detected_count = sum(1 for c in raw_centers if c is not None)
        face_ratio = round(detected_count / len(raw_centers), 3)

        # Exponential smoothing with hold-last-known-face on temporary occlusions
        smoothed = 50.0
        keyframes: list[dict[str, Any]] = []
        for idx, val in enumerate(raw_centers):
            t_sec = min(duration, idx / sample_fps) if duration > 0 else idx / sample_fps
            if val is not None:
                smoothed = smoothing_alpha * val + (1.0 - smoothing_alpha) * smoothed
            frame_idx = int(round(t_sec * target_fps))
            # Thin keyframes slightly when movement is < 0.8% to keep TimelineJSON compact
            if (
                not keyframes
                or idx == len(raw_centers) - 1
                or abs(keyframes[-1]["center_x_percent"] - smoothed) >= 0.8
                or frame_idx - keyframes[-1]["frame"] >= target_fps
            ):
                keyframes.append(
                    {
                        "frame": frame_idx,
                        "time_sec": round(t_sec, 3),
                        "center_x_percent": round(float(smoothed), 2),
                    }
                )

        return {
            "keyframes": keyframes,
            "face_detected_ratio": face_ratio,
            "used_mediapipe": used_mediapipe,
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
