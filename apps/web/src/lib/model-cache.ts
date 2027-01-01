/** Downloads model files once and keeps them in the browser's cache storage. */

const CACHE = '88cut-models-v1';

export interface ModelFile {
  url: string;
  /** Known size, used for the progress bar before the server answers. */
  bytes: number;
}

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

async function download(file: ModelFile, onBytes: (loaded: number) => void): Promise<Uint8Array> {
  const cache = await openCache();
  const hit = await cache?.match(file.url).catch(() => undefined);
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer());
    onBytes(bytes.length);
    return bytes;
  }
  const res = await fetch(file.url);
  if (!res.ok || !res.body) throw new Error(`Model download failed (${res.status})`);
  const parts: Uint8Array[] = [];
  let loaded = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    onBytes(loaded);
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  // Storage may be full or private; the model still works for this visit.
  await cache?.put(file.url, new Response(out)).catch(() => undefined);
  return out;
}

/** Fetches several files side by side and reports their combined progress in bytes. */
export async function loadModelFiles(
  files: ModelFile[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array[]> {
  const loaded = files.map(() => 0);
  const total = files.reduce((a, f) => a + f.bytes, 0);
  return Promise.all(
    files.map((f, i) =>
      download(f, (n) => {
        loaded[i] = Math.min(n, f.bytes);
        onProgress?.(loaded.reduce((a, b) => a + b, 0), total);
      }),
    ),
  );
}
