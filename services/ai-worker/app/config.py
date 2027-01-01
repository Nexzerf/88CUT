"""Configuration & hardware capability detection for 88CUT Offline AI Worker."""

from __future__ import annotations

import importlib.util
import os
import shutil
from dataclasses import dataclass, field


def _has_package(pkg_name: str) -> bool:
    return importlib.util.find_spec(pkg_name) is not None


def detect_device() -> tuple[str, str]:
    """Detect CUDA GPU availability without crashing if torch is absent."""
    if os.environ.get("FORCE_CPU", "").lower() in ("1", "true", "yes"):
        return ("cpu", "int8")
    if _has_package("torch"):
        try:
            import torch  # type: ignore

            if torch.cuda.is_available():
                return ("cuda", "float16")
        except Exception:
            pass
    return ("cpu", "int8")


@dataclass
class WorkerConfig:
    host: str = os.environ.get("AI_WORKER_HOST", "127.0.0.1")
    port: int = int(os.environ.get("AI_WORKER_PORT", "8001"))
    storage_root: str = os.environ.get("STORAGE_ROOT", "../../storage")
    default_asr_engine: str = os.environ.get("ASR_DEFAULT_ENGINE", "thonburian-whisper")
    thonburian_model: str = os.environ.get(
        "THONBURIAN_MODEL", "biodatlab/whisper-th-medium-combined"
    )
    faster_whisper_model: str = os.environ.get("FASTER_WHISPER_MODEL", "medium")
    sherpa_model_dir: str = os.environ.get(
        "SHERPA_MODEL_DIR", "../../storage/models/sherpa-onnx-thai-zipformer"
    )
    clip_model_name: str = os.environ.get(
        "CLIP_MODEL_NAME", "sentence-transformers/clip-ViT-B-32-multilingual-v1"
    )
    default_thai_fillers: list[str] = field(
        default_factory=lambda: [
            "เอ่อ",
            "อ่า",
            "อืม",
            "แบบว่า",
            "คือแบบ",
            "เอ้อ",
            "อื้อ",
            "เอิ่ม",
        ]
    )

    def capabilities(self) -> dict[str, object]:
        device, compute_type = detect_device()
        return {
            "device": device,
            "compute_type": compute_type,
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "ffprobe": shutil.which("ffprobe") is not None,
            "backends": {
                "thonburian_whisper": _has_package("transformers") and _has_package("torch"),
                "faster_whisper": _has_package("faster_whisper"),
                "sherpa_onnx": _has_package("sherpa_onnx"),
                "pythainlp": _has_package("pythainlp"),
                "librosa": _has_package("librosa"),
                "mediapipe": _has_package("mediapipe"),
                "opencv": _has_package("cv2"),
                "multilingual_clip": _has_package("sentence_transformers") and _has_package("torch"),
            },
        }


config = WorkerConfig()
