import * as ort from 'onnxruntime-web/wasm';

/** Keep in step with package.json: the wasm file must match the JS. */
const ORT_VERSION = '1.31.1';

/** Called once per worker, before the first session is made. */
export function setupOrt(threads: number): typeof ort {
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
  ort.env.wasm.wasmPaths = {
    mjs: `${base}ort-wasm-simd-threaded.mjs`,
    wasm: `${base}ort-wasm-simd-threaded.wasm`,
  };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? threads : 1;
  ort.env.logLevel = 'error';
  return ort;
}
