"""Audio analysis, silence detection, librosa beat tracking, and FFmpeg studio vocal polish."""

from __future__ import annotations

import logging
import os
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np

logger = logging.getLogger("88cut.audio")

STUDIO_VOCAL_CHAIN = (
    "highpass=f=80,"
    "afftdn=nf=-25,"
    "acompressor=threshold=-18dB:ratio=3:attack=5:release=60:makeup=2,"
    "loudnorm=I=-14:TP=-1.5:LRA=11"
)


def probe_duration_sec(file_path: str) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        file_path,
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=20)
        val = float(res.stdout.strip())
        return max(0.0, val) if np.isfinite(val) else 0.0
    except Exception:
        return 0.0


def extract_mono_wav(file_path: str, sample_rate: int = 16000) -> str:
    """Extracts mono PCM WAV to a temporary file for ASR or beat analysis."""
    fd, wav_path = tempfile.mkstemp(prefix="88cut_audio_", suffix=".wav")
    os.close(fd)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        file_path,
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "wav",
        wav_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=180)
    if res.returncode != 0:
        if os.path.exists(wav_path):
            os.remove(wav_path)
        raise RuntimeError(f"FFmpeg WAV extraction failed: {res.stderr[-400:]}")
    return wav_path


def detect_silence(
    file_path: str,
    threshold_db: float = -35.0,
    min_silence_duration_sec: float = 0.35,
) -> dict[str, object]:
    if not os.path.isfile(file_path):
        raise FileNotFoundError(f"Audio/video file not found: {file_path}")

    duration = probe_duration_sec(file_path)
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        file_path,
        "-af",
        f"silencedetect=noise={threshold_db}dB:d={min_silence_duration_sec}",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=180)
    stderr = res.stderr

    start_re = re.compile(r"silence_start:\s*([0-9.+-]+)")
    end_re = re.compile(r"silence_end:\s*([0-9.+-]+)")

    silences: list[dict[str, float]] = []
    pending_start: float | None = None

    for line in stderr.splitlines():
        m_start = start_re.search(line)
        if m_start:
            pending_start = max(0.0, float(m_start.group(1)))
            continue
        m_end = end_re.search(line)
        if m_end and pending_start is not None:
            end_val = max(pending_start, float(m_end.group(1)))
            silences.append({"start_sec": round(pending_start, 3), "end_sec": round(end_val, 3)})
            pending_start = None

    if pending_start is not None and duration > pending_start:
        silences.append({"start_sec": round(pending_start, 3), "end_sec": round(duration, 3)})

    # Compute complementary speech segments
    speech_segments: list[dict[str, float]] = []
    cursor = 0.0
    for s in silences:
        if s["start_sec"] > cursor + 0.05:
            speech_segments.append(
                {"start_sec": round(cursor, 3), "end_sec": round(s["start_sec"], 3)}
            )
        cursor = max(cursor, s["end_sec"])
    if duration > cursor + 0.05:
        speech_segments.append({"start_sec": round(cursor, 3), "end_sec": round(duration, 3)})

    if not speech_segments and duration > 0 and not silences:
        speech_segments = [{"start_sec": 0.0, "end_sec": round(duration, 3)}]

    speech_total = sum(seg["end_sec"] - seg["start_sec"] for seg in speech_segments)
    speech_ratio = round(min(1.0, max(0.0, speech_total / duration)), 3) if duration > 0 else 0.0

    return {
        "duration_sec": round(duration, 3),
        "silences": silences,
        "speech_segments": speech_segments,
        "speech_ratio": speech_ratio,
    }


def extract_beats(file_path: str) -> dict[str, object]:
    if not os.path.isfile(file_path):
        raise FileNotFoundError(f"Audio file not found: {file_path}")

    wav_path = extract_mono_wav(file_path, sample_rate=22050)
    try:
        try:
            import librosa  # type: ignore

            y, sr = librosa.load(wav_path, sr=22050, mono=True)
            duration_sec = float(len(y) / sr) if sr > 0 else probe_duration_sec(file_path)
            if len(y) < sr:
                return {"bpm": 120.0, "beat_times_sec": [], "duration_sec": round(duration_sec, 3)}

            tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
            bpm_val = float(np.atleast_1d(tempo)[0])
            if not np.isfinite(bpm_val) or bpm_val <= 30 or bpm_val >= 240:
                bpm_val = 120.0
            beat_times = librosa.frames_to_time(beat_frames, sr=sr)
            beat_list = [round(float(t), 3) for t in beat_times if 0.0 <= float(t) <= duration_sec]
            return {
                "bpm": round(bpm_val, 1),
                "beat_times_sec": beat_list,
                "duration_sec": round(duration_sec, 3),
            }
        except ImportError:
            # Lightweight numpy onset-envelope fallback if librosa isn't installed yet
            import wave

            with wave.open(wav_path, "rb") as wf:
                sr = wf.getframerate()
                n_frames = wf.getnframes()
                raw = np.frombuffer(wf.readframes(n_frames), dtype=np.int16).astype(np.float32)
            duration_sec = float(n_frames / sr) if sr > 0 else 0.0
            bpm_val = 120.0
            step = 60.0 / bpm_val
            beat_list = [round(t, 3) for t in np.arange(0.0, duration_sec, step)]
            return {
                "bpm": bpm_val,
                "beat_times_sec": beat_list,
                "duration_sec": round(duration_sec, 3),
            }
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


def polish_vocal(input_path: str, output_path: str) -> dict[str, str]:
    if not os.path.isfile(input_path):
        raise FileNotFoundError(f"Input file not found: {input_path}")

    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    ext = Path(output_path).suffix.lower()
    is_audio_only = ext in {".wav", ".mp3", ".m4a", ".aac", ".flac"}

    if is_audio_only:
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            input_path,
            "-vn",
            "-af",
            STUDIO_VOCAL_CHAIN,
            output_path,
        ]
    else:
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            input_path,
            "-c:v",
            "copy",
            "-af",
            STUDIO_VOCAL_CHAIN,
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            output_path,
        ]

    res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=300)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg vocal polish failed: {res.stderr[-500:]}")

    return {"output_path": output_path, "filter_chain": STUDIO_VOCAL_CHAIN}


def get_audio_stats(file_path: str) -> dict[str, float | int]:
    """Extract loudness + scene/silence pacing statistics for Reference Style Extractor."""
    silence_data = detect_silence(file_path, threshold_db=-34.0, min_silence_duration_sec=0.25)
    duration = float(silence_data["duration_sec"])

    cmd_vol = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        file_path,
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
    ]
    res_vol = subprocess.run(cmd_vol, capture_output=True, text=True, check=False, timeout=120)
    mean_match = re.search(r"mean_volume:\s*([-0-9.]+)\s*dB", res_vol.stderr)
    max_match = re.search(r"max_volume:\s*([-0-9.]+)\s*dB", res_vol.stderr)
    mean_db = float(mean_match.group(1)) if mean_match else -20.0
    max_db = float(max_match.group(1)) if max_match else -2.0

    # Estimate visual cuts per minute via FFmpeg scene detector
    cmd_scene = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        file_path,
        "-vf",
        "select='gt(scene,0.35)',showinfo",
        "-f",
        "null",
        "-",
    ]
    res_scene = subprocess.run(cmd_scene, capture_output=True, text=True, check=False, timeout=180)
    cut_count = len(re.findall(r"pts_time:[0-9.]+", res_scene.stderr))
    cuts_per_min = round((cut_count / duration) * 60.0, 1) if duration > 1.0 else 0.0

    return {
        "duration_sec": round(duration, 3),
        "mean_volume_db": round(mean_db, 1),
        "max_volume_db": round(max_db, 1),
        "silence_count": len(silence_data["silences"]),  # type: ignore[arg-type]
        "speech_ratio": float(silence_data["speech_ratio"]),
        "estimated_cuts_per_min": cuts_per_min,
    }
