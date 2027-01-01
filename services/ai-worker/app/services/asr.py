"""Offline Thai/English ASR engines + pythainlp segmentation + retake & filler detection."""

from __future__ import annotations

import difflib
import logging
import os
import re
from pathlib import Path
from typing import Any

from app.config import config, detect_device
from app.services.audio import detect_silence, extract_mono_wav, probe_duration_sec
from app.services.memory import get_cached_model, set_cached_model

logger = logging.getLogger("88cut.asr")


def segment_thai_text(text: str) -> list[str]:
    """Segments Thai + English text so subtitles never break mid-Thai-word."""
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    try:
        from pythainlp.tokenize import word_tokenize  # type: ignore

        raw_tokens = word_tokenize(cleaned, engine="newmm", keep_whitespace=False)
        tokens = [t.strip() for t in raw_tokens if t and t.strip()]
        if tokens:
            return tokens
    except Exception:
        pass
    # Fallback regex splitting whitespace and punctuation while keeping Thai runs intact
    return [tok for tok in re.findall(r"[A-Za-z0-9']+|[ก-๛]+|[^\s]", cleaned) if tok.strip()]


def align_words_to_interval(
    text: str,
    start_sec: float,
    end_sec: float,
    fillers: set[str],
    raw_words: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """
    Produces word-level timestamps segmented cleanly by pythainlp.
    If raw Whisper word timestamps exist, splits any multi-word Thai chunk proportionally.
    """
    duration = max(0.05, end_sec - start_sec)
    aligned: list[dict[str, Any]] = []

    if raw_words:
        for rw in raw_words:
            w_text = str(rw.get("word", "")).strip()
            if not w_text:
                continue
            w_start = float(rw.get("start", start_sec))
            w_end = max(w_start + 0.04, float(rw.get("end", w_start + 0.1)))
            sub_tokens = segment_thai_text(w_text)
            if not sub_tokens:
                continue
            total_chars = sum(max(1, len(t)) for t in sub_tokens)
            cursor = w_start
            span = max(0.04, w_end - w_start)
            for tok in sub_tokens:
                share = (max(1, len(tok)) / total_chars) * span
                tok_end = min(w_end, cursor + share)
                aligned.append(
                    {
                        "word": tok,
                        "start_sec": round(cursor, 3),
                        "end_sec": round(max(cursor + 0.03, tok_end), 3),
                        "is_filler": _is_filler_word(tok, fillers),
                        "confidence": round(float(rw.get("probability", 1.0)), 3),
                    }
                )
                cursor = tok_end
        if aligned:
            return aligned

    tokens = segment_thai_text(text)
    if not tokens:
        return []
    total_chars = sum(max(1, len(t)) for t in tokens)
    cursor = start_sec
    for tok in tokens:
        share = (max(1, len(tok)) / total_chars) * duration
        tok_end = min(end_sec, cursor + share)
        aligned.append(
            {
                "word": tok,
                "start_sec": round(cursor, 3),
                "end_sec": round(max(cursor + 0.03, tok_end), 3),
                "is_filler": _is_filler_word(tok, fillers),
                "confidence": 1.0,
            }
        )
        cursor = tok_end
    return aligned


def _is_filler_word(word: str, fillers: set[str]) -> bool:
    norm = re.sub(r"[^\wก-๛]", "", word).strip().lower()
    if not norm:
        return False
    if norm in fillers:
        return True
    # Catch elongated Thai fillers like เอ่อออ, อ่าาา, อืมมม
    collapsed = re.sub(r"(.)\1{1,}", r"\1", norm)
    for f in fillers:
        f_collapsed = re.sub(r"(.)\1{1,}", r"\1", f)
        if collapsed == f_collapsed and len(norm) >= 2:
            return True
    return False


def _normalize_for_retake(text: str, fillers: set[str]) -> str:
    tokens = [t for t in segment_thai_text(text.lower()) if not _is_filler_word(t, fillers)]
    joined = "".join(re.sub(r"[^\wก-๛]", "", t) for t in tokens)
    return joined


def flag_retakes(segments: list[dict[str, Any]], fillers: set[str]) -> list[dict[str, Any]]:
    """
    Detects repeated/similar consecutive Thai sentences (similarity > 0.72 within 12s)
    and flags the earlier take(s) as is_retake=True so the final clean take is preserved.
    """
    for i in range(len(segments)):
        cur = segments[i]
        cur_norm = _normalize_for_retake(cur["text"], fillers)
        if len(cur_norm) < 6:
            continue
        for j in range(i + 1, min(len(segments), i + 4)):
            nxt = segments[j]
            gap = float(nxt["start_sec"]) - float(cur["end_sec"])
            if gap > 12.0:
                break
            nxt_norm = _normalize_for_retake(nxt["text"], fillers)
            if len(nxt_norm) < 6:
                continue
            sim = difflib.SequenceMatcher(None, cur_norm, nxt_norm).ratio()
            # Also catch aborted starts where earlier take is a prefix of the next clean take
            prefix_match = (
                len(cur_norm) >= 8
                and len(nxt_norm) >= len(cur_norm)
                and nxt_norm.startswith(cur_norm[: max(8, int(len(cur_norm) * 0.8))])
            )
            if sim > 0.72 or prefix_match:
                cur["is_retake"] = True
                cur["retake_of_id"] = nxt["id"]
                break
    return segments


def _transcribe_faster_whisper(wav_path: str, language: str) -> list[dict[str, Any]]:
    from faster_whisper import WhisperModel  # type: ignore

    device, compute_type = detect_device()
    model_size = config.faster_whisper_model
    cache_key = f"faster-whisper:{model_size}:{device}:{compute_type}"
    model = get_cached_model(cache_key)
    if model is None:
        logger.info(
            "Loading faster-whisper model '%s' on %s (%s). First run downloads weights...",
            model_size,
            device,
            compute_type,
        )
        model = WhisperModel(model_size, device=device, compute_type=compute_type)
        set_cached_model(cache_key, model)
        logger.info("Loaded faster-whisper model '%s' successfully.", model_size)

    segments_iter, _info = model.transcribe(
        wav_path,
        language=language if language != "auto" else None,
        word_timestamps=True,
        vad_filter=True,
    )
    results: list[dict[str, Any]] = []
    for seg in segments_iter:
        raw_words = []
        if seg.words:
            for w in seg.words:
                raw_words.append(
                    {
                        "word": w.word,
                        "start": float(w.start),
                        "end": float(w.end),
                        "probability": float(getattr(w, "probability", 1.0)),
                    }
                )
        results.append(
            {
                "start_sec": float(seg.start),
                "end_sec": float(seg.end),
                "text": seg.text.strip(),
                "raw_words": raw_words,
            }
        )
    return results


def _transcribe_thonburian_whisper(wav_path: str, language: str) -> list[dict[str, Any]]:
    import torch  # type: ignore
    from transformers import pipeline  # type: ignore

    device, _compute_type = detect_device()
    model_id = config.thonburian_model
    cache_key = f"thonburian:{model_id}:{device}"
    pipe = get_cached_model(cache_key)
    if pipe is None:
        logger.info(
            "Loading Thonburian Whisper '%s' on %s. First run downloads model weights...",
            model_id,
            device,
        )
        pipe = pipeline(
            task="automatic-speech-recognition",
            model=model_id,
            chunk_length_s=30,
            device=0 if device == "cuda" else -1,
            torch_dtype=torch.float16 if device == "cuda" else torch.float32,
        )
        set_cached_model(cache_key, pipe)
        logger.info("Loaded Thonburian Whisper '%s' successfully.", model_id)

    generate_kwargs = {"task": "transcribe"}
    if language and language != "auto":
        generate_kwargs["language"] = "thai" if language == "th" else language

    output = pipe(wav_path, return_timestamps=True, generate_kwargs=generate_kwargs)
    chunks = output.get("chunks") if isinstance(output, dict) else None
    results: list[dict[str, Any]] = []
    if chunks:
        for ch in chunks:
            ts = ch.get("timestamp") or (0.0, 0.0)
            s_sec = float(ts[0] or 0.0)
            e_sec = float(ts[1] if ts[1] is not None else s_sec + 2.5)
            txt = str(ch.get("text", "")).strip()
            if txt:
                results.append(
                    {"start_sec": s_sec, "end_sec": max(s_sec + 0.1, e_sec), "text": txt}
                )
    elif isinstance(output, dict) and output.get("text"):
        dur = probe_duration_sec(wav_path)
        results.append({"start_sec": 0.0, "end_sec": max(0.5, dur), "text": str(output["text"]).strip()})
    return results


def _transcribe_sherpa_zipformer(wav_path: str) -> list[dict[str, Any]]:
    import sherpa_onnx  # type: ignore
    import soundfile as sf  # type: ignore

    model_dir = Path(config.sherpa_model_dir)
    if not model_dir.exists():
        raise FileNotFoundError(
            f"Sherpa-ONNX Thai Zipformer model directory not found at '{model_dir}'. "
            "Download a Thai Zipformer ONNX model into SHERPA_MODEL_DIR or switch ASR engine."
        )

    cache_key = f"sherpa:{model_dir}"
    recognizer = get_cached_model(cache_key)
    if recognizer is None:
        encoder = next(model_dir.glob("*encoder*.onnx"), None)
        decoder = next(model_dir.glob("*decoder*.onnx"), None)
        joiner = next(model_dir.glob("*joiner*.onnx"), None)
        tokens = next(model_dir.glob("*tokens*.txt"), None)
        if not (encoder and decoder and joiner and tokens):
            raise FileNotFoundError(
                f"Expected encoder/decoder/joiner .onnx and tokens.txt inside '{model_dir}'."
            )
        logger.info("Loading Sherpa-ONNX Zipformer from %s...", model_dir)
        recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            tokens=str(tokens),
            encoder=str(encoder),
            decoder=str(decoder),
            joiner=str(joiner),
            num_threads=max(1, (os.cpu_count() or 2) // 2),
            provider="cpu",
        )
        set_cached_model(cache_key, recognizer)

    audio, sr = sf.read(wav_path, dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)

    # Chunk by speech intervals so Zipformer produces crisp timed segments
    silence_info = detect_silence(wav_path, threshold_db=-35.0, min_silence_duration_sec=0.35)
    speech_segments: list[dict[str, float]] = silence_info["speech_segments"]  # type: ignore[assignment]

    results: list[dict[str, Any]] = []
    for seg in speech_segments:
        s_idx = max(0, int(seg["start_sec"] * sr))
        e_idx = min(len(audio), int(seg["end_sec"] * sr))
        if e_idx - s_idx < int(0.15 * sr):
            continue
        stream = recognizer.create_stream()
        stream.accept_waveform(sr, audio[s_idx:e_idx])
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            results.append(
                {
                    "start_sec": seg["start_sec"],
                    "end_sec": seg["end_sec"],
                    "text": text,
                }
            )
    return results


def transcribe_file(
    file_path: str,
    engine: str = "thonburian-whisper",
    language: str = "th",
    fillers: list[str] | None = None,
    detect_retakes: bool = True,
) -> dict[str, Any]:
    if not os.path.isfile(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    duration_sec = probe_duration_sec(file_path)
    filler_set = {f.strip().lower() for f in (fillers or config.default_thai_fillers) if f.strip()}
    warnings: list[str] = []

    wav_path = extract_mono_wav(file_path, sample_rate=16000)
    raw_segments: list[dict[str, Any]] = []
    engine_used = engine

    try:
        # Try requested engine first, then cleanly fallback to other installed local ASR engines
        engine_order = [engine]
        for fallback in ("faster-whisper", "thonburian-whisper", "sherpa-onnx-zipformer"):
            if fallback not in engine_order:
                engine_order.append(fallback)

        last_err: str | None = None
        for candidate in engine_order:
            try:
                if candidate == "thonburian-whisper":
                    raw_segments = _transcribe_thonburian_whisper(wav_path, language)
                elif candidate == "faster-whisper":
                    raw_segments = _transcribe_faster_whisper(wav_path, language)
                elif candidate == "sherpa-onnx-zipformer":
                    raw_segments = _transcribe_sherpa_zipformer(wav_path)
                engine_used = candidate
                if candidate != engine:
                    warnings.append(
                        f"Requested ASR '{engine}' unavailable ({last_err}); used '{candidate}'."
                    )
                break
            except Exception as exc:
                last_err = str(exc)
                logger.warning("ASR engine '%s' failed: %s", candidate, exc)
                continue
        else:
            # All ML ASR backends unavailable in current environment -> silence-segmented speech placeholders
            warnings.append(
                f"No offline ASR model backend installed ({last_err}). "
                "Install requirements.txt for full Thai transcription; generated VAD speech segments."
            )
            engine_used = "vad-fallback"
            silence_info = detect_silence(wav_path)
            for idx, seg in enumerate(silence_info["speech_segments"]):  # type: ignore[arg-type]
                raw_segments.append(
                    {
                        "start_sec": seg["start_sec"],
                        "end_sec": seg["end_sec"],
                        "text": f"[เสียงพูดช่วงที่ {idx + 1}]",
                    }
                )
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)

    formatted: list[dict[str, Any]] = []
    for idx, seg in enumerate(raw_segments):
        s_sec = max(0.0, float(seg["start_sec"]))
        e_sec = max(s_sec + 0.08, float(seg["end_sec"]))
        text = str(seg.get("text", "")).strip()
        if not text:
            continue
        words = align_words_to_interval(
            text=text,
            start_sec=s_sec,
            end_sec=e_sec,
            fillers=filler_set,
            raw_words=seg.get("raw_words"),
        )
        formatted.append(
            {
                "id": f"seg_{idx + 1}",
                "start_sec": round(s_sec, 3),
                "end_sec": round(e_sec, 3),
                "text": text,
                "is_retake": False,
                "retake_of_id": None,
                "words": words,
            }
        )

    if detect_retakes and engine_used != "vad-fallback" and len(formatted) >= 2:
        formatted = flag_retakes(formatted, filler_set)

    return {
        "engine_used": engine_used,
        "language": language,
        "duration_sec": round(duration_sec, 3),
        "segments": formatted,
        "warnings": warnings,
    }
