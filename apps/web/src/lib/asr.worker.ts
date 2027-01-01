/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';

/**
 * Runs speech recognition off the main thread, so the page keeps animating and
 * responding while hundreds of megabytes of model load and run.
 */

export type AsrRequest =
  | { id: number; type: 'load'; repo: string }
  | { id: number; type: 'run'; pcm: Float32Array };

export type AsrResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'done'; id: number; device?: 'webgpu' | 'wasm'; text?: string }
  | { type: 'error'; id: number; message: string };

type Recognizer = (
  input: Float32Array,
  options: Record<string, unknown>,
) => Promise<{ text?: string } | Array<{ text?: string }>>;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (msg: AsrResponse) => scope.postMessage(msg);

env.allowLocalModels = false;
env.useBrowserCache = true;
// The default is half the cores. The page is only showing a progress bar meanwhile.
const wasm = env.backends.onnx?.wasm;
if (wasm && scope.crossOriginIsolated) {
  wasm.numThreads = Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
}

/** The only repo that also publishes 8-bit files. */
const SMALL_REPO = 'phagehunter/whisper-th-small-onnx';

let recognizer: Recognizer | null = null;
let device: 'webgpu' | 'wasm' = 'wasm';
let repo = '';

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return Boolean(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

async function create(dev: 'webgpu' | 'wasm'): Promise<Recognizer> {
  // 4-bit weights are made for GPUs. On a CPU the 8-bit files run about 3.5x faster.
  const format = dev === 'wasm' && repo === SMALL_REPO ? 'q8' : 'q4';
  const pipe = await pipeline('automatic-speech-recognition', repo, {
    device: dev,
    dtype: { encoder_model: format, decoder_model_merged: format },
    progress_callback: (p: { status?: string; loaded?: number; total?: number }) => {
      if (p.status === 'progress_total' && p.total) {
        post({ type: 'progress', loaded: p.loaded ?? 0, total: p.total });
      }
    },
  } as never);
  device = dev;
  return pipe as unknown as Recognizer;
}

async function run(pcm: Float32Array): Promise<string> {
  // Enough for fast Thai speech, yet short enough to stop a looping model early.
  const max_new_tokens = Math.min(440, 60 + Math.ceil((pcm.length / 16000) * 16));
  const options = { language: 'th', task: 'transcribe', max_new_tokens };
  const read = (out: Awaited<ReturnType<Recognizer>>) =>
    (Array.isArray(out) ? out[0]?.text : out.text)?.trim() ?? '';
  if (!recognizer) throw new Error('Model is not loaded');
  try {
    return read(await recognizer(pcm, options));
  } catch (err) {
    if (device !== 'webgpu') throw err;
    // Some phone GPUs accept the model and then fail on the first run.
    recognizer = await create('wasm');
    return read(await recognizer(pcm, options));
  }
}

scope.onmessage = async (ev: MessageEvent<AsrRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') {
      repo = msg.repo;
      try {
        recognizer = await create((await hasWebGpu()) ? 'webgpu' : 'wasm');
      } catch (err) {
        if (!(await hasWebGpu())) throw err;
        recognizer = await create('wasm');
      }
      post({ type: 'done', id: msg.id, device });
    } else {
      post({ type: 'done', id: msg.id, text: await run(msg.pcm), device });
    }
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
