/// <reference lib="webworker" />
import { FFT } from './fft';
import INIT from './dpdfnet-init.json';
import { loadModelFiles, type ModelFile } from './model-cache';
import { setupOrt } from './ort-env';

/** DPDFNet-2 48 kHz (Ceva, Apache-2.0): removes wind, traffic, crowd and room noise from speech. */
const FILE: ModelFile = {
  url: 'https://huggingface.co/Ceva-IP/DPDFNet/resolve/dd6818d00f50c836fed43a6243ebe49116de5964/onnx/dpdfnet2_48khz_hr.onnx',
  bytes: 10493337,
};

export type DenoiseRequest = { id: number; type: 'load' } | { id: number; type: 'run'; pcm: Float32Array };
export type DenoiseResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'done'; id: number; pcm?: Float32Array }
  | { type: 'error'; id: number; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
// Each worker uses one thread; several workers clean different parts of the sound at once.
const ort = setupOrt(1);
type Session = Awaited<ReturnType<typeof ort.InferenceSession.create>>;
let session: Session | null = null;

const WIN = 960;
const HOP = 480;
const BINS = WIN / 2 + 1;
const STATE = 56436;
/** Starting point of the model's running averages (loudness, then spectrum), from its own metadata. */
const START = new Float32Array(STATE);
START.set(INIT);
/** The model answers this many frames late. */
const DELAY = 4;
/** Keeps a breath of the original room (about -26 dB), so pauses do not turn into dead silence. */
const ROOM = 0.05;

const fft = new FFT(WIN);
const win = Float64Array.from({ length: WIN }, (_, i) =>
  Math.sin((Math.PI / 2) * Math.sin((Math.PI * (i + 0.5)) / WIN) ** 2),
);

async function clean(pcm: Float32Array): Promise<Float32Array> {
  if (!session) throw new Error('Model is not loaded');
  const frames = Math.ceil(pcm.length / HOP) + 1 + DELAY;
  const padded = new Float32Array((frames + 1) * HOP);
  padded.set(pcm, HOP);
  const out = new Float64Array(padded.length + WIN);
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  let state = new ort.Tensor('float32', START.slice(), [STATE]);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WIN; i++) re[i] = padded[f * HOP + i] * win[i];
    im.fill(0);
    fft.forward(re, im);
    const spec = new Float32Array(BINS * 2);
    for (let k = 0; k < BINS; k++) {
      spec[k * 2] = re[k];
      spec[k * 2 + 1] = im[k];
    }
    const res = await session.run({ spec: new ort.Tensor('float32', spec, [1, 1, BINS, 2]), state_in: state });
    state = res.state_out as typeof state;
    const e = res.spec_e.data as Float32Array;
    for (let k = 0; k < BINS; k++) {
      re[k] = e[k * 2];
      im[k] = e[k * 2 + 1];
      if (k > 0 && k < WIN / 2) {
        re[WIN - k] = re[k];
        im[WIN - k] = -im[k];
      }
    }
    fft.inverse(re, im);
    for (let i = 0; i < WIN; i++) out[f * HOP + i] += re[i] * win[i];
  }
  const shift = HOP + DELAY * HOP;
  return Float32Array.from(pcm, (x, i) => out[i + shift] * (1 - ROOM) + x * ROOM);
}

scope.onmessage = async (ev: MessageEvent<DenoiseRequest>) => {
  const msg = ev.data;
  const post = (m: DenoiseResponse, move: Transferable[] = []) => scope.postMessage(m, move);
  try {
    if (msg.type === 'load') {
      const [bytes] = await loadModelFiles([FILE], (loaded, total) => post({ type: 'progress', loaded, total }));
      session ??= await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
      post({ type: 'done', id: msg.id });
    } else {
      const pcm = await clean(msg.pcm);
      post({ type: 'done', id: msg.id, pcm }, [pcm.buffer as ArrayBuffer]);
    }
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
