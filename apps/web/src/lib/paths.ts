import fs from 'node:fs';
import path from 'node:path';

let cachedStorageRoot: string | null = null;

/**
 * Resolves the canonical ./storage root directory regardless of whether
 * Next.js was started from the monorepo root or apps/web.
 */
export function getStorageRoot(): string {
  if (cachedStorageRoot) return cachedStorageRoot;

  if (process.env.STORAGE_ROOT) {
    cachedStorageRoot = path.resolve(process.env.STORAGE_ROOT);
  } else if (process.env.VERCEL) {
    cachedStorageRoot = '/tmp/88cut-storage';
  } else {
    const cwd = process.cwd();
    const candidateFromWeb = path.resolve(cwd, '..', '..', 'storage');
    const candidateFromRoot = path.resolve(cwd, 'storage');
    if (fs.existsSync(candidateFromRoot)) {
      cachedStorageRoot = candidateFromRoot;
    } else if (fs.existsSync(candidateFromWeb)) {
      cachedStorageRoot = candidateFromWeb;
    } else if (path.basename(cwd) === 'web' && path.basename(path.dirname(cwd)) === 'apps') {
      cachedStorageRoot = candidateFromWeb;
    } else {
      cachedStorageRoot = candidateFromRoot;
    }
  }

  ensureBaseStorageDirs(cachedStorageRoot);
  return cachedStorageRoot;
}

export function ensureBaseStorageDirs(root: string): void {
  const dirs = [
    'db',
    'uploads',
    'proxies',
    'renders',
    path.join('assets', 'sfx'),
    path.join('assets', 'bgm'),
    path.join('assets', 'fonts'),
    path.join('assets', 'luts'),
    path.join('inbox', '_default'),
    path.join('inbox', '_done'),
    path.join('inbox', '_failed'),
  ];
  for (const rel of dirs) {
    fs.mkdirSync(path.join(root, rel), { recursive: true });
  }
}

export function ensureStyleInboxDir(slug: string): string {
  const safeSlug = slug.replace(/[^a-z0-9-]/gi, '').toLowerCase();
  if (!safeSlug) throw new Error('Invalid style slug');
  const target = path.join(getStorageRoot(), 'inbox', safeSlug);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

/**
 * Safely resolves a relative path inside storage/, throwing if it escapes storage root.
 */
export function resolveStoragePath(relativePath: string): string {
  const root = getStorageRoot();
  const normalized = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(root, normalized);
  const rel = path.relative(root, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Unsafe storage path outside storage root: ${relativePath}`);
  }
  return resolved;
}

export function toRelativeStoragePath(absolutePath: string): string {
  const root = getStorageRoot();
  const rel = path.relative(root, path.resolve(absolutePath));
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path is outside storage root: ${absolutePath}`);
  }
  return rel.split(path.sep).join('/');
}

export function toMediaApiUrl(relativePath: string): string {
  const cleaned = relativePath.replace(/^\/+/, '').split(path.sep).join('/');
  const encoded = cleaned
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `/api/media/${encoded}`;
}

export function fromMediaApiUrl(urlOrPath: string): string {
  if (urlOrPath.startsWith('/api/media/')) {
    return urlOrPath
      .slice('/api/media/'.length)
      .split('/')
      .map((s) => decodeURIComponent(s))
      .join('/');
  }
  return urlOrPath;
}

export function sanitizeFilename(name: string): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  const safeBase = base
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${safeBase || 'media'}${ext.toLowerCase()}`;
}

export function getAiWorkerUrl(): string {
  return (process.env.AI_WORKER_URL || 'http://127.0.0.1:8001').replace(/\/+$/, '');
}
