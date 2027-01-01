import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getStorageRoot } from './paths';

export type InstallProfile = 'cpu' | 'cuda';

export interface InstallProgressEvent {
  stage: string;
  progress: number;
  log?: string;
}

const CORE_PACKAGES = [
  'fastapi>=0.115.0',
  'uvicorn[standard]>=0.32.0',
  'pydantic>=2.9.0',
  'numpy>=1.26.0',
  'scipy>=1.13.0',
  'pillow>=10.4.0',
  'pythainlp>=5.0.0',
  'librosa>=0.10.2',
  'soundfile>=0.12.1',
  'python-multipart>=0.0.12',
];

const ML_PACKAGES = [
  'faster-whisper>=1.1.0',
  'transformers>=4.46.0',
  'sentence-transformers>=3.2.0',
  'mediapipe>=0.10.14,<0.10.30',
  'opencv-python-headless>=4.10.0',
];

const OPTIONAL_SHERPA = ['sherpa-onnx>=1.10.30'];

function findExecutable(candidates: string[]): string | null {
  for (const name of candidates) {
    try {
      const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
      const out = execFileSync(cmd, [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const first = out
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      if (first && fs.existsSync(first)) return first;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function resolveAiVenvPath(): string {
  // Desktop packaged app always stores user ML venv inside Documents\88CUT\ai-worker-venv
  if (process.env.DESKTOP_CONTROL_URL) {
    return path.join(getStorageRoot(), 'ai-worker-venv');
  }
  // Dev mode: prefer repo services/ai-worker/.venv if present
  const devCandidate = path.resolve(process.cwd(), '..', '..', 'services', 'ai-worker', '.venv');
  if (fs.existsSync(path.dirname(devCandidate))) {
    return devCandidate;
  }
  return path.join(getStorageRoot(), 'ai-worker-venv');
}

function getVenvPython(venvDir: string): string {
  return process.platform === 'win32'
    ? path.join(venvDir, 'Scripts', 'python.exe')
    : path.join(venvDir, 'bin', 'python');
}

export function getInstallerCapabilities(): {
  hasUv: boolean;
  hasPython: boolean;
  venvDir: string;
  venvExists: boolean;
  canHotSwapWorker: boolean;
} {
  const uv = findExecutable(process.platform === 'win32' ? ['uv.exe', 'uv'] : ['uv']);
  const py = findExecutable(
    process.platform === 'win32' ? ['python.exe', 'python'] : ['python3', 'python'],
  );
  const venvDir = resolveAiVenvPath();
  return {
    hasUv: Boolean(uv),
    hasPython: Boolean(py),
    venvDir,
    venvExists: fs.existsSync(getVenvPython(venvDir)),
    canHotSwapWorker: Boolean(process.env.DESKTOP_CONTROL_URL),
  };
}

function runStreamingCommand(
  cmd: string,
  args: string[],
  onLine: (line: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PIP_DISABLE_PIP_VERSION_CHECK: '1',
        UV_LINK_MODE: 'copy',
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const handleChunk = (buf: Buffer) => {
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (line) onLine(line);
      }
    };

    child.stdout.on('data', handleChunk);
    child.stderr.on('data', handleChunk);
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(cmd)} exited with code ${code}`));
    });
  });
}

export async function triggerWorkerHotSwap(): Promise<{
  restarted: boolean;
  message: string;
}> {
  const controlUrl = process.env.DESKTOP_CONTROL_URL;
  const controlToken = process.env.DESKTOP_CONTROL_TOKEN || '';
  if (!controlUrl) {
    return {
      restarted: false,
      message: 'Running in dev mode — restart "npm run dev:all" to load the updated AI environment.',
    };
  }

  try {
    const res = await fetch(`${controlUrl.replace(/\/+$/, '')}/restart-worker`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-control-token': controlToken,
      },
      signal: AbortSignal.timeout(45_000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return {
        restarted: false,
        message: data.error || `Worker restart failed (${res.status})`,
      };
    }
    return { restarted: true, message: 'Offline AI Worker switched to full ML environment.' };
  } catch (err) {
    return {
      restarted: false,
      message: err instanceof Error ? err.message : 'Failed to contact desktop controller',
    };
  }
}

export async function installOfflineAiPack(params: {
  profile: InstallProfile;
  onProgress: (evt: InstallProgressEvent) => void;
}): Promise<{ venvDir: string; restarted: boolean; message: string }> {
  const emit = params.onProgress;
  const venvDir = resolveAiVenvPath();
  const venvPython = getVenvPython(venvDir);
  const uvBin = findExecutable(process.platform === 'win32' ? ['uv.exe', 'uv'] : ['uv']);
  const pyBin = findExecutable(
    process.platform === 'win32' ? ['python.exe', 'python'] : ['python3', 'python'],
  );

  if (!uvBin && !pyBin) {
    throw new Error(
      'Neither bundled uv nor Python 3.10+ was found. Install Python 3.12 or update to 88CUT v1.0.1+.',
    );
  }

  fs.mkdirSync(path.dirname(venvDir), { recursive: true });

  // Step 1: Create Python 3.12 virtual environment
  emit({
    stage: 'Creating Python 3.12 AI Environment',
    progress: 10,
    log: `Target venv: ${venvDir}`,
  });

  if (!fs.existsSync(venvPython)) {
    if (uvBin) {
      await runStreamingCommand(
        uvBin,
        ['venv', venvDir, '--python', '3.12'],
        (line) => emit({ stage: 'Creating Python 3.12 AI Environment', progress: 14, log: line }),
      );
    } else if (pyBin) {
      await runStreamingCommand(
        pyBin,
        ['-m', 'venv', venvDir],
        (line) => emit({ stage: 'Creating Python 3.12 AI Environment', progress: 14, log: line }),
      );
    }
  }

  const installPkgs = async (
    stage: string,
    progress: number,
    pkgs: string[],
    extraArgs: string[] = [],
  ) => {
    emit({ stage, progress, log: `Installing: ${pkgs.join(', ')}` });
    if (uvBin) {
      await runStreamingCommand(
        uvBin,
        ['pip', 'install', '--python', venvPython, ...extraArgs, ...pkgs],
        (line) => emit({ stage, progress, log: line }),
      );
    } else {
      await runStreamingCommand(
        venvPython,
        ['-m', 'pip', 'install', ...extraArgs, ...pkgs],
        (line) => emit({ stage, progress, log: line }),
      );
    }
  };

  // Step 2: Core FastAPI + Thai NLP + Librosa
  await installPkgs('Installing Core Audio & Thai NLP', 25, CORE_PACKAGES);

  // Step 3: PyTorch (CPU or NVIDIA CUDA)
  const torchIndexUrl =
    params.profile === 'cuda'
      ? 'https://download.pytorch.org/whl/cu124'
      : 'https://download.pytorch.org/whl/cpu';

  await installPkgs(
    params.profile === 'cuda'
      ? 'Installing PyTorch (NVIDIA CUDA GPU)'
      : 'Installing PyTorch (CPU Optimized)',
    45,
    ['torch'],
    ['--index-url', torchIndexUrl],
  );

  // Step 4: Thonburian Whisper, Faster-Whisper, MediaPipe & Multilingual CLIP
  await installPkgs(
    'Installing Whisper ASR, MediaPipe & Multilingual CLIP',
    72,
    ML_PACKAGES,
  );

  // Step 5: Optional Sherpa-ONNX (non-fatal if platform wheel unavailable)
  try {
    await installPkgs('Installing Sherpa-ONNX Zipformer (Optional)', 86, OPTIONAL_SHERPA);
  } catch (err) {
    emit({
      stage: 'Sherpa-ONNX skipped (optional)',
      progress: 88,
      log: `Optional sherpa-onnx skipped: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // Step 6: Hot-swap AI Worker inside Desktop App
  emit({
    stage: 'Activating Full Offline AI Worker',
    progress: 94,
    log: 'Restarting local AI Worker with new ML environment...',
  });
  const swap = await triggerWorkerHotSwap();

  emit({
    stage: 'Offline AI Pack Ready',
    progress: 100,
    log: swap.message,
  });

  return {
    venvDir,
    restarted: swap.restarted,
    message: swap.message,
  };
}
