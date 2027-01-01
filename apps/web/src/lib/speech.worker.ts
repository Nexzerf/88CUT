/// <reference lib="webworker" />
import { FFT } from './fft';
import { loadModelFiles, type ModelFile } from './model-cache';
import { setupOrt } from './ort-env';
import VOCAB from './typhoon-vocab.json';

/**
 * Typhoon ASR Edge (SCB 10X, CC-BY-SA-4.0): a small Thai recogniser that says *when*
 * every syllable was spoken. That timing drives the captions, cuts and zooms.
 */

const REPO =
  'https://huggingface.co/pythainlp/pythaiasr-typhoon-asr-edge-onnx/resolve/d88e2cb8c0f21ac3fc017ae02f83668e4c0482d3/';
const FILES: ModelFile[] = [
  { url: `${REPO}encoder.int8.onnx`, bytes: 37776336 },
  { url: `${REPO}decoder_joint.int8.onnx`, bytes: 6518880 },
];

export interface SpokenToken {
  text: string;
  /** Seconds from the start of the piece. */
  at: number;
  /** 0..1 */
  confidence: number;
}

export type SpeechRequest = { id: number; type: 'load' } | { id: number; type: 'run'; pcm: Float32Array };
export type SpeechResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'done'; id: number; tokens?: SpokenToken[] }
  | { type: 'error'; id: number; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (msg: SpeechResponse) => scope.postMessage(msg);
const ort = setupOrt(Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));

type Session = Awaited<ReturnType<typeof ort.InferenceSession.create>>;
let encoder: Session | null = null;
let decoder: Session | null = null;

// ── Log-mel features, identical to the ones the model was trained with ────────
const N_FFT = 512;
const HOP = 160;
const MELS = 80;
const fft = new FFT(N_FFT);
const hann = new Float64Array(N_FFT);
for (let i = 0; i < 400; i++) hann[56 + i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 399);

const melBank = (() => {
  // Slaney mel scale with area normalisation, 0–8000 Hz.
  const toMel = (f: number) => (f < 1000 ? (f * 3) / 200 : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
  const toHz = (m: number) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)));
  const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz((toMel(8000) * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) => {
    const [lo, mid, hi] = [edges[m], edges[m + 1], edges[m + 2]];
    const norm = 2 / (hi - lo);
    const bins: Array<[number, number]> = [];
    for (let k = 0; k <= N_FFT / 2; k++) {
      const f = (k * 16000) / N_FFT;
      const w = Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid));
      if (w > 0) bins.push([k, w * norm]);
    }
    return bins;
  });
})();

function features(pcm: Float32Array): { data: Float32Array; frames: number } {
  const x = new Float32Array(pcm.length + N_FFT);
  for (let i = 0; i < pcm.length; i++) x[i + 256] = i === 0 ? pcm[0] : pcm[i] - 0.97 * pcm[i - 1];
  const frames = 1 + Math.floor((x.length - N_FFT) / HOP);
  const data = new Float32Array(MELS * frames);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const power = new Float64Array(N_FFT / 2 + 1);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N_FFT; i++) re[i] = x[t * HOP + i] * hann[i];
    im.fill(0);
    fft.forward(re, im);
    for (let k = 0; k < power.length; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MELS; m++) {
      let sum = 0;
      for (const [k, w] of melBank[m]) sum += power[k] * w;
      data[m * frames + t] = Math.log(sum + 2 ** -24);
    }
  }
  for (let m = 0; m < MELS; m++) {
    const row = data.subarray(m * frames, (m + 1) * frames);
    const mean = row.reduce((a, b) => a + b, 0) / frames;
    const sd = Math.sqrt(row.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, frames - 1)) + 1e-5;
    for (let t = 0; t < frames; t++) row[t] = (row[t] - mean) / sd;
  }
  return { data, frames };
}

// ── Greedy transducer decoding with durations ─────────────────────────────────
const BLANK = 2048;
const TOKENS = 2049;
const FRAME_SEC = 0.08;

async function transcribe(pcm: Float32Array): Promise<SpokenToken[]> {
  if (!encoder || !decoder) throw new Error('Model is not loaded');
  if (pcm.length < 1600) return [];
  const { data, frames } = features(pcm);
  const enc = await encoder.run({
    audio_signal: new ort.Tensor('float32', data, [1, MELS, frames]),
    length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]),
  });
  const hidden = enc.outputs.data as Float32Array;
  const [, width, steps] = enc.outputs.dims as number[];
  const total = Math.min(steps, Number((enc.encoded_lengths.data as BigInt64Array)[0]));

  const out: SpokenToken[] = [];
  let s1 = new ort.Tensor('float32', new Float32Array(640), [1, 1, 640]);
  let s2 = new ort.Tensor('float32', new Float32Array(640), [1, 1, 640]);
  let last = BLANK;
  let sameFrame = 0;
  for (let t = 0; t < total; ) {
    const slice = new Float32Array(width);
    for (let d = 0; d < width; d++) slice[d] = hidden[d * steps + t];
    const res = await decoder.run({
      encoder_outputs: new ort.Tensor('float32', slice, [1, width, 1]),
      targets: new ort.Tensor('int32', Int32Array.from([last]), [1, 1]),
      target_length: new ort.Tensor('int32', Int32Array.from([1]), [1]),
      input_states_1: s1,
      input_states_2: s2,
    });
    const logits = res.outputs.data as Float32Array;
    let token = 0;
    for (let i = 1; i < TOKENS; i++) if (logits[i] > logits[token]) token = i;
    let dur = 0;
    for (let i = 1; i < 5; i++) if (logits[TOKENS + i] > logits[TOKENS + dur]) dur = i;
    if (token !== BLANK) {
      let z = 0;
      for (let i = 0; i < TOKENS; i++) z += Math.exp(logits[i] - logits[token]);
      out.push({ text: VOCAB[token] ?? '', at: t * FRAME_SEC, confidence: 1 / z });
      last = token;
      s1 = res.output_states_1 as typeof s1;
      s2 = res.output_states_2 as typeof s2;
      if (++sameFrame > 10 && dur === 0) dur = 1;
    } else if (dur === 0) dur = 1;
    if (dur > 0) sameFrame = 0;
    t += dur;
  }
  return out;
}

scope.onmessage = async (ev: MessageEvent<SpeechRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') {
      if (!encoder || !decoder) {
        const [e, d] = await loadModelFiles(FILES, (loaded, total) => post({ type: 'progress', loaded, total }));
        encoder = await ort.InferenceSession.create(e, { executionProviders: ['wasm'] });
        decoder = await ort.InferenceSession.create(d, { executionProviders: ['wasm'] });
      }
      post({ type: 'done', id: msg.id });
    } else {
      post({ type: 'done', id: msg.id, tokens: await transcribe(msg.pcm) });
    }
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
