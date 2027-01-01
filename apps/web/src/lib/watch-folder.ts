import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import {
  createBatchJob,
  getDefaultStyle,
  getSettings,
  getStyleBySlug,
  hasIngestedSignature,
  recordIngestedFile,
} from './db';
import { getStorageRoot } from './paths';
import {
  emitQueueSnapshot,
  initializeQueueWorker,
  scheduleNextTick,
  setWatcherActiveFlag,
} from './queue-worker';

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);
const IGNORED_FOLDERS = new Set(['_done', '_failed']);
const TEMP_SUFFIXES = ['.tmp', '.crdownload', '.part', '.partial', '.download'];

interface WatcherRuntime {
  watcher: FSWatcher | null;
  folderTimers: Map<string, NodeJS.Timeout>;
}

const globalForWatcher = globalThis as unknown as {
  __88cutWatcher?: WatcherRuntime;
};

function getWatcherRuntime(): WatcherRuntime {
  if (!globalForWatcher.__88cutWatcher) {
    globalForWatcher.__88cutWatcher = {
      watcher: null,
      folderTimers: new Map(),
    };
  }
  return globalForWatcher.__88cutWatcher;
}

function isIgnoredName(name: string): boolean {
  if (!name || name.startsWith('.') || name.startsWith('~')) return true;
  const lower = name.toLowerCase();
  return TEMP_SUFFIXES.some((sfx) => lower.endsWith(sfx));
}

async function computeSourceSignature(targetPath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stat = await fs.stat(targetPath);
  if (stat.isFile()) {
    hash.update(`file:${path.basename(targetPath)}:${stat.size}:${Math.floor(stat.mtimeMs)}`);
    return hash.digest('hex');
  }
  if (stat.isDirectory()) {
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && !isIgnoredName(e.name) && VIDEO_EXTS.has(path.extname(e.name).toLowerCase()))
      .map((e) => e.name)
      .sort();
    hash.update(`dir:${path.basename(targetPath)}:`);
    for (const f of files) {
      const fStat = await fs.stat(path.join(targetPath, f));
      hash.update(`${f}:${fStat.size}:${Math.floor(fStat.mtimeMs)}|`);
    }
    return hash.digest('hex');
  }
  return hash.update(targetPath).digest('hex');
}

async function enqueueInboxTarget(targetPath: string, styleSlug: string): Promise<void> {
  try {
    await fs.access(targetPath);
  } catch {
    return;
  }

  const stat = await fs.stat(targetPath);
  if (stat.isFile()) {
    if (!VIDEO_EXTS.has(path.extname(targetPath).toLowerCase())) return;
  } else if (stat.isDirectory()) {
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    const hasVideo = entries.some(
      (e) => e.isFile() && !isIgnoredName(e.name) && VIDEO_EXTS.has(path.extname(e.name).toLowerCase()),
    );
    if (!hasVideo) return;
  } else {
    return;
  }

  const signature = await computeSourceSignature(targetPath);
  if (hasIngestedSignature(signature)) {
    return;
  }

  const style =
    styleSlug === '_default'
      ? getDefaultStyle()
      : getStyleBySlug(styleSlug) ?? getDefaultStyle();
  const settings = getSettings();

  const job = createBatchJob({
    styleId: style.id,
    sourcePath: targetPath,
    automationMode: settings.automationMode,
    maxRetries: 2,
  });

  recordIngestedFile({
    sourcePath: targetPath,
    fileSignature: signature,
    batchJobId: job.id,
  });

  console.log(`[88CUT Inbox] Queued ${path.basename(targetPath)} (style=${style.slug}, mode=${settings.automationMode})`);
  emitQueueSnapshot();
  scheduleNextTick();
}

function handleDetectedFile(absFilePath: string): void {
  const inboxRoot = path.join(getStorageRoot(), 'inbox');
  const rel = path.relative(inboxRoot, absFilePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;

  const parts = rel.split(path.sep).filter(Boolean);
  // Expect at least: [styleSlug, filename] OR [styleSlug, projectSubfolder, filename]
  if (parts.length < 2) return;

  const styleSlug = parts[0];
  if (IGNORED_FOLDERS.has(styleSlug) || isIgnoredName(styleSlug)) return;

  const fileName = parts[parts.length - 1];
  if (isIgnoredName(fileName) || !VIDEO_EXTS.has(path.extname(fileName).toLowerCase())) return;

  if (parts.length === 2) {
    // Single video dropped directly in inbox/{StyleSlug}/video.mp4
    // chokidar awaitWriteFinish (3000ms) already ensured copy completed
    void enqueueInboxTarget(absFilePath, styleSlug);
  } else {
    // Multi-clip project subfolder: inbox/{StyleSlug}/{ProjectFolder}/clip.mp4
    // Apply 5-second settle debounce per subfolder so multi-file copies finish completely
    const projectDir = path.join(inboxRoot, styleSlug, parts[1]);
    const rt = getWatcherRuntime();
    const existing = rt.folderTimers.get(projectDir);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      rt.folderTimers.delete(projectDir);
      void enqueueInboxTarget(projectDir, styleSlug);
    }, 5000);
    rt.folderTimers.set(projectDir, timer);
  }
}

export async function scanInboxNow(): Promise<void> {
  const inboxRoot = path.join(getStorageRoot(), 'inbox');
  try {
    const styleDirs = await fs.readdir(inboxRoot, { withFileTypes: true });
    for (const styleEntry of styleDirs) {
      if (!styleEntry.isDirectory() || IGNORED_FOLDERS.has(styleEntry.name) || isIgnoredName(styleEntry.name)) {
        continue;
      }
      const styleDir = path.join(inboxRoot, styleEntry.name);
      const children = await fs.readdir(styleDir, { withFileTypes: true });
      for (const child of children) {
        if (isIgnoredName(child.name)) continue;
        const childPath = path.join(styleDir, child.name);
        if (child.isFile() && VIDEO_EXTS.has(path.extname(child.name).toLowerCase())) {
          await enqueueInboxTarget(childPath, styleEntry.name);
        } else if (child.isDirectory()) {
          await enqueueInboxTarget(childPath, styleEntry.name);
        }
      }
    }
  } catch (err) {
    console.warn('[88CUT Inbox] Scan failed:', err);
  }
}

export function startWatchFolder(): void {
  initializeQueueWorker();
  const rt = getWatcherRuntime();
  if (rt.watcher) {
    setWatcherActiveFlag(true);
    return;
  }

  const inboxRoot = path.join(getStorageRoot(), 'inbox');
  const watcher = chokidar.watch(inboxRoot, {
    persistent: true,
    ignoreInitial: false,
    depth: 3,
    ignored: (filePath: string) => {
      const base = path.basename(filePath);
      if (isIgnoredName(base)) return true;
      const rel = path.relative(inboxRoot, filePath);
      const firstSeg = rel.split(path.sep)[0];
      return IGNORED_FOLDERS.has(firstSeg);
    },
    awaitWriteFinish: {
      stabilityThreshold: 3000,
      pollInterval: 500,
    },
  });

  watcher.on('add', (filePath) => {
    handleDetectedFile(filePath);
  });

  watcher.on('error', (err) => {
    console.error('[88CUT Inbox] Watcher error:', err);
  });

  rt.watcher = watcher;
  setWatcherActiveFlag(true);
  console.log(`[88CUT Inbox] Watch Folder active -> ${inboxRoot}`);
}

export async function stopWatchFolder(): Promise<void> {
  const rt = getWatcherRuntime();
  for (const timer of rt.folderTimers.values()) {
    clearTimeout(timer);
  }
  rt.folderTimers.clear();
  if (rt.watcher) {
    await rt.watcher.close();
    rt.watcher = null;
  }
  setWatcherActiveFlag(false);
}

export async function ensureWatchFolderSynced(): Promise<void> {
  initializeQueueWorker();
  const settings = getSettings();
  if (settings.watchFolderEnabled) {
    startWatchFolder();
  } else {
    await stopWatchFolder();
  }
}
