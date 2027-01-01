'use client';

export type OpenSourceThaiAsrModelId = 'openthaigpt-2.1' | 'whisper-th-fast';

export interface ThaiAsrModelInfo {
  id: OpenSourceThaiAsrModelId;
  hfRepo: string;
  label: string;
  rankBadge: string;
  cerText: string;
  sizeText: string;
  description: string;
}

/**
 * Open-source Thai ASR models ranked on https://thai-asr-leaderboard.visai.ai
 * Default: OpenThai2.1 ASR Offline (#1 Best Open-Weights Model, Weighted CER 13.7%).
 */
export const THAI_ASR_MODELS: ThaiAsrModelInfo[] = [
  {
    id: 'openthaigpt-2.1',
    hfRepo: 'reclusive908/OpenThai2.1-ASR-Offline-ONNX',
    label: 'OpenThai2.1 ASR Offline (iApp)',
    rankBadge: '#1 Open Weights · VISAI',
    cerText: '13.7% CER',
    sizeText: '~806 MB (4-bit ONNX · Cached)',
    description:
      'อันดับ 1 โมเดล Open-Source บน VISAI Thai ASR Leaderboard (แม่นกว่า Gemini 4 Neon) รองรับไทย-อังกฤษปนกัน รันฟรี 100% บน WebGPU/WASM',
  },
  {
    id: 'whisper-th-fast',
    hfRepo: 'onnx-community/whisper-small',
    label: 'Whisper Small ONNX (Fast / Low RAM)',
    rankBadge: 'Fast Mode',
    cerText: 'Lightweight',
    sizeText: '~180 MB (4-bit ONNX · Cached)',
    description:
      'โหมดเบาประหยัด RAM สำหรับเครื่องสเปกเริ่มต้น โหลดไว รันฟรี 100% ในเบราว์เซอร์',
  },
];

export interface TranscribedThaiChunk {
  startSec: number;
  endSec: number;
  text: string;
  isRetake?: boolean;
}

export interface AsrProgressEvent {
  stage: string;
  progress: number;
  detail?: string;
}

type PipelineFn = (
  input: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{
  text?: string;
  chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
}>;

let cachedModelId: OpenSourceThaiAsrModelId | null = null;
let cachedPipeline: PipelineFn | null = null;
let loadingPromise: Promise<PipelineFn> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';

export function getLoadedAsrState(): {
  modelId: OpenSourceThaiAsrModelId | null;
  ready: boolean;
  device: 'webgpu' | 'wasm';
} {
  return {
    modelId: cachedModelId,
    ready: Boolean(cachedPipeline),
    device: activeDevice,
  };
}

async function detectBestDevice(): Promise<'webgpu' | 'wasm'> {
  if (typeof navigator === 'undefined') return 'wasm';
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    if (gpu) {
      const adapter = await gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // fallback to WASM
  }
  return 'wasm';
}

export async function loadOpenSourceThaiAsr(
  modelId: OpenSourceThaiAsrModelId = 'openthaigpt-2.1',
  onProgress?: (evt: AsrProgressEvent) => void,
): Promise<PipelineFn> {
  if (cachedPipeline && cachedModelId === modelId) {
    return cachedPipeline;
  }
  if (loadingPromise && cachedModelId === modelId) {
    return loadingPromise;
  }

  const info = THAI_ASR_MODELS.find((m) => m.id === modelId) ?? THAI_ASR_MODELS[0];
  cachedModelId = modelId;
  cachedPipeline = null;

  loadingPromise = (async () => {
    onProgress?.({
      stage: `Loading ${info.label}`,
      progress: 8,
      detail: `เตรียมรันโมเดลฟรี (${info.rankBadge})`,
    });

    const transformers = await import('@huggingface/transformers');
    if (transformers.env) {
      transformers.env.allowLocalModels = false;
      transformers.env.useBrowserCache = true;
    }

    const device = await detectBestDevice();
    activeDevice = device;

    const createWithDevice = async (dev: 'webgpu' | 'wasm') => {
      return (await transformers.pipeline('automatic-speech-recognition', info.hfRepo, {
        device: dev,
        dtype: {
          encoder_model: 'q4',
          decoder_model_merged: 'q4',
        },
        progress_callback: (p: { status?: string; file?: string; progress?: number }) => {
          if (p.status === 'progress' && typeof p.progress === 'number') {
            const pct = Math.min(95, Math.max(10, Math.round(p.progress)));
            const shortFile = p.file ? p.file.split('/').pop() : '';
            onProgress?.({
              stage: `Downloading ${info.label}`,
              progress: pct,
              detail: `${shortFile ? `${shortFile} · ` : ''}${Math.round(p.progress)}% (${dev.toUpperCase()})`,
            });
          } else if (p.status === 'initiate') {
            onProgress?.({
              stage: `Preparing ${info.label}`,
              progress: 12,
              detail: `กำลังเชื่อมต่อ HuggingFace (${dev.toUpperCase()})`,
            });
          }
        },
      })) as unknown as PipelineFn;
    };

    try {
      const pipe = await createWithDevice(device);
      cachedPipeline = pipe;
      return pipe;
    } catch (err) {
      if (device === 'webgpu') {
        activeDevice = 'wasm';
        onProgress?.({
          stage: `Switching ${info.label} to WASM`,
          progress: 20,
          detail: 'กำลังใช้ CPU WASM แทน WebGPU',
        });
        const pipe = await createWithDevice('wasm');
        cachedPipeline = pipe;
        return pipe;
      }
      cachedModelId = null;
      loadingPromise = null;
      throw err;
    }
  })();

  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

/**
 * Resamples any decoded AudioBuffer cleanly to 16kHz mono Float32Array for Whisper / OpenThai2.1 ASR.
 */
async function resampleTo16kMono(audioBuffer: AudioBuffer): Promise<Float32Array> {
  const targetSr = 16000;
  if (audioBuffer.sampleRate === targetSr && audioBuffer.numberOfChannels === 1) {
    return audioBuffer.getChannelData(0);
  }
  const targetLength = Math.max(1, Math.ceil(audioBuffer.duration * targetSr));
  const offline = new OfflineAudioContext(1, targetLength, targetSr);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

function bigramSimilarity(a: string, b: string): number {
  const sa = a.replace(/\s+/g, '').toLowerCase();
  const sb = b.replace(/\s+/g, '').toLowerCase();
  if (sa.length < 4 || sb.length < 4) return 0;
  const setA = new Set<string>();
  for (let i = 0; i < sa.length - 1; i++) setA.add(sa.slice(i, i + 2));
  let hit = 0;
  const totalB = Math.max(1, sb.length - 1);
  for (let i = 0; i < sb.length - 1; i++) {
    if (setA.has(sb.slice(i, i + 2))) hit++;
  }
  return (2 * hit) / (setA.size + totalB);
}

/**
 * Transcribes an AudioBuffer using the #1 VISAI Open-Source Thai ASR model (OpenThai2.1 ASR Offline)
 * completely free in the user's browser — ZERO Gemini, ZERO API key!
 */
export async function transcribeAudioWithOpenSourceThaiAsr(params: {
  audioBuffer: AudioBuffer;
  modelId?: OpenSourceThaiAsrModelId;
  detectRetakes?: boolean;
  onProgress?: (evt: AsrProgressEvent) => void;
}): Promise<{ chunks: TranscribedThaiChunk[]; modelLabel: string; device: 'webgpu' | 'wasm' }> {
  const modelId = params.modelId ?? 'openthaigpt-2.1';
  const info = THAI_ASR_MODELS.find((m) => m.id === modelId) ?? THAI_ASR_MODELS[0];

  const pipe = await loadOpenSourceThaiAsr(modelId, params.onProgress);

  params.onProgress?.({
    stage: 'Resampling Audio (16kHz)',
    progress: 60,
    detail: 'กำลังเตรียมไฟล์เสียงสำหรับถอดซับไทย',
  });
  const pcm16k = await resampleTo16kMono(params.audioBuffer);

  params.onProgress?.({
    stage: `Transcribing Thai (${info.label})`,
    progress: 72,
    detail: `กำลังฟังและถอดเสียงภาษาไทยบน ${activeDevice.toUpperCase()}...`,
  });

  const out = await pipe(pcm16k, {
    language: 'th',
    task: 'transcribe',
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  });

  const duration = params.audioBuffer.duration || 10;
  const rawChunks: TranscribedThaiChunk[] = [];

  if (Array.isArray(out.chunks) && out.chunks.length > 0) {
    for (const ch of out.chunks) {
      const txt = (ch.text ?? '').trim();
      if (!txt) continue;
      const startSec = Math.max(0, Number(ch.timestamp?.[0] ?? 0));
      const rawEnd = ch.timestamp?.[1];
      const endSec =
        typeof rawEnd === 'number' && rawEnd > startSec
          ? Math.min(duration, rawEnd)
          : Math.min(duration, startSec + Math.max(1.2, txt.length * 0.09));
      rawChunks.push({ startSec, endSec, text: txt });
    }
  } else if (out.text?.trim()) {
    // Split single text output cleanly into readable caption lines
    const full = out.text.trim();
    const pieces = full.match(/.{1,36}(?:\s|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [full];
    const per = duration / Math.max(1, pieces.length);
    pieces.forEach((p, idx) => {
      rawChunks.push({
        startSec: Number((idx * per).toFixed(2)),
        endSec: Number(((idx + 1) * per).toFixed(2)),
        text: p,
      });
    });
  }

  // Flag repeated retakes within 12s (keeping the final clean take!)
  if (params.detectRetakes !== false && rawChunks.length > 1) {
    for (let i = 0; i < rawChunks.length - 1; i++) {
      for (let j = i + 1; j < rawChunks.length; j++) {
        if (rawChunks[j].startSec - rawChunks[i].endSec > 12) break;
        if (bigramSimilarity(rawChunks[i].text, rawChunks[j].text) >= 0.72) {
          rawChunks[i].isRetake = true;
          break;
        }
      }
    }
  }

  params.onProgress?.({
    stage: 'Thai ASR Complete',
    progress: 100,
    detail: `ถอดเสียงเสร็จ ${rawChunks.length} ท่อน (${info.label})`,
  });

  return {
    chunks: rawChunks,
    modelLabel: info.label,
    device: activeDevice,
  };
}
