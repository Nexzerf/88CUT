"""Model cache registry and RAM/VRAM cleanup utilities between batch jobs."""

from __future__ import annotations

import gc
import logging
from typing import Any

logger = logging.getLogger("88cut.memory")

_MODEL_CACHE: dict[str, Any] = {}


def get_cached_model(key: str) -> Any | None:
    return _MODEL_CACHE.get(key)


def set_cached_model(key: str, model: Any) -> None:
    _MODEL_CACHE[key] = model


def list_loaded_models() -> list[str]:
    return sorted(_MODEL_CACHE.keys())


def cleanup_memory(unload_models: bool = False) -> dict[str, Any]:
    unloaded: list[str] = []
    if unload_models and _MODEL_CACHE:
        unloaded = list(_MODEL_CACHE.keys())
        _MODEL_CACHE.clear()
        logger.info("Unloaded cached AI models: %s", unloaded)

    collected = gc.collect()
    cuda_cleared = False
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
            cuda_cleared = True
    except Exception:
        cuda_cleared = False

    logger.info(
        "Memory cleanup complete: gc_collected=%d, cuda_cleared=%s, unloaded=%d",
        collected,
        cuda_cleared,
        len(unloaded),
    )
    return {
        "gc_collected": collected,
        "cuda_cleared": cuda_cleared,
        "unloaded_models": unloaded,
    }
