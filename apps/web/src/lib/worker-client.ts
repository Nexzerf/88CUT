import { getAiWorkerUrl } from './paths';

export interface WorkerHealthResponse {
  status: string;
  service: string;
  loaded_models: string[];
  device: string;
  compute_type: string;
  ffmpeg: boolean;
  ffprobe: boolean;
  backends: Record<string, boolean>;
}

export interface WorkerAsrWord {
  word: string;
  start_sec: number;
  end_sec: number;
  is_filler: boolean;
  confidence: number;
}

export interface WorkerAsrSegment {
  id: string;
  start_sec: number;
  end_sec: number;
  text: string;
  is_retake: boolean;
  retake_of_id?: string | null;
  words: WorkerAsrWord[];
}

export interface WorkerAsrResponse {
  engine_used: string;
  language: string;
  duration_sec: number;
  segments: WorkerAsrSegment[];
  warnings: string[];
}

export interface WorkerAnalyzeBRollResponse {
  classifications: Array<{
    id: string;
    role: 'a-roll' | 'b-roll';
    face_ratio: number;
    speech_ratio: number;
    duration_sec: number;
    keyframe_times_sec: number[];
  }>;
  matches: Array<{
    chunk_id: string;
    clip_id: string;
    source_start_sec: number;
    source_end_sec: number;
    score: number;
    reason: string;
  }>;
  used_clip_model: boolean;
  warnings: string[];
}

export interface WorkerFaceTrackResponse {
  keyframes: Array<{
    frame: number;
    time_sec: number;
    center_x_percent: number;
  }>;
  face_detected_ratio: number;
  used_mediapipe: boolean;
}

export interface WorkerSilenceResponse {
  duration_sec: number;
  silences: Array<{ start_sec: number; end_sec: number }>;
  speech_segments: Array<{ start_sec: number; end_sec: number }>;
  speech_ratio: number;
}

export interface WorkerAudioStatsResponse {
  duration_sec: number;
  mean_volume_db: number;
  max_volume_db: number;
  silence_count: number;
  speech_ratio: number;
  estimated_cuts_per_min: number;
}

async function postWorker<T>(path: string, body: unknown, timeoutMs = 180_000): Promise<T> {
  const res = await fetch(`${getAiWorkerUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`AI Worker ${path} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export async function checkWorkerHealth(): Promise<WorkerHealthResponse | null> {
  try {
    const res = await fetch(`${getAiWorkerUrl()}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return (await res.json()) as WorkerHealthResponse;
  } catch {
    return null;
  }
}

export async function workerTranscribe(params: {
  filePath: string;
  engine: string;
  language?: string;
  fillers?: string[];
  detectRetakes?: boolean;
}): Promise<WorkerAsrResponse> {
  return postWorker<WorkerAsrResponse>(
    '/asr/transcribe',
    {
      file_path: params.filePath,
      engine: params.engine,
      language: params.language ?? 'th',
      fillers: params.fillers,
      detect_retakes: params.detectRetakes ?? true,
    },
    600_000,
  );
}

export async function workerAnalyzeBRoll(params: {
  clips: Array<{ id: string; file_path: string; hint_role?: string }>;
  transcriptChunks: Array<{ id: string; start_sec: number; end_sec: number; text: string }>;
  minMatchScore: number;
}): Promise<WorkerAnalyzeBRollResponse> {
  return postWorker<WorkerAnalyzeBRollResponse>(
    '/media/analyze-broll',
    {
      clips: params.clips,
      transcript_chunks: params.transcriptChunks,
      min_match_score: params.minMatchScore,
    },
    300_000,
  );
}

export async function workerFaceTrack(params: {
  filePath: string;
  sampleFps?: number;
  targetFps?: number;
}): Promise<WorkerFaceTrackResponse> {
  return postWorker<WorkerFaceTrackResponse>(
    '/media/face-track',
    {
      file_path: params.filePath,
      sample_fps: params.sampleFps ?? 5.0,
      target_fps: params.targetFps ?? 30,
    },
    240_000,
  );
}

export async function workerDetectSilence(params: {
  filePath: string;
  thresholdDb: number;
  minSilenceDurationSec: number;
}): Promise<WorkerSilenceResponse> {
  return postWorker<WorkerSilenceResponse>(
    '/audio/silence',
    {
      file_path: params.filePath,
      threshold_db: params.thresholdDb,
      min_silence_duration_sec: params.minSilenceDurationSec,
    },
    120_000,
  );
}

export async function workerPolishVocal(inputPath: string, outputPath: string): Promise<void> {
  await postWorker('/audio/polish', { input_path: inputPath, output_path: outputPath }, 300_000);
}

export async function workerAudioStats(filePath: string): Promise<WorkerAudioStatsResponse> {
  return postWorker<WorkerAudioStatsResponse>('/audio/stats', { file_path: filePath }, 180_000);
}

export async function workerCleanupMemory(unloadModels = false): Promise<void> {
  try {
    await postWorker('/system/cleanup', { unload_models: unloadModels }, 15_000);
  } catch {
    // Non-fatal if worker is offline
  }
}
