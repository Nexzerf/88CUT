'use client';

import type { AppSettings } from '@/types/timeline';
import { isPhoneLike } from './device';
import { ModelWorker } from './model-worker';
import type { SpokenToken } from './speech.worker';

/**
 * Two recognisers, both on the user's device:
 * - Typhoon Edge (small) always runs, because it knows when each syllable was said.
 * - OpenThai 2.1 (large) writes more accurate text on computers with a GPU. It has no
 *   usable timing, so its words borrow theirs from Typhoon.
 */
export type ThaiAsrModelId = 'typhoon-edge' | 'openthaigpt-2.1';

export interface ThaiAsrModelInfo {
  id: ThaiAsrModelId;
  label: string;
  sizeMb: number;
  description: string;
}

const EDGE_MB = 44;
const LARGE_MB = 805;
const LARGE_REPO = 'reclusive908/OpenThai2.1-ASR-Offline-ONNX';

export const THAI_ASR_MODELS: ThaiAsrModelInfo[] = [
  {
    id: 'openthaigpt-2.1',
    label: 'แม่นที่สุด',
    sizeMb: EDGE_MB + LARGE_MB,
    description: 'OpenThai 2.1 + Typhoon · เหมาะกับคอมที่มีการ์ดจอ',
  },
  {
    id: 'typhoon-edge',
    label: 'เร็วและเบา',
    sizeMb: EDGE_MB,
    description: 'Typhoon Edge · เหมาะกับมือถือ',
  },
];

export interface AsrLoadProgress {
  ratio: number;
  loadedMb: number;
  totalMb: number;
}

let gpuUsable: boolean | null = null;
let gpuProbe: Promise<boolean> | null = null;

/** Many browsers expose `navigator.gpu` and still have no adapter behind it. */
export function probeGpu(): Promise<boolean> {
  gpuProbe ??= (async () => {
    try {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      gpuUsable = Boolean(gpu && (await gpu.requestAdapter()));
    } catch {
      gpuUsable = false;
    }
    return gpuUsable;
  })();
  return gpuProbe;
}

/** "Auto" uses the big model only where it runs at a sensible speed. */
export function resolveAsrModel(engine: AppSettings['asrEngine'] | undefined): ThaiAsrModelInfo {
  const byId = (id: ThaiAsrModelId) => THAI_ASR_MODELS.find((m) => m.id === id)!;
  if (engine === 'openthaigpt-2.1') return byId(engine);
  // The small Whisper of earlier versions was replaced by Typhoon.
  if (engine === 'typhoon-edge' || engine === 'whisper-th-fast') return byId('typhoon-edge');
  return byId(!isPhoneLike() && gpuUsable ? 'openthaigpt-2.1' : 'typhoon-edge');
}

interface Session {
  modelId: ThaiAsrModelId;
  timer: ModelWorker<{ tokens?: SpokenToken[] }>;
  writer: ModelWorker<{ text?: string }> | null;
  ready: Promise<unknown>;
  loaded: boolean;
  listeners: Set<(p: AsrLoadProgress) => void>;
  last: AsrLoadProgress;
}

let session: Session | null = null;

function startSession(model: ThaiAsrModelInfo): Session {
  const mb = { timer: 0, writer: 0 };
  const report = (part: keyof typeof mb, loaded: number) => {
    // Totals grow while small files are discovered; the bar must still only move forward.
    mb[part] = Math.max(mb[part], loaded / 1e6);
    const loadedMb = Math.min(model.sizeMb, mb.timer + mb.writer);
    s.last = { ratio: Math.max(s.last.ratio, loadedMb / model.sizeMb), loadedMb, totalMb: model.sizeMb };
    s.listeners.forEach((fn) => fn(s.last));
  };
  const timer = new ModelWorker<{ tokens?: SpokenToken[] }>(
    new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' }),
    (n) => report('timer', n),
  );
  const writer =
    model.id === 'openthaigpt-2.1'
      ? new ModelWorker<{ text?: string }>(
          new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' }),
          (n) => report('writer', n),
        )
      : null;
  const s: Session = {
    modelId: model.id,
    timer,
    writer,
    ready: Promise.resolve(),
    loaded: false,
    listeners: new Set(),
    last: { ratio: 0, loadedMb: 0, totalMb: model.sizeMb },
  };
  s.ready = Promise.all([timer.load(), writer?.load({ repo: LARGE_REPO })]).then(
    () => {
      s.loaded = true;
    },
    (err: Error) => {
      stop(s, err.message);
      throw err;
    },
  );
  return s;
}

function stop(s: Session, message: string) {
  s.timer.stop(message);
  s.writer?.stop(message);
  if (session === s) session = null;
}

/** Loads a model once; callers that arrive during a load share it and its progress. */
export async function loadThaiAsr(
  model: ThaiAsrModelInfo,
  onProgress?: (p: AsrLoadProgress) => void,
): Promise<void> {
  if (session && session.modelId !== model.id) disposeThaiAsr();
  session ??= startSession(model);
  const s = session;
  if (onProgress && !s.loaded) {
    onProgress(s.last);
    s.listeners.add(onProgress);
  }
  try {
    await s.ready;
  } finally {
    if (onProgress) s.listeners.delete(onProgress);
  }
}

export interface Recognised {
  /** What Typhoon heard, with times in seconds from the start of the piece. */
  tokens: SpokenToken[];
  /** Better text without times, when the large model is in use. */
  text: string | null;
}

/**
 * Recognises one piece (under 25 s) of 16 kHz mono speech. Measured on the reference
 * clips, Typhoon does best on cleaned sound and OpenThai on the untouched recording.
 */
export async function recognisePiece(clean: Float32Array, original: Float32Array): Promise<Recognised> {
  const s = session;
  if (!s) throw new Error('Speech model is not loaded');
  const [timed, written] = await Promise.all([
    s.timer.run(clean),
    s.writer ? s.writer.run(original).catch(() => ({ text: '' })) : null,
  ]);
  return { tokens: timed.tokens ?? [], text: written?.text?.trim() || null };
}

/** Frees the model's memory. Phones need it back before the video is rendered. */
export function disposeThaiAsr(): void {
  if (session) stop(session, 'Speech recognition was stopped');
}

export function loadedAsrModelId(): ThaiAsrModelId | null {
  return session?.loaded ? session.modelId : null;
}
