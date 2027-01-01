# 88CUT — Zero-Cost Personal AI Auto-Editor & Hands-Free Batch Studio

88CUT is a local-first, zero-API-cost personal video auto-editing studio and hands-free batch pipeline engineered for Thai + English talking-head and B-roll creators.

## Features
- **Drop-and-deliver web app**: drop phone clips in, and the browser listens to them, cuts silences and retakes, adds Thai captions, titles, B-roll, music and the CAMT end card, then renders an MP4 to save or share. Works on phones and desktops; footage never leaves the device.
  - **Captions that match the voice**: Typhoon ASR gives every word its own time; on a desktop with a GPU, OpenThai 2.1 writes the text. Your own script or glossary can be used too, and lines the AI was unsure of are marked "เช็คคำ".
  - **Camera and sound**: punch-ins and slow zooms follow the speaker's face and the sentence, and the 269-sound pack is matched to titles, cuts and notes.
  - **Interviews**: a question repeated across clips is kept once and the strongest-scoring answer goes first (a word-and-delivery heuristic, easy to reorder).
  - **Clean voice and colour**: DPDFNet removes background noise, and each clip gets its own white balance, exposure and contrast before one shared look.
  - **Send to Google Drive**: "ส่งงาน" uploads the finished MP4 straight from the browser to the folder `88CUT งานส่ง`.
- **Studio Mode**: 3-pane pro editing workspace (Media/Styles/Vault, Remotion Player with Safe-Zone toggle, Thai Caption & Director Inspector, multi-track Beat-Grid Timeline).
- **Hands-Free Watch Folder & Batch Queue**: Drop raw clips or multi-clip project folders into `./storage/inbox/{StyleSlug}/` for serial (`concurrency = 1`) auto-editing, local rendering, Google Drive upload, and webhook alerts.
- **Offline Thai/English ASR**: Switch between `thonburian-whisper`, `faster-whisper`, and `sherpa-onnx-zipformer` with `pythainlp` word segmentation, retake detection, and Thai filler flagging.
- **Offline B-Roll Matching & Face-Track Reframe**: MediaPipe + Multilingual CLIP (`clip-ViT-B-32-multilingual-v1`) match spoken Thai context to B-roll keyframes locally, plus smooth 16:9 → 9:16 face-tracked reframing.
- **Beat-Synced Editing & Audio Mastering**: `librosa` BPM/beat grids, studio vocal polish (`highpass`, `afftdn`, `acompressor`, `loudnorm`), BGM ducking, and `.cube` LUT export.
- **Hybrid Zero-Cost AI Director**: Uses Gemini Free Tier (if configured), falls back to local Ollama, and seamlessly falls back to a deterministic beat-synced style director with zero API cost.

---

## Prerequisites
- **Node.js** 20+ (22 LTS recommended) & **npm** 10+
- **Python** 3.10+ (3.11 or 3.12 recommended)
- **FFmpeg** on `PATH`
  - **macOS**: `brew install ffmpeg`
  - **Windows**: `winget install Gyan.FFmpeg` (restart terminal after install)
  - **Ubuntu/Debian**: `sudo apt-get install -y ffmpeg`

---

## Quick Start

### 1. Environment Configuration
```bash
cp .env.example .env
```
Edit `.env` if you want to enable Gemini Free Tier (`GEMINI_API_KEY`), Ollama, or Google Drive auto-upload. Leaving keys blank runs 100% offline.

### 2. Install Web Studio Dependencies
```bash
npm run install:web
```

### 3. Install Python AI Worker Dependencies
**macOS / Linux:**
```bash
python3 -m venv services/ai-worker/.venv
source services/ai-worker/.venv/bin/activate
pip install -r services/ai-worker/requirements.txt
```

**Windows (PowerShell):**
```powershell
python -m venv services/ai-worker/.venv
.\services\ai-worker\.venv\Scripts\Activate.ps1
pip install -r services/ai-worker/requirements.txt
```
> Note: On NVIDIA CUDA GPUs, install PyTorch with CUDA before `requirements.txt` for GPU acceleration (`pip install torch --index-url https://download.pytorch.org/whl/cu121`). On CPU machines, `faster-whisper` automatically uses quantized `int8`.

### 4. Launch Both Services
```bash
npm run dev:all
```
- Studio UI: `http://localhost:3000`
- Offline AI Worker: `http://127.0.0.1:8001/health`

---

## Hands-Free Watch Folder Usage
Drop files or project folders into `./storage/inbox/`:
- `./storage/inbox/88cut-viral-clean/my-video.mp4` → Auto-edits using the **88CUT Viral Clean** style.
- `./storage/inbox/88cut-viral-clean/episode-04/` (folder containing A-Roll + B-Roll clips) → Groups all videos into one multi-clip project.
- `./storage/inbox/_default/` → Uses the default Style Profile.
- Processed sources move cleanly to `./storage/inbox/_done/{YYYY-MM-DD}/`; failed jobs after retries move to `./storage/inbox/_failed/` with an `error.log`.

---

## Google Drive for the Web App ("ส่งงาน")
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable **Google Drive API**.
2. Set up the **OAuth consent screen** as *External* and press **Publish app** (in *Testing*, the sign-in expires every 7 days).
3. Create **Credentials → OAuth client ID → Web application** with the redirect URI `https://<your domain>/drive/callback` (Settings in the app shows the exact one).
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the host (Vercel → Settings → Environment Variables) and redeploy.
5. Press **เชื่อม** in Settings once. Share the folder `88CUT งานส่ง` with a client once and every later clip is shared too.

The app asks only for `drive.file`, so it can see only files it uploaded. The sign-in is kept in an encrypted, httpOnly cookie.

## Google Drive for the Local Batch Pipeline
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a free personal project.
2. Enable **Google Drive API** under *APIs & Services → Library*.
3. Configure **OAuth consent screen** (*External*, add your own Gmail address as a Test User).
4. Create **Credentials → OAuth client ID → Web application**. Add `https://developers.google.com/oauthplayground` as an Authorized Redirect URI. Copy `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Open [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), click the gear icon, check **Use your own OAuth credentials**, and enter your Client ID & Secret.
6. Select scope `https://www.googleapis.com/auth/drive.file`, authorize with your Google account, and click **Exchange authorization code for tokens** to obtain `GOOGLE_REFRESH_TOKEN`.
7. Create a target folder in Google Drive and copy the folder ID from its URL (`https://drive.google.com/drive/folders/<GOOGLE_DRIVE_FOLDER_ID>`).
8. Paste all four values into `.env` (or Settings → Google Drive in 88CUT) and click **Test Connection**.

---

## Models in the Web App
Downloaded on first use and cached on the device:
- [Typhoon ASR edge build](https://huggingface.co/pythainlp/pythaiasr-typhoon-asr-edge-onnx) for word timing and phones
- OpenThai 2.1 for text on desktops with a GPU
- [DPDFNet](https://huggingface.co/Ceva-IP/DPDFNet) (Apache-2.0) for noise removal
- MediaPipe for faces and backgrounds
