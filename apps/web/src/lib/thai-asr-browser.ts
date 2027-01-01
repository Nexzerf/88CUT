'use client';

import type { AppSettings } from '@/types/timeline';
import type { AsrRequest, AsrResponse } from './asr.worker';

export type ThaiAsrModelId = 'openthaigpt-2.1' | 'whisper-th-fast';

export interface ThaiAsrModelInfo {
  id: ThaiAsrModelId;
  hfRepo: string;
  label: string;
  /** Download size with a usable GPU, and without one (a different file format). */
  sizeMb: number;
  cpuSizeMb: number;
  description: string;
}

/** Both models run entirely on the user's device; nothing is uploaded. */
export const THAI_ASR_MODELS: ThaiAsrModelInfo[] = [
  {
    id: 'openthaigpt-2.1',
    hfRepo: 'reclusive908/OpenThai2.1-ASR-Offline-ONNX',
    label: 'แม่นที่สุด',
    sizeMb: 805,
    cpuSizeMb: 805,
    description: 'OpenThai 2.1 · เหมาะกับคอมที่มีการ์ดจอ',
  },
  {
    id: 'whisper-th-fast',
    hfRepo: 'phagehunter/whisper-th-small-onnx',
    label: 'เร็วและเบา',
    sizeMb: 202,
    cpuSizeMb: 292,
    description: 'Thonburian Whisper Small · เหมาะกับมือถือ',
  },
];

export interface AsrLoadProgress {
  ratio: number;
  loadedMb: number;
  totalMb: number;
}

export function isPhoneLike(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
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

export function asrSizeMb(model: ThaiAsrModelInfo): number {
  return gpuUsable === false ? model.cpuSizeMb : model.sizeMb;
}

/** "Auto" uses the big model only where it runs at a sensible speed. */
export function resolveAsrModel(engine: AppSettings['asrEngine'] | undefined): ThaiAsrModelInfo {
  const byId = (id: ThaiAsrModelId) => THAI_ASR_MODELS.find((m) => m.id === id)!;
  if (engine === 'openthaigpt-2.1' || engine === 'whisper-th-fast') return byId(engine);
  return byId(!isPhoneLike() && gpuUsable ? 'openthaigpt-2.1' : 'whisper-th-fast');
}

interface Session {
  modelId: ThaiAsrModelId;
  worker: Worker;
  ready: Promise<void>;
  loaded: boolean;
  listeners: Set<(p: AsrLoadProgress) => void>;
  last: AsrLoadProgress;
  fail(message: string): void;
  call(req: { type: 'load'; repo: string } | { type: 'run'; pcm: Float32Array }): Promise<string>;
}

let session: Session | null = null;

function startSession(model: ThaiAsrModelInfo): Session {
  const worker = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  const listeners = new Set<(p: AsrLoadProgress) => void>();
  let nextId = 1;

  const s: Session = {
    modelId: model.id,
    worker,
    ready: Promise.resolve(),
    loaded: false,
    listeners,
    last: { ratio: 0, loadedMb: 0, totalMb: asrSizeMb(model) },
    fail: (message) => {
      for (const p of pending.values()) p.reject(new Error(message));
      pending.clear();
      if (session === s) session = null;
      worker.terminate();
    },
    call: (req) =>
      new Promise<string>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        const msg = { ...req, id } as AsrRequest;
        worker.postMessage(msg, msg.type === 'run' ? [msg.pcm.buffer as ArrayBuffer] : []);
      }),
  };

  worker.onmessage = (ev: MessageEvent<AsrResponse>) => {
    const msg = ev.data;
    if (msg.type === 'progress') {
      // Totals grow while small files are discovered; the bar must still only move forward.
      const totalMb = Math.max(asrSizeMb(model), msg.total / 1e6);
      const loadedMb = Math.max(s.last.loadedMb, msg.loaded / 1e6);
      s.last = { ratio: Math.max(s.last.ratio, Math.min(1, loadedMb / totalMb)), loadedMb, totalMb };
      listeners.forEach((fn) => fn(s.last));
      return;
    }
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (!p) return;
    if (msg.type === 'error') p.reject(new Error(msg.message));
    else p.resolve(msg.text ?? '');
  };
  worker.onerror = (ev) => s.fail(ev.message || 'Speech model stopped unexpectedly');

  s.ready = s.call({ type: 'load', repo: model.hfRepo }).then(
    () => {
      s.loaded = true;
    },
    (err: Error) => {
      s.fail(err.message);
      throw err;
    },
  );
  return s;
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

/** Recognises one short piece (under 30 s) of 16 kHz mono speech. */
export async function transcribePiece(pcm: Float32Array): Promise<string> {
  if (!session) throw new Error('Speech model is not loaded');
  return session.call({ type: 'run', pcm });
}

/** Frees the model's memory. Phones need it back before the video is rendered. */
export function disposeThaiAsr(): void {
  session?.fail('Speech recognition was stopped');
}

export function loadedAsrModelId(): ThaiAsrModelId | null {
  return session?.loaded ? session.modelId : null;
}
