# 88CUT — Architecture & Engineering Specification (`SPEC.md`)

## 1. Overview
**88CUT** is a zero-cost, local-first personal AI video auto-editing studio and hands-free batch processing system optimized for Thai + English creator workflows.

### Modes of Operation
1. **Studio Mode**: Upload raw A-Roll and B-Roll footage, select or extract a `StyleBlueprint`, trigger the Auto-Edit AI Director, inspect/edit Thai captions, fillers, retakes, B-Roll, SFX, and director controls in a 3-pane pro editor with live Remotion preview, and export MP4 + `.srt` locally and to Google Drive.
2. **Hands-Free Watch Folder & Batch Queue Mode**: Drop single clips or multi-clip project folders into `./storage/inbox/{StyleSlug}/` (or `./storage/inbox/_default/`). A serial (`concurrency = 1`) background worker ingests, auto-edits, optionally pauses for review (`draft_only`) or completes full render + Google Drive upload + webhook notification (`full_auto`), cleans up AI worker memory, and archives source files to `_done/{YYYY-MM-DD}/` or `_failed/`.

## 2. Monorepo Structure
```text
88CUT/
├── SPEC.md
├── README.md
├── package.json                # Root scripts (dev:all, build, typecheck)
├── .env.example
├── scripts/
│   └── dev.mjs                 # Concurrent launcher for Next.js (3000) + Python FastAPI (8001)
├── apps/
│   └── web/                    # Next.js 15 (App Router, TypeScript strict, Tailwind CSS, Remotion, SQLite)
│       └── src/
│           ├── types/          # Unified Zod schemas (timeline.ts)
│           ├── lib/            # db.ts, paths.ts, ai-provider.ts, auto-editor.ts, style-extractor.ts,
│           │                   # renderer.ts, srt.ts, drive.ts, watch-folder.ts, queue-worker.ts, webhook.ts, worker-client.ts
│           ├── remotion/       # Root.tsx, MainComposition.tsx, ARollTrack.tsx, BRollTrack.tsx,
│           │                   # ThaiCaptionLayer.tsx, PopTextLayer.tsx, AudioEngine.tsx
│           ├── store/          # studio-store.ts (Zustand + Undo/Redo history stack)
│           ├── components/     # TopBar, LeftPanel, CenterStage, RightInspector, BottomTimeline, QueueDrawer, SettingsModal
│           └── app/            # layout.tsx, page.tsx, api/**
├── services/
│   └── ai-worker/              # Python 3.10+ FastAPI on http://127.0.0.1:8001
│       ├── requirements.txt
│       └── app/
│           ├── main.py
│           ├── config.py
│           ├── schemas.py
│           ├── services/       # asr.py, broll.py, facetrack.py, audio.py, memory.py
│           └── routers/        # health.py, asr.py, media.py, audio.py, system.py
└── storage/
    ├── db/88cut.sqlite
    ├── uploads/
    ├── assets/{sfx,bgm,fonts,luts}/
    ├── proxies/
    ├── renders/
    └── inbox/{_default,_done,_failed,{StyleSlug}}/
```

## 3. Data Contracts & SQLite Schema
All structured contracts live in `apps/web/src/types/timeline.ts` using strict Zod schemas:
- `AssetItem`: Vault media (`sfx`, `bgm`, `font`, `lut`) with optional `durationSec`, `bpm`, `beatTimesSec`, `tags`, `mood`.
- `StyleBlueprint`: Reusable editing style with `pacing`, `cameraMotion`, `captionStyle`, `brollRules`, `transitionRules`, `audioRules`, `colorStyle`. Default seeded style: `"88CUT Viral Clean"` (`slug: "88cut-viral-clean"`).
- `TimelineJSON`: Edit Decision List consumed by Remotion (`meta`, `hookIntro`, `aRollClips`, `bRollOverlays`, `captions`, `popTexts`, `sfxEvents`, `bgmTrack`).

### SQLite Tables (`./storage/db/88cut.sqlite`, WAL mode)
- `projects(id, name, styleId, aspectRatio, mediaJson, timelineJson, status, createdAt, updatedAt)`
- `styles(id, slug, name, blueprintJson, isDefault, createdAt)`
- `assets(id, type, name, filePath, metadataJson, createdAt)`
- `batch_jobs(id, projectId, styleId, sourcePath, automationMode, status, stage, progress, retryCount, maxRetries, errorMessage, outputMp4Path, outputSrtPath, driveUrl, createdAt, updatedAt)`
- `ingested_files(id, sourcePath, fileSignature, batchJobId, createdAt)`
- `settings(key, valueJson)`

## 4. API & Service Endpoints

### Next.js API (`apps/web/src/app/api`)
- `GET /api/media/[...path]`: Safe storage media streaming with full HTTP `Range` (206 Partial Content) support.
- `GET, POST /api/projects`, `GET, PATCH, DELETE /api/projects/[id]`: Project CRUD & media upload (`POST /api/projects/[id]/media`).
- `POST /api/projects/[id]/auto-edit`: SSE streaming Auto-Edit AI Director pipeline.
- `POST /api/projects/[id]/render`: SSE streaming local Remotion render + vocal polish + LUT + `.srt` + Google Drive upload.
- `GET, POST /api/styles`, `PATCH, DELETE /api/styles/[id]`, `POST /api/styles/extract`: Style CRUD & Reference Style Extractor (auto-creates `./storage/inbox/{slug}/`).
- `GET, POST /api/assets`, `DELETE /api/assets/[id]`: Asset Vault CRUD with auto-BPM detection for BGM.
- `GET, PATCH /api/settings`: Persistent app settings (ASR engine, AI provider, Ollama URL/model, Drive auto-upload, watch folder toggle, automation mode, webhook URL).
- `POST /api/drive/test`: Verifies Google Drive OAuth2 credentials and folder access.
- `GET, POST /api/queue`, `POST /api/queue/[id]/action`, `POST /api/queue/approve-all`, `GET /api/queue/stream`: Batch queue management & SSE live updates.
- `POST /api/system/open-inbox`: Opens `./storage/inbox` in the host OS file manager.
- `GET /api/system/health`: Checks Next.js, SQLite, Python AI worker, FFmpeg, and Ollama status.

### Python Offline AI Worker (`http://127.0.0.1:8001`)
- `GET /health`: Hardware acceleration (CUDA/CPU), ffmpeg availability, loaded models, and installed optional backends.
- `POST /asr/transcribe`: Pluggable `thonburian-whisper` | `faster-whisper` | `sherpa-onnx-zipformer` + `pythainlp` word segmentation + retake & Thai filler detector.
- `POST /media/analyze-broll`: FFmpeg scene keyframes + MediaPipe face detection + speech ratio A-Roll/B-Roll classifier + Multilingual CLIP (`clip-ViT-B-32-multilingual-v1`) semantic matching.
- `POST /media/face-track`: MediaPipe Face Detection at 5fps + exponential smoothing returning `cropCenterXPercent` keyframes.
- `POST /audio/beats`: `librosa` BPM & beat grid extraction.
- `POST /audio/silence`: FFmpeg `silencedetect` silence interval extraction.
- `POST /audio/polish`: FFmpeg studio vocal chain (`highpass=f=80, afftdn=nf=-25, acompressor, loudnorm=I=-14:TP=-1.5:LRA=11`).
- `POST /system/cleanup`: `gc.collect()` + `torch.cuda.empty_cache()` between batch jobs.

## 5. Design System (Apple Final Cut Pro / macOS Sequoia / Linear)
- Base canvas `#0D0D0F`, elevated panels `#161618` / `#1C1C1F`, hairline borders `1px solid rgba(255,255,255,0.08)`.
- Accents strictly functional: `#0A84FF` (active/playhead/queue pulse), `#30D158` (completed), `#FF9F0A` (warning/filler/awaiting review), `#FF453A` (error/destructive).
- Zero gradients, zero neon glows, zero sparkle/wand/robot icons. Uniform Lucide `strokeWidth={1.5}`.
- `tabular-nums` on every numeric readout (timecodes, FPS, BPM, dB, progress %, zoom).
- `IBM Plex Sans Thai` + system SF Pro font stack.
