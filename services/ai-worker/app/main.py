"""88CUT Offline AI Worker — FastAPI Entrypoint."""

from __future__ import annotations

import logging
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.config import config
from app.schemas import (
    AnalyzeBRollRequest,
    AnalyzeBRollResponse,
    AsrTranscribeRequest,
    AsrTranscribeResponse,
    AudioBeatsRequest,
    AudioBeatsResponse,
    AudioPolishRequest,
    AudioPolishResponse,
    AudioSilenceRequest,
    AudioSilenceResponse,
    AudioStatsRequest,
    AudioStatsResponse,
    CleanupRequest,
    CleanupResponse,
    FaceTrackRequest,
    FaceTrackResponse,
)
from app.services.asr import transcribe_file
from app.services.audio import detect_silence, extract_beats, get_audio_stats, polish_vocal
from app.services.broll import analyze_and_match_broll
from app.services.facetrack import track_face_centers
from app.services.memory import cleanup_memory, list_loaded_models

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("88cut.worker")

app = FastAPI(
    title="88CUT Offline AI Worker",
    version="1.0.0",
    description="Zero-cost local Thai/English ASR, B-Roll semantic matching, Face-Track Reframe, and Audio Mastering.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "88cut-ai-worker",
        "loaded_models": list_loaded_models(),
        **config.capabilities(),
    }


@app.post("/asr/transcribe", response_model=AsrTranscribeResponse)
def api_asr_transcribe(req: AsrTranscribeRequest) -> AsrTranscribeResponse:
    try:
        result = transcribe_file(
            file_path=req.file_path,
            engine=req.engine,
            language=req.language,
            fillers=req.fillers,
            detect_retakes=req.detect_retakes,
        )
        return AsrTranscribeResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("ASR transcription error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/media/analyze-broll", response_model=AnalyzeBRollResponse)
def api_analyze_broll(req: AnalyzeBRollRequest) -> AnalyzeBRollResponse:
    try:
        result = analyze_and_match_broll(
            clips=[c.model_dump() for c in req.clips],
            transcript_chunks=[t.model_dump() for t in req.transcript_chunks],
            min_match_score=req.min_match_score,
        )
        return AnalyzeBRollResponse(**result)
    except Exception as exc:
        logger.exception("B-Roll analysis error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/media/face-track", response_model=FaceTrackResponse)
def api_face_track(req: FaceTrackRequest) -> FaceTrackResponse:
    try:
        result = track_face_centers(
            file_path=req.file_path,
            sample_fps=req.sample_fps,
            target_fps=req.target_fps,
            smoothing_alpha=req.smoothing_alpha,
        )
        return FaceTrackResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Face-track error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/audio/beats", response_model=AudioBeatsResponse)
def api_audio_beats(req: AudioBeatsRequest) -> AudioBeatsResponse:
    try:
        result = extract_beats(req.file_path)
        return AudioBeatsResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Beat extraction error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/audio/silence", response_model=AudioSilenceResponse)
def api_audio_silence(req: AudioSilenceRequest) -> AudioSilenceResponse:
    try:
        result = detect_silence(
            file_path=req.file_path,
            threshold_db=req.threshold_db,
            min_silence_duration_sec=req.min_silence_duration_sec,
        )
        return AudioSilenceResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Silence detection error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/audio/polish", response_model=AudioPolishResponse)
def api_audio_polish(req: AudioPolishRequest) -> AudioPolishResponse:
    try:
        result = polish_vocal(req.input_path, req.output_path)
        return AudioPolishResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Audio polish error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/audio/stats", response_model=AudioStatsResponse)
def api_audio_stats(req: AudioStatsRequest) -> AudioStatsResponse:
    try:
        result = get_audio_stats(req.file_path)
        return AudioStatsResponse(**result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Audio stats error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/system/cleanup", response_model=CleanupResponse)
def api_system_cleanup(req: CleanupRequest | None = None) -> CleanupResponse:
    payload = req or CleanupRequest()
    result = cleanup_memory(unload_models=payload.unload_models)
    return CleanupResponse(**result)
