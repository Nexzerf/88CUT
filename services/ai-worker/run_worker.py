"""Standalone entrypoint for PyInstaller-packaged 88CUT Offline AI Worker."""

from __future__ import annotations

import multiprocessing
import os
import sys

import uvicorn

# Ensure bundled app package is importable
if getattr(sys, "frozen", False):
    os.chdir(os.path.dirname(sys.executable))

from app.main import app  # noqa: E402


def main() -> None:
    multiprocessing.freeze_support()
    host = os.environ.get("AI_WORKER_HOST", "127.0.0.1")
    port = int(os.environ.get("AI_WORKER_PORT", "8001"))
    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
