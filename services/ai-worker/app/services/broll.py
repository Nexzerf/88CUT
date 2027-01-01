"""Offline A-Roll/B-Roll classification (MediaPipe + speech ratio) and Multilingual CLIP matching."""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from app.config import config, detect_device
from app.services.audio import detect_silence, probe_duration_sec
from app.services.memory import get_cached_model, set_cached_model

logger = logging.getLogger("88cut.broll")


def _extract_keyframes(video_path: str, max_frames: int = 12) -> tuple[str, list[tuple[float, str]]]:
    """
    Extracts keyframes via FFmpeg scene detection (select='gt(scene,0.35)'),
    falling back to periodic 2-second sampling if scene cuts are sparse.
    """
    tmp_dir = tempfile.mkdtemp(prefix="88cut_kf_")
    duration = probe_duration_sec(video_path)

    # First try scene detection
    scene_cmd = [
        "ffmpeg",
        "-hide_banner",
        "-y",
        "-i",
        video_path,
        "-vf",
        "select='gt(scene,0.35)',scale=384:-2,showinfo",
        "-vsync",
        "vfr",
        "-frames:v",
        str(max_frames),
        os.path.join(tmp_dir, "scene_%03d.jpg"),
    ]
    res = subprocess.run(scene_cmd, capture_output=True, text=True, check=False, timeout=90)
    pts_times = [float(m) for m in re.findall(r"pts_time:([0-9.]+)", res.stderr)]
    files = sorted(Path(tmp_dir).glob("scene_*.jpg"))

    frames: list[tuple[float, str]] = []
    if len(files) >= 2:
        for idx, fp in enumerate(files):
            t = pts_times[idx] if idx < len(pts_times) else idx * 2.0
            frames.append((round(t, 2), str(fp)))
        return tmp_dir, frames

    # Fallback: sample every 2 seconds (or evenly across clip)
    step = max(1.0, min(2.0, duration / max(1, min(max_frames, 6)))) if duration > 0 else 2.0
    fps_expr = f"fps=1/{step:.3f},scale=384:-2"
    periodic_cmd = [
        "ffmpeg",
        "-hide_banner",
        "-y",
        "-i",
        video_path,
        "-vf",
        fps_expr,
        "-frames:v",
        str(max_frames),
        os.path.join(tmp_dir, "frame_%03d.jpg"),
    ]
    subprocess.run(periodic_cmd, capture_output=True, text=True, check=False, timeout=90)
    p_files = sorted(Path(tmp_dir).glob("frame_*.jpg"))
    for idx, fp in enumerate(p_files):
        frames.append((round(idx * step, 2), str(fp)))
    return tmp_dir, frames


def _estimate_face_ratio(frame_paths: list[str]) -> float:
    if not frame_paths:
        return 0.0
    try:
        import mediapipe as mp  # type: ignore

        face_detector = mp.solutions.face_detection.FaceDetection(
            model_selection=0, min_detection_confidence=0.5
        )
        detected = 0
        try:
            for fp in frame_paths:
                img = np.array(Image.open(fp).convert("RGB"))
                res = face_detector.process(img)
                if res.detections:
                    detected += 1
        finally:
            face_detector.close()
        return round(detected / len(frame_paths), 3)
    except Exception:
        return 0.0


def _load_clip_models() -> tuple[Any, Any] | None:
    cache_key = f"multilingual-clip:{config.clip_model_name}"
    cached = get_cached_model(cache_key)
    if cached is not None:
        return cached
    try:
        from sentence_transformers import SentenceTransformer  # type: ignore

        device, _ = detect_device()
        logger.info(
            "Loading Multilingual CLIP '%s' + image encoder 'clip-ViT-B-32' on %s...",
            config.clip_model_name,
            device,
        )
        text_model = SentenceTransformer(config.clip_model_name, device=device)
        img_model = SentenceTransformer("clip-ViT-B-32", device=device)
        pair = (text_model, img_model)
        set_cached_model(cache_key, pair)
        return pair
    except Exception as exc:
        logger.warning("Multilingual CLIP unavailable: %s", exc)
        return None


def analyze_and_match_broll(
    clips: list[dict[str, Any]],
    transcript_chunks: list[dict[str, Any]],
    min_match_score: float = 0.22,
) -> dict[str, Any]:
    classifications: list[dict[str, Any]] = []
    broll_frames: list[dict[str, Any]] = []
    temp_dirs: list[str] = []
    warnings: list[str] = []

    try:
        for clip in clips:
            clip_id = str(clip["id"])
            file_path = str(clip["file_path"])
            hint_role = clip.get("hint_role")
            if not os.path.isfile(file_path):
                warnings.append(f"Clip missing on disk: {file_path}")
                continue

            duration = probe_duration_sec(file_path)
            silence_info = detect_silence(file_path, threshold_db=-36.0, min_silence_duration_sec=0.4)
            speech_ratio = float(silence_info["speech_ratio"])

            tmp_dir, keyframes = _extract_keyframes(file_path, max_frames=10)
            temp_dirs.append(tmp_dir)
            face_ratio = _estimate_face_ratio([fp for _, fp in keyframes])

            if hint_role in ("a-roll", "b-roll"):
                role = hint_role
            else:
                # Talking head A-Roll has strong speech ratio and/or visible speaker face
                if speech_ratio >= 0.35 and (face_ratio >= 0.25 or speech_ratio >= 0.55):
                    role = "a-roll"
                else:
                    role = "b-roll"

            classifications.append(
                {
                    "id": clip_id,
                    "role": role,
                    "face_ratio": face_ratio,
                    "speech_ratio": speech_ratio,
                    "duration_sec": round(duration, 2),
                    "keyframe_times_sec": [t for t, _ in keyframes],
                }
            )

            if role == "b-roll":
                for t_sec, fp in keyframes:
                    broll_frames.append(
                        {
                            "clip_id": clip_id,
                            "time_sec": t_sec,
                            "duration_sec": duration,
                            "frame_path": fp,
                            "filename": Path(file_path).stem.lower(),
                        }
                    )

        matches: list[dict[str, Any]] = []
        used_clip_model = False

        if broll_frames and transcript_chunks:
            models = _load_clip_models()
            if models is not None:
                text_model, img_model = models
                used_clip_model = True
                texts = [str(c["text"]) for c in transcript_chunks]
                images = [Image.open(bf["frame_path"]).convert("RGB") for bf in broll_frames]

                text_emb = text_model.encode(texts, normalize_embeddings=True, convert_to_numpy=True)
                img_emb = img_model.encode(images, normalize_embeddings=True, convert_to_numpy=True)
                sim_matrix = np.matmul(text_emb, img_emb.T)

                for i, chunk in enumerate(transcript_chunks):
                    scores = sim_matrix[i]
                    best_idx = int(np.argmax(scores))
                    best_score = float(scores[best_idx])
                    if best_score >= min_match_score:
                        bf = broll_frames[best_idx]
                        clip_dur = max(1.0, float(bf["duration_sec"]))
                        src_start = max(0.0, min(float(bf["time_sec"]), max(0.0, clip_dur - 2.5)))
                        src_end = min(clip_dur, src_start + 3.0)
                        matches.append(
                            {
                                "chunk_id": str(chunk["id"]),
                                "clip_id": str(bf["clip_id"]),
                                "source_start_sec": round(src_start, 2),
                                "source_end_sec": round(src_end, 2),
                                "score": round(max(0.0, min(1.0, best_score)), 3),
                                "reason": f"CLIP semantic match ({best_score:.2f}) for '{str(chunk['text'])[:36]}'",
                            }
                        )
            else:
                warnings.append(
                    "Multilingual CLIP not installed; using deterministic B-roll round-robin distribution."
                )
                unique_broll_ids = list(dict.fromkeys(bf["clip_id"] for bf in broll_frames))
                for idx, chunk in enumerate(transcript_chunks):
                    if idx % 2 != 0:
                        continue
                    chosen_id = unique_broll_ids[idx % len(unique_broll_ids)]
                    candidates = [bf for bf in broll_frames if bf["clip_id"] == chosen_id]
                    bf = candidates[min(len(candidates) - 1, idx % len(candidates))]
                    clip_dur = max(1.0, float(bf["duration_sec"]))
                    src_start = max(0.0, min(float(bf["time_sec"]), max(0.0, clip_dur - 2.5)))
                    src_end = min(clip_dur, src_start + 3.0)
                    matches.append(
                        {
                            "chunk_id": str(chunk["id"]),
                            "clip_id": str(chosen_id),
                            "source_start_sec": round(src_start, 2),
                            "source_end_sec": round(src_end, 2),
                            "score": 0.45,
                            "reason": f"Visual B-roll cutaway ({bf['filename']})",
                        }
                    )

        return {
            "classifications": classifications,
            "matches": matches,
            "used_clip_model": used_clip_model,
            "warnings": warnings,
        }
    finally:
        for td in temp_dirs:
            shutil.rmtree(td, ignore_errors=True)
