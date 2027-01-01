"""Pydantic schemas for 88CUT Offline AI Worker API."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class AsrWord(BaseModel):
    word: str
    start_sec: float
    end_sec: float
    is_filler: bool = False
    confidence: float = 1.0


class AsrSegment(BaseModel):
    id: str
    start_sec: float
    end_sec: float
    text: str
    is_retake: bool = False
    retake_of_id: Optional[str] = None
    words: list[AsrWord] = Field(default_factory=list)


class AsrTranscribeRequest(BaseModel):
    file_path: str
    engine: Literal["thonburian-whisper", "faster-whisper", "sherpa-onnx-zipformer"] = (
        "thonburian-whisper"
    )
    language: str = "th"
    fillers: list[str] = Field(
        default_factory=lambda: ["เอ่อ", "อ่า", "อืม", "แบบว่า", "คือแบบ", "เอ้อ", "อื้อ"]
    )
    detect_retakes: bool = True


class AsrTranscribeResponse(BaseModel):
    engine_used: str
    language: str
    duration_sec: float
    segments: list[AsrSegment]
    warnings: list[str] = Field(default_factory=list)


class ClipInput(BaseModel):
    id: str
    file_path: str
    hint_role: Optional[Literal["a-roll", "b-roll", "unclassified"]] = None


class TranscriptChunkInput(BaseModel):
    id: str
    start_sec: float
    end_sec: float
    text: str


class AnalyzeBRollRequest(BaseModel):
    clips: list[ClipInput]
    transcript_chunks: list[TranscriptChunkInput] = Field(default_factory=list)
    min_match_score: float = 0.22


class ClipClassification(BaseModel):
    id: str
    role: Literal["a-roll", "b-roll"]
    face_ratio: float
    speech_ratio: float
    duration_sec: float
    keyframe_times_sec: list[float] = Field(default_factory=list)


class BRollMatch(BaseModel):
    chunk_id: str
    clip_id: str
    source_start_sec: float
    source_end_sec: float
    score: float
    reason: str


class AnalyzeBRollResponse(BaseModel):
    classifications: list[ClipClassification]
    matches: list[BRollMatch]
    used_clip_model: bool
    warnings: list[str] = Field(default_factory=list)


class FaceTrackRequest(BaseModel):
    file_path: str
    sample_fps: float = 5.0
    target_fps: int = 30
    smoothing_alpha: float = 0.22


class FaceTrackPoint(BaseModel):
    frame: int
    time_sec: float
    center_x_percent: float


class FaceTrackResponse(BaseModel):
    keyframes: list[FaceTrackPoint]
    face_detected_ratio: float
    used_mediapipe: bool


class AudioBeatsRequest(BaseModel):
    file_path: str


class AudioBeatsResponse(BaseModel):
    bpm: float
    beat_times_sec: list[float]
    duration_sec: float


class AudioSilenceRequest(BaseModel):
    file_path: str
    threshold_db: float = -35.0
    min_silence_duration_sec: float = 0.35


class TimeInterval(BaseModel):
    start_sec: float
    end_sec: float


class AudioSilenceResponse(BaseModel):
    duration_sec: float
    silences: list[TimeInterval]
    speech_segments: list[TimeInterval]
    speech_ratio: float


class AudioPolishRequest(BaseModel):
    input_path: str
    output_path: str


class AudioPolishResponse(BaseModel):
    output_path: str
    filter_chain: str


class AudioStatsRequest(BaseModel):
    file_path: str


class AudioStatsResponse(BaseModel):
    duration_sec: float
    mean_volume_db: float
    max_volume_db: float
    silence_count: int
    speech_ratio: float
    estimated_cuts_per_min: float


class CleanupRequest(BaseModel):
    unload_models: bool = False


class CleanupResponse(BaseModel):
    gc_collected: int
    cuda_cleared: bool
    unloaded_models: list[str]
