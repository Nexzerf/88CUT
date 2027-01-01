#!/usr/bin/env node
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'apps', 'web');
const WORKER_DIR = path.join(ROOT, 'services', 'ai-worker');
const DESKTOP_RESOURCES = path.join(ROOT, 'apps', 'desktop', 'resources');

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
  return true;
}

function findServerJsDir(standaloneRoot) {
  if (fs.existsSync(path.join(standaloneRoot, 'server.js'))) {
    return standaloneRoot;
  }
  // Check common monorepo nested path (apps/web/server.js)
  const nested = path.join(standaloneRoot, 'apps', 'web');
  if (fs.existsSync(path.join(nested, 'server.js'))) {
    return nested;
  }
  // Fallback BFS up to depth 3
  const queue = [{ dir: standaloneRoot, depth: 0 }];
  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    if (depth > 3) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name === 'server.js') return dir;
      if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
        queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
      }
    }
  }
  throw new Error(`Could not locate server.js inside ${standaloneRoot}`);
}

function resolveExecutable(name) {
  try {
    const cmd = process.platform === 'win32' ? `where.exe ${name}` : `which ${name}`;
    const out = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first && fs.existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

console.log('[88CUT Desktop] Staging resources into apps/desktop/resources ...');
fs.rmSync(DESKTOP_RESOURCES, { recursive: true, force: true });
fs.mkdirSync(DESKTOP_RESOURCES, { recursive: true });

// 1. Stage Next.js standalone server
const standaloneRoot = path.join(WEB_DIR, '.next', 'standalone');
if (!fs.existsSync(standaloneRoot)) {
  throw new Error(
    `Next.js standalone output missing at ${standaloneRoot}. Run "npm run build" first.`,
  );
}

const webOutDir = path.join(DESKTOP_RESOURCES, 'web');
const serverDir = findServerJsDir(standaloneRoot);

// Copy the entire standalone root first so top-level node_modules are preserved
copyDir(standaloneRoot, webOutDir);

// Compute where server.js lives inside webOutDir
const relServerDir = path.relative(standaloneRoot, serverDir);
const stagedServerDir = relServerDir ? path.join(webOutDir, relServerDir) : webOutDir;

// Copy static assets alongside server.js
copyDir(path.join(WEB_DIR, '.next', 'static'), path.join(stagedServerDir, '.next', 'static'));
if (fs.existsSync(path.join(WEB_DIR, 'public'))) {
  copyDir(path.join(WEB_DIR, 'public'), path.join(stagedServerDir, 'public'));
}

// Copy Remotion composition sources so @remotion/bundler works in packaged desktop mode
copyDir(path.join(WEB_DIR, 'src', 'remotion'), path.join(stagedServerDir, 'src', 'remotion'));
copyDir(path.join(WEB_DIR, 'src', 'types'), path.join(stagedServerDir, 'src', 'types'));
fs.copyFileSync(
  path.join(WEB_DIR, 'tsconfig.json'),
  path.join(stagedServerDir, 'tsconfig.json'),
);

// Write a small manifest telling Electron the exact relative path to server.js
fs.writeFileSync(
  path.join(DESKTOP_RESOURCES, 'manifest.json'),
  JSON.stringify(
    {
      serverRelDir: relServerDir ? relServerDir.split(path.sep).join('/') : '.',
      platform: process.platform,
      arch: process.arch,
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

// 2. Stage Python AI Worker sources (fallback & reference)
const workerOutDir = path.join(DESKTOP_RESOURCES, 'ai-worker');
copyDir(path.join(WORKER_DIR, 'app'), path.join(workerOutDir, 'app'));
for (const fname of ['run_worker.py', 'requirements.txt', 'requirements-core.txt']) {
  const srcFile = path.join(WORKER_DIR, fname);
  if (fs.existsSync(srcFile)) {
    fs.copyFileSync(srcFile, path.join(workerOutDir, fname));
  }
}

// 3. Stage PyInstaller AI Worker bundle if built
const pyDistDir = path.join(WORKER_DIR, 'dist', '88cut-ai-worker');
if (fs.existsSync(pyDistDir)) {
  console.log('[88CUT Desktop] Including standalone PyInstaller 88cut-ai-worker binary.');
  copyDir(pyDistDir, path.join(DESKTOP_RESOURCES, 'ai-worker-bin'));
}

// 4. Stage portable runtime binaries (node.exe, ffmpeg.exe, ffprobe.exe)
const runtimeDir = path.join(DESKTOP_RESOURCES, 'runtime');
fs.mkdirSync(runtimeDir, { recursive: true });

const nodeExe = process.execPath;
if (nodeExe && fs.existsSync(nodeExe)) {
  const targetName = process.platform === 'win32' ? 'node.exe' : 'node';
  fs.copyFileSync(nodeExe, path.join(runtimeDir, targetName));
  console.log(`[88CUT Desktop] Bundled Node runtime: ${nodeExe}`);
}

for (const tool of ['ffmpeg', 'ffprobe', 'uv']) {
  const found = resolveExecutable(tool);
  if (found) {
    const ext = process.platform === 'win32' ? '.exe' : '';
    fs.copyFileSync(found, path.join(runtimeDir, `${tool}${ext}`));
    console.log(`[88CUT Desktop] Bundled ${tool}: ${found}`);
  } else {
    console.warn(`[88CUT Desktop] Warning: ${tool} not found on PATH during staging.`);
  }
}

console.log('[88CUT Desktop] Staging complete -> apps/desktop/resources');
