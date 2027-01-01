'use client';

import { MIX_SAMPLE_RATE } from './audio-extract';
import { isPhoneLike } from './device';
import { ModelWorker } from './model-worker';

/** Cleans speech on this device. Long recordings are split between a few workers. */

const CHUNK_SEC = 12;
/** Sound given to the model before each chunk, so its noise estimate has settled. */
const WARMUP_SEC = 1.2;
const CROSSFADE_SEC = 0.03;

const startWorker = (onBytes?: (loaded: number, total: number) => void) =>
  new ModelWorker<{ pcm: Float32Array }>(
    new Worker(new URL('./denoise.worker.ts', import.meta.url), { type: 'module' }),
    onBytes,
  );

function toMono(buffer: AudioBuffer): Float32Array {
  const out = buffer.getChannelData(0).slice();
  for (let c = 1; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i];
  }
  if (buffer.numberOfChannels > 1) for (let i = 0; i < out.length; i++) out[i] /= buffer.numberOfChannels;
  return out;
}

export interface DenoiseJob {
  buffer: AudioBuffer;
  onDone: (clean: AudioBuffer) => void | Promise<void>;
}

/** Cleans every buffer. `onProgress` runs 0..1 for the download and again for the work. */
export async function denoiseAll(
  jobs: DenoiseJob[],
  opts: { signal?: AbortSignal; onDownload?: (ratio: number) => void; onProgress?: (ratio: number) => void },
): Promise<void> {
  if (jobs.length === 0) return;
  const cores = navigator.hardwareConcurrency || 2;
  const totalSec = jobs.reduce((a, j) => a + j.buffer.duration, 0);
  const count = Math.max(1, Math.min(isPhoneLike() ? 2 : 4, cores - 1, Math.ceil(totalSec / CHUNK_SEC)));
  const workers = [startWorker((loaded, total) => opts.onDownload?.(loaded / total))];
  const abort = () => workers.forEach((w) => w.stop('Cancelled'));
  opts.signal?.addEventListener('abort', abort);
  try {
    // The first worker downloads; the others then find the file in the cache.
    await workers[0].load();
    for (let i = 1; i < count; i++) workers.push(startWorker());
    await Promise.all(workers.slice(1).map((w) => w.load()));

    let doneSec = 0;
    for (const job of jobs) {
      const sr = MIX_SAMPLE_RATE;
      const pcm = toMono(job.buffer);
      const out = new Float32Array(pcm.length);
      const fade = Math.round(CROSSFADE_SEC * sr);
      const size = CHUNK_SEC * sr;
      const starts = Array.from({ length: Math.ceil(pcm.length / size) }, (_, i) => i * size);
      let next = 0;
      await Promise.all(
        workers.map(async (w) => {
          while (next < starts.length) {
            const from = starts[next++];
            const lead = Math.min(from, Math.round(WARMUP_SEC * sr));
            const to = Math.min(pcm.length, from + size + fade);
            const part = (await w.run(pcm.slice(from - lead, to))).pcm.subarray(lead);
            for (let i = 0; i < part.length; i++) {
              const gain = Math.min(1, from > 0 ? i / fade : 1, to < pcm.length ? (part.length - i) / fade : 1);
              out[from + i] += part[i] * gain;
            }
            doneSec += Math.min(size, pcm.length - from) / sr;
            opts.onProgress?.(Math.min(1, doneSec / totalSec));
          }
        }),
      );
      const clean = new AudioBuffer({ length: out.length, numberOfChannels: 1, sampleRate: sr });
      clean.copyToChannel(out, 0);
      await job.onDone(clean);
    }
  } finally {
    opts.signal?.removeEventListener('abort', abort);
    workers.forEach((w) => w.stop());
  }
}

/** 16-bit mono WAV, which every browser can play and decode without an encoder. */
export function toWav(buffer: AudioBuffer): Blob {
  const pcm = buffer.getChannelData(0);
  const bytes = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(bytes);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([bytes], { type: 'audio/wav' });
}
