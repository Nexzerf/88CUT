#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'apps', 'web');
const WORKER_DIR = path.join(ROOT, 'services', 'ai-worker');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const result = {};
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      result[key] = val;
    }
  }
  return result;
}

const fileEnv = loadEnvFile(path.join(ROOT, '.env'));
const sharedEnv = {
  ...process.env,
  ...fileEnv,
  STORAGE_ROOT: process.env.STORAGE_ROOT || fileEnv.STORAGE_ROOT || path.join(ROOT, 'storage'),
  AI_WORKER_PORT: process.env.AI_WORKER_PORT || fileEnv.AI_WORKER_PORT || '8001',
  AI_WORKER_URL: process.env.AI_WORKER_URL || fileEnv.AI_WORKER_URL || 'http://127.0.0.1:8001',
};

function resolvePythonBin() {
  const isWin = process.platform === 'win32';
  const venvBin = isWin
    ? path.join(WORKER_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(WORKER_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(venvBin)) return venvBin;
  return isWin ? 'python' : 'python3';
}

const children = [];

function startService(name, cmd, args, cwd, colorCode) {
  const prefix = `\x1b[${colorCode}m[${name}]\x1b[0m`;
  const child = spawn(cmd, args, {
    cwd,
    env: sharedEnv,
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });

  const pipeLines = (stream, isErr) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (isErr) {
          process.stderr.write(`${prefix} ${line}\n`);
        } else {
          process.stdout.write(`${prefix} ${line}\n`);
        }
      }
    });
    stream.on('end', () => {
      if (buf) {
        const out = isErr ? process.stderr : process.stdout;
        out.write(`${prefix} ${buf}\n`);
      }
    });
  };

  pipeLines(child.stdout, false);
  pipeLines(child.stderr, true);

  child.on('exit', (code, signal) => {
    process.stdout.write(`${prefix} exited (code=${code ?? 'null'}, signal=${signal ?? 'none'})\n`);
  });

  children.push(child);
  return child;
}

function shutdown(signal) {
  process.stdout.write(`\n[88CUT] Shutting down (${signal})...\n`);
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  }
  setTimeout(() => process.exit(0), 600);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

const pythonBin = resolvePythonBin();
const workerPort = sharedEnv.AI_WORKER_PORT;
const webPort = sharedEnv.PORT || '3000';

console.log(`[88CUT] Starting services...`);
console.log(`[88CUT] Web Studio  -> http://localhost:${webPort}`);
console.log(`[88CUT] AI Worker   -> http://127.0.0.1:${workerPort} (${pythonBin})`);
console.log(`[88CUT] Storage     -> ${sharedEnv.STORAGE_ROOT}`);

startService(
  'ai-worker',
  pythonBin,
  ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(workerPort)],
  WORKER_DIR,
  '36',
);

startService(
  'web',
  'npm',
  ['run', 'dev', '--', '--port', String(webPort)],
  WEB_DIR,
  '34',
);
