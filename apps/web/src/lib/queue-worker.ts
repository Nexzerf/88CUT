import fs from 'node:fs/promises';
import path from 'node:path';
import { runAutoEditPipeline } from './auto-editor';
import {
  createProject,
  generateId,
  getBatchJobById,
  getDefaultStyle,
  getNextQueuedBatchJob,
  getProjectById,
  getSettings,
  getStyleById,
  listBatchJobs,
  recoverInterruptedBatchJobs,
  updateBatchJob,
  updateProject,
  updateSettings,
} from './db';
import { probeMediaFile } from './ffprobe';
import { resolveStoragePath, sanitizeFilename } from './paths';
import { broadcastQueueEvent, type QueueSnapshotEvent } from './queue-events';
import { renderProjectToMp4 } from './renderer';
import { sendQueueWebhook } from './webhook';
import { workerCleanupMemory } from './worker-client';
import type { BatchJobRecord, ProjectMediaItem } from '@/types/timeline';

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);

interface QueueRuntimeState {
  initialized: boolean;
  running: boolean;
  activeJobId: string | null;
  cancelledJobIds: Set<string>;
  watcherActive: boolean;
  approveRenderQueue: string[];
}

const globalForQueue = globalThis as unknown as {
  __88cutQueueState?: QueueRuntimeState;
};

function getQueueState(): QueueRuntimeState {
  if (!globalForQueue.__88cutQueueState) {
    globalForQueue.__88cutQueueState = {
      initialized: false,
      running: false,
      activeJobId: null,
      cancelledJobIds: new Set<string>(),
      watcherActive: false,
      approveRenderQueue: [],
    };
  }
  return globalForQueue.__88cutQueueState;
}

export function setWatcherActiveFlag(active: boolean): void {
  getQueueState().watcherActive = active;
  emitQueueSnapshot();
}

export function getQueueSnapshot(): QueueSnapshotEvent {
  const settings = getSettings();
  const state = getQueueState();
  return {
    jobs: listBatchJobs(),
    activeJobId: state.activeJobId,
    watcherActive: state.watcherActive,
    queuePaused: settings.queuePaused,
    automationMode: settings.automationMode,
    timestamp: new Date().toISOString(),
  };
}

export function emitQueueSnapshot(): void {
  broadcastQueueEvent(getQueueSnapshot());
}

export function initializeQueueWorker(): void {
  const state = getQueueState();
  if (state.initialized) return;
  state.initialized = true;

  const recovered = recoverInterruptedBatchJobs();
  if (recovered > 0) {
    console.log(`[88CUT Queue] Crash recovery processed ${recovered} interrupted job(s).`);
  }
  emitQueueSnapshot();
  scheduleNextTick();
}

export function scheduleNextTick(): void {
  setTimeout(() => {
    void processNextJobIfIdle();
  }, 150);
}

async function moveSourceToArchive(sourcePath: string, bucket: '_done' | '_failed', errorText?: string): Promise<void> {
  try {
    await fs.access(sourcePath);
  } catch {
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const baseName = path.basename(sourcePath);

  const destDir =
    bucket === '_done'
      ? resolveStoragePath(`inbox/_done/${today}`)
      : resolveStoragePath(`inbox/_failed/${stamp}_${sanitizeFilename(baseName)}`);

  await fs.mkdir(destDir, { recursive: true });
  const destPath = bucket === '_done' ? path.join(destDir, `${stamp}_${baseName}`) : path.join(destDir, baseName);

  try {
    await fs.rename(sourcePath, destPath);
  } catch {
    // Cross-device rename fallback: copy + remove
    await fs.cp(sourcePath, destPath, { recursive: true });
    await fs.rm(sourcePath, { recursive: true, force: true });
  }

  if (bucket === '_failed' && errorText) {
    const logPath = path.join(destDir, 'error.log');
    await fs.writeFile(
      logPath,
      `[88CUT Batch Failure]\nTimestamp: ${new Date().toISOString()}\nSource: ${sourcePath}\nError:\n${errorText}\n`,
      'utf8',
    );
  }
}

async function collectSourceVideoFiles(sourcePath: string): Promise<string[]> {
  const stat = await fs.stat(sourcePath);
  if (stat.isFile()) {
    return VIDEO_EXTS.has(path.extname(sourcePath).toLowerCase()) ? [sourcePath] : [];
  }
  if (stat.isDirectory()) {
    const entries = await fs.readdir(sourcePath, { withFileTypes: true });
    const videos: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(sourcePath, entry.name);
      if (entry.isFile() && VIDEO_EXTS.has(path.extname(entry.name).toLowerCase())) {
        videos.push(full);
      }
    }
    videos.sort((a, b) => a.localeCompare(b));
    return videos;
  }
  return [];
}

async function ingestJobSourceToProject(job: BatchJobRecord): Promise<string> {
  if (job.projectId && getProjectById(job.projectId)) {
    return job.projectId;
  }

  const videoFiles = await collectSourceVideoFiles(job.sourcePath);
  if (videoFiles.length === 0) {
    throw new Error(`No supported video files found in ${job.sourcePath}`);
  }

  const style = getStyleById(job.styleId) ?? getDefaultStyle();
  const projectName = path
    .basename(job.sourcePath, path.extname(job.sourcePath))
    .replace(/[_-]+/g, ' ')
    .trim() || 'Batch Project';

  const project = createProject({
    name: projectName,
    styleId: style.id,
    aspectRatio: style.aspectRatio,
    status: 'analyzing',
  });

  const mediaItems: ProjectMediaItem[] = [];
  for (const srcFile of videoFiles) {
    const mediaId = generateId('clip');
    const safeName = sanitizeFilename(path.basename(srcFile));
    const relPath = `uploads/${project.id}/${mediaId}_${safeName}`;
    const destAbs = resolveStoragePath(relPath);
    await fs.mkdir(path.dirname(destAbs), { recursive: true });
    await fs.copyFile(srcFile, destAbs);

    const probe = await probeMediaFile(destAbs);
    const stat = await fs.stat(destAbs);
    mediaItems.push({
      id: mediaId,
      name: path.basename(srcFile),
      filePath: relPath,
      role: 'unclassified',
      durationSec: Math.round(probe.durationSec * 100) / 100,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      hasAudio: probe.hasAudio,
      sizeBytes: stat.size,
    });
  }

  updateProject(project.id, { media: mediaItems });
  updateBatchJob(job.id, { projectId: project.id });
  emitQueueSnapshot();
  return project.id;
}

async function renderAndFinishJob(job: BatchJobRecord, projectId: string): Promise<void> {
  const state = getQueueState();
  const settings = getSettings();

  if (state.cancelledJobIds.has(job.id)) {
    throw new Error('CANCELLED_BY_USER');
  }

  updateBatchJob(job.id, {
    status: 'rendering',
    stage: 'Rendering MP4 + SRT',
    progress: 60,
  });
  emitQueueSnapshot();

  const renderRes = await renderProjectToMp4({
    projectId,
    uploadToDrive: settings.driveAutoUpload || job.automationMode === 'full_auto',
    onProgress: (evt) => {
      const scaled = Math.min(98, Math.round(60 + evt.progress * 0.38));
      const nextStatus = evt.stage.toLowerCase().includes('upload') ? 'uploading' : 'rendering';
      updateBatchJob(job.id, {
        status: nextStatus,
        stage: evt.detail ? `${evt.stage} (${evt.detail})` : evt.stage,
        progress: scaled,
      });
      emitQueueSnapshot();
    },
  });

  if (state.cancelledJobIds.has(job.id)) {
    throw new Error('CANCELLED_BY_USER');
  }

  await moveSourceToArchive(job.sourcePath, '_done');

  updateBatchJob(job.id, {
    status: 'completed',
    stage: renderRes.driveUrl ? 'Completed · Uploaded to Drive' : 'Completed · Saved Locally',
    progress: 100,
    outputMp4Path: renderRes.mp4RelPath,
    outputSrtPath: renderRes.srtRelPath,
    driveUrl: renderRes.driveUrl,
    errorMessage: null,
  });
  emitQueueSnapshot();

  await sendQueueWebhook({
    title: `88CUT Render Complete: ${renderRes.fileName}`,
    description: renderRes.driveUrl
      ? `Rendered and uploaded to Google Drive.`
      : `Rendered locally to storage/renders/${renderRes.fileName}`,
    status: 'success',
    fields: [
      { name: 'Job ID', value: job.id, inline: true },
      { name: 'Mode', value: job.automationMode, inline: true },
      ...(renderRes.driveUrl ? [{ name: 'Google Drive', value: renderRes.driveUrl, inline: false }] : []),
    ],
  });
}

async function executeSingleJob(job: BatchJobRecord, renderOnly = false): Promise<void> {
  const state = getQueueState();
  state.activeJobId = job.id;
  state.cancelledJobIds.delete(job.id);

  try {
    let projectId = job.projectId;

    if (!renderOnly) {
      updateBatchJob(job.id, {
        status: 'processing',
        stage: 'Ingesting Source Media',
        progress: 5,
        errorMessage: null,
      });
      emitQueueSnapshot();

      projectId = await ingestJobSourceToProject(job);

      if (state.cancelledJobIds.has(job.id)) {
        throw new Error('CANCELLED_BY_USER');
      }

      await runAutoEditPipeline(projectId, (evt) => {
        const scaled = Math.min(55, Math.round(10 + evt.progress * 0.45));
        updateBatchJob(job.id, {
          status: 'processing',
          stage: evt.detail ? `${evt.stage} · ${evt.detail}` : evt.stage,
          progress: scaled,
        });
        emitQueueSnapshot();
      });

      if (state.cancelledJobIds.has(job.id)) {
        throw new Error('CANCELLED_BY_USER');
      }

      if (job.automationMode === 'draft_only') {
        updateProject(projectId, { status: 'awaiting_review' });
        updateBatchJob(job.id, {
          status: 'awaiting_review',
          stage: 'Awaiting Caption Review',
          progress: 55,
        });
        emitQueueSnapshot();
        return;
      }
    }

    if (!projectId) {
      throw new Error('Missing projectId for render stage');
    }

    await renderAndFinishJob(job, projectId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'CANCELLED_BY_USER') {
      updateBatchJob(job.id, {
        status: 'cancelled',
        stage: 'Cancelled',
        errorMessage: 'Cancelled by user',
      });
      emitQueueSnapshot();
      return;
    }

    const latest = getBatchJobById(job.id);
    const nextRetry = (latest?.retryCount ?? job.retryCount) + 1;
    const maxRetries = latest?.maxRetries ?? job.maxRetries;

    if (nextRetry < maxRetries) {
      updateBatchJob(job.id, {
        status: 'queued',
        stage: `Retrying (${nextRetry}/${maxRetries})`,
        progress: 0,
        retryCount: nextRetry,
        errorMessage: msg,
      });
      emitQueueSnapshot();
    } else {
      updateBatchJob(job.id, {
        status: 'failed',
        stage: 'Failed',
        retryCount: nextRetry,
        errorMessage: msg,
      });
      emitQueueSnapshot();
      await moveSourceToArchive(job.sourcePath, '_failed', msg);
      await sendQueueWebhook({
        title: `88CUT Batch Failed: ${path.basename(job.sourcePath)}`,
        description: msg.slice(0, 350),
        status: 'error',
        fields: [
          { name: 'Job ID', value: job.id, inline: true },
          { name: 'Retries', value: `${nextRetry}/${maxRetries}`, inline: true },
        ],
      });
    }
  } finally {
    state.activeJobId = null;
    // Always reclaim Python RAM/VRAM between jobs
    await workerCleanupMemory(false);
    emitQueueSnapshot();
  }
}

export async function processNextJobIfIdle(): Promise<void> {
  const state = getQueueState();
  if (state.running) return;

  const settings = getSettings();
  if (settings.queuePaused) return;

  // First check approved draft jobs waiting to render
  let approvedJob: BatchJobRecord | null = null;
  while (state.approveRenderQueue.length > 0 && !approvedJob) {
    const nextId = state.approveRenderQueue.shift()!;
    const candidate = getBatchJobById(nextId);
    if (candidate && candidate.status === 'awaiting_review' && candidate.projectId) {
      approvedJob = candidate;
    }
  }

  const nextJob = approvedJob ?? getNextQueuedBatchJob();
  if (!nextJob) return;

  state.running = true;
  try {
    await executeSingleJob(nextJob, Boolean(approvedJob));
  } finally {
    state.running = false;
    scheduleNextTick();
  }
}

export function cancelBatchJob(id: string): BatchJobRecord | null {
  const state = getQueueState();
  const job = getBatchJobById(id);
  if (!job) return null;

  if (state.activeJobId === id) {
    state.cancelledJobIds.add(id);
  }
  const updated = updateBatchJob(id, {
    status: 'cancelled',
    stage: 'Cancelled',
    errorMessage: 'Cancelled by user',
  });
  emitQueueSnapshot();
  return updated;
}

export function retryBatchJob(id: string): BatchJobRecord | null {
  const job = getBatchJobById(id);
  if (!job) return null;
  const updated = updateBatchJob(id, {
    status: 'queued',
    stage: 'Queued (Retry)',
    progress: 0,
    retryCount: 0,
    errorMessage: null,
  });
  emitQueueSnapshot();
  scheduleNextTick();
  return updated;
}

export function approveBatchJobForRender(id: string): BatchJobRecord | null {
  const job = getBatchJobById(id);
  if (!job || job.status !== 'awaiting_review') return null;
  const state = getQueueState();
  if (!state.approveRenderQueue.includes(id)) {
    state.approveRenderQueue.push(id);
  }
  updateBatchJob(id, { stage: 'Approved · Waiting for Render' });
  emitQueueSnapshot();
  scheduleNextTick();
  return getBatchJobById(id);
}

export function approveAllAwaitingReviewJobs(): number {
  const jobs = listBatchJobs().filter((j) => j.status === 'awaiting_review');
  const state = getQueueState();
  let count = 0;
  for (const job of jobs) {
    if (!state.approveRenderQueue.includes(job.id)) {
      state.approveRenderQueue.push(job.id);
    }
    updateBatchJob(job.id, { stage: 'Approved · Waiting for Render' });
    count++;
  }
  if (count > 0) {
    emitQueueSnapshot();
    scheduleNextTick();
  }
  return count;
}

export function setQueuePaused(paused: boolean): void {
  updateSettings({ queuePaused: paused });
  emitQueueSnapshot();
  if (!paused) {
    scheduleNextTick();
  }
}
