'use client';

import type { ProjectMediaItem, ProjectRecord, StyleBlueprint, TimelineJSON, AspectRatio } from '@/types/timeline';
import { OUTRO_FRAMES } from './timeline-math';
import {
  clientGenerateId,
  createClientProject,
  deleteMediaBlob,
  getBlobForSrc,
  getStyleOrDefault,
  loadStoredSettings,
  probeBrowserVideo,
  saveMediaBlob,
} from './web-storage';
import { DriveError, connectDrive, uploadToDrive } from './drive-upload';
import { getActiveProject, updateAspectRatioDimensions, useStudioStore, type DeliveryState, type JobStep } from '@/store/studio-store';

const VIDEO_NAME = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|hevc)$/i;
const byName = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

let controller: AbortController | null = null;

export const EDIT_STEPS: JobStep[] = ['analyze', 'clean', 'model', 'transcribe', 'compose'];

export const STEP_LABELS: Record<JobStep, string> = {
  analyze: 'วิเคราะห์คลิป',
  clean: 'ตัดเสียงรบกวน',
  model: 'เตรียม AI ฟังภาษาไทย',
  transcribe: 'ถอดเสียงเป็นซับ',
  compose: 'ตัดต่อ จัดกล้อง เกรดสี',
  render: 'เรนเดอร์วิดีโอ',
};

/** The screen must stay on: phones pause encoders as soon as they lock. */
async function keepAwake(): Promise<() => void> {
  let lock: WakeLockSentinel | null = null;
  let released = false;
  const acquire = async () => {
    if (released || document.visibilityState !== 'visible') return;
    lock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
    if (released) void lock?.release();
  };
  await acquire();
  document.addEventListener('visibilitychange', acquire);
  return () => {
    released = true;
    document.removeEventListener('visibilitychange', acquire);
    void lock?.release().catch(() => undefined);
  };
}

export function createProject(): void {
  const s = useStudioStore.getState();
  const proj = createClientProject(`คลิปที่ ${s.projects.length + 1}`);
  s.upsertProject(proj);
  s.setActiveProjectId(proj.id);
  s.setMobileTab('clips');
  s.setLeftTab('media');
}

export async function addClips(files: FileList | File[] | null): Promise<void> {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  if (!project || !files || files.length === 0 || s.importing > 0 || s.job.status === 'running') return;
  const videos = Array.from(files)
    .filter((f) => f.type.startsWith('video/') || VIDEO_NAME.test(f.name))
    .sort((a, b) => byName.compare(a.name, b.name));
  if (videos.length === 0) {
    s.notify('error', 'ไฟล์ที่เลือกไม่ใช่วิดีโอ ใช้ไฟล์ MP4, MOV หรือ WebM ได้ครับ');
    return;
  }

  void navigator.storage?.persist?.().catch(() => undefined);
  const failed: string[] = [];
  let notSaved = false;
  for (let i = 0; i < videos.length; i++) {
    s.setImporting(videos.length - i);
    const file = videos[i];
    const id = clientGenerateId('clip');
    try {
      const { url, persisted } = await saveMediaBlob(id, file);
      notSaved ||= !persisted;
      const probe = await probeBrowserVideo(file, url);
      const item: ProjectMediaItem = {
        id,
        name: file.name,
        filePath: `idb://${id}`,
        mediaUrl: url,
        role: 'unclassified',
        autoRole: true,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        fps: 30,
        hasAudio: probe.hasAudio,
        sizeBytes: file.size,
      };
      s.patchProject(project.id, (p) => ({ media: [...p.media, item] }));
    } catch {
      failed.push(file.name);
      await deleteMediaBlob(id);
    }
  }
  s.setImporting(0);
  if (failed.length > 0) {
    s.notify('error', `เปิดไม่ได้ ${failed.length} ไฟล์ (${failed[0]}) เบราว์เซอร์นี้ไม่รองรับไฟล์แบบนี้ ลอง Safari หรือไฟล์ MP4 ครับ`);
  } else if (notSaved) {
    s.notify('info', 'พื้นที่เครื่องเหลือน้อย คลิปจะอยู่จนกว่าจะปิดหน้านี้ ตัดให้เสร็จก่อนปิดนะครับ');
  }
}

export function cancelJob(): void {
  controller?.abort();
  useStudioStore.getState().clearJob();
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

async function runJob(steps: JobStep[], work: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const s = useStudioStore.getState();
  if (s.job.status === 'running') return;
  const own = new AbortController();
  controller = own;
  s.setIsPlaying(false);
  s.setResultOpen(false);
  s.dismissNotice();
  s.setJob({ status: 'running', steps, step: steps[0], label: STEP_LABELS[steps[0]], detail: '', progress: 0, error: null });
  const letSleep = await keepAwake();
  try {
    await work(own.signal);
    if (!own.signal.aborted) s.clearJob();
  } catch (err) {
    if (own.signal.aborted || isAbort(err)) return;
    console.error('[88CUT]', err);
    s.setJob({
      status: 'failed',
      error: err instanceof Error && /[ก-๙]/.test(err.message) ? err.message : 'มีบางอย่างผิดพลาด ลองใหม่อีกครั้งครับ',
    });
  } finally {
    letSleep();
  }
}

/** Progress only moves while this job is the current one. */
function report(signal: AbortSignal, step: JobStep, label: string, detail: string | undefined, progress: number) {
  if (signal.aborted) return;
  const s = useStudioStore.getState();
  s.setJob({ step, label, detail: detail ?? '', progress: Math.max(s.job.progress, Math.round(progress)) });
}

async function cut(signal: AbortSignal, share: number): Promise<void> {
  const s = useStudioStore.getState();
  const project = getActiveProject(s)!;
  const { runWebAutoEditPipeline } = await import('./web-auto-editor');
  const out = await runWebAutoEditPipeline({
    project,
    style: getStyleOrDefault(s.styles, project.styleId),
    assets: s.assets,
    settings: s.settings ?? loadStoredSettings(),
    scriptText: s.scriptDraft,
    signal,
    onProgress: (p) => {
      if (p.step !== 'done') report(signal, p.step, p.label, p.detail, p.progress * share);
    },
  });
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');

  const before = useStudioStore.getState().projects.find((p) => p.id === project.id)?.timeline;
  s.patchProject(project.id, (p) => ({
    timeline: out.timeline,
    media: p.media.map((m) => {
      const analysed = out.media.find((x) => x.id === m.id);
      return analysed && m.autoRole ? { ...m, role: analysed.role } : m;
    }),
    status: 'ready',
  }));
  useStudioStore.setState((st) => ({
    past: before ? [...st.past.slice(-39), before] : [],
    future: [],
    selectedItem: null,
  }));
  s.setCurrentFrame(0);
  const message = out.warning ?? out.summary;
  if (message) s.notify('info', message);
}

async function render(signal: AbortSignal, from: number): Promise<void> {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  const timeline = project?.timeline;
  if (!project || !timeline) throw new Error('ยังไม่มีคลิปที่ตัดแล้ว กด “ตัดให้เลย” ก่อนครับ');
  s.setResult(null);
  const { exportTimelineInBrowser } = await import('./web-exporter');
  const out = await exportTimelineInBrowser({
    timeline,
    projectName: project.name,
    getBlob: getBlobForSrc,
    signal,
    onProgress: (p) => report(signal, 'render', p.label, p.detail, from + (p.progress / 100) * (100 - from)),
  });
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  s.setResult({
    projectId: project.id,
    timeline,
    url: URL.createObjectURL(out.videoBlob),
    blob: out.videoBlob,
    fileName: out.videoFileName,
    srtUrl: URL.createObjectURL(out.srtBlob),
    srtFileName: out.srtFileName,
    mimeType: out.mimeType,
    width: out.width,
    height: out.height,
    durationSec: out.durationSec,
  });
  s.setResultOpen(true);
}

export function startAutoEdit(): Promise<void> {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  if (!project || s.importing > 0) return Promise.resolve();
  if (project.media.length === 0) {
    s.notify('info', 'เพิ่มคลิปอย่างน้อย 1 คลิปก่อนนะครับ');
    return Promise.resolve();
  }
  if (project.media.some((m) => !m.mediaUrl)) {
    s.notify('error', 'มีคลิปที่ไฟล์หายไปจากเครื่องนี้ ลบออกแล้วเพิ่มใหม่ก่อนนะครับ');
    return Promise.resolve();
  }
  const withRender = s.autoRender;
  return runJob(withRender ? [...EDIT_STEPS, 'render'] : EDIT_STEPS, async (signal) => {
    await cut(signal, withRender ? 0.55 : 1);
    if (withRender) await render(signal, 55);
  });
}

let sending: AbortController | null = null;
let signingIn: AbortController | null = null;

/** Puts the finished clip on the user's Google Drive, showing progress in the result sheet. */
export async function sendToDrive(): Promise<void> {
  const s = useStudioStore.getState();
  const result = s.result;
  if (!result || s.delivery.status === 'sending' || s.delivery.status === 'done') return;
  const own = new AbortController();
  sending = own;
  const show = (delivery: DeliveryState) => {
    if (useStudioStore.getState().result === result && !own.signal.aborted) s.setDelivery(delivery);
  };
  show({ status: 'sending', progress: 0, link: null, error: null });
  const letSleep = await keepAwake();
  try {
    const file = await uploadToDrive(
      { blob: result.blob, name: result.fileName, mimeType: result.mimeType },
      (progress) => show({ status: 'sending', progress, link: null, error: null }),
      own.signal,
    );
    show({ status: 'done', progress: 1, link: file.link, error: null });
  } catch (err) {
    if (own.signal.aborted || isAbort(err)) return;
    console.warn('[88CUT] Upload to Drive failed:', err);
    const lost = err instanceof DriveError && err.reason === 'not-connected';
    if (lost) s.setDrive({ ...useStudioStore.getState().drive, connected: false });
    show({
      status: 'failed',
      progress: 0,
      link: null,
      error: err instanceof DriveError ? err.message : 'ส่งขึ้น Drive ไม่สำเร็จ ลองใหม่อีกครั้งครับ',
    });
  } finally {
    letSleep();
  }
}

export function stopSending(): void {
  sending?.abort();
  useStudioStore.getState().setDelivery({ status: 'idle', progress: 0, link: null, error: null });
}

/** Opens Google's sign-in, then sends the clip that is waiting, if any. */
export async function connectAndSend(): Promise<void> {
  const s = useStudioStore.getState();
  // A sign-in window that was closed never answers, so a new one replaces it.
  signingIn?.abort();
  signingIn = new AbortController();
  const outcome = await connectDrive(signingIn.signal);
  if (outcome === 'connected') {
    s.setDrive({ configured: true, connected: true });
    if (useStudioStore.getState().resultOpen) {
      if (useStudioStore.getState().delivery.status === 'failed') {
        s.setDelivery({ status: 'idle', progress: 0, link: null, error: null });
      }
      await sendToDrive();
    } else s.notify('success', 'เชื่อม Google Drive แล้ว');
  } else if (outcome === 'blocked') {
    s.notify('error', 'เบราว์เซอร์บล็อกหน้าต่างล็อกอินไว้ อนุญาตป๊อปอัปของเว็บนี้ แล้วกดอีกครั้งครับ');
  } else if (outcome === 'no-permission') {
    s.notify('error', 'ยังไม่ได้ติ๊กอนุญาต Google Drive กดเชื่อมใหม่แล้วติ๊กช่องนั้นด้วยครับ');
  } else if (outcome === 'failed') {
    s.notify('error', 'เชื่อม Google Drive ไม่สำเร็จ ลองใหม่อีกครั้งครับ');
  }
}

/** "ส่งงาน": shows the finished file and puts it on Drive, rendering first if needed. */
export async function deliver(): Promise<void> {
  await showResult();
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  const current = s.resultOpen && s.result && s.result.timeline === project?.timeline;
  if (current && s.drive.connected && (s.settings?.sendToDrive ?? true)) await sendToDrive();
}

/** Opens the finished file if it is still current, otherwise renders a new one. */
function showResult(): Promise<void> {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  if (!project?.timeline) return Promise.resolve();
  if (s.result && s.result.timeline === project.timeline) {
    s.setIsPlaying(false);
    s.setResultOpen(true);
    return Promise.resolve();
  }
  return runJob(['render'], (signal) => render(signal, 0));
}

export function retryJob(): Promise<void> {
  const s = useStudioStore.getState();
  const renderOnly = s.job.step === 'render';
  s.clearJob();
  return renderOnly ? deliver() : startAutoEdit();
}

function withStyle(timeline: TimelineJSON, style: StyleBlueprint): TimelineJSON {
  return {
    ...timeline,
    meta: { ...timeline.meta, styleId: style.id, captionStyle: style.captionStyle },
    outroCard: {
      durationFrames: timeline.outroCard?.durationFrames ?? OUTRO_FRAMES,
      imageSrc: timeline.outroCard?.imageSrc ?? '/brand/camt-logo.png',
      enabled: style.outroEnabled,
    },
  };
}

export function applyStyle(styleId: string): void {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  const style = s.styles.find((x) => x.id === styleId);
  if (!project || !style || project.styleId === styleId) return;
  s.mutateTimeline((tl) => withStyle(tl, style));
  s.patchProject(project.id, () => ({ styleId }));
}

export function applyAspectRatio(ratio: AspectRatio): void {
  const s = useStudioStore.getState();
  const project = getActiveProject(s);
  if (!project || project.aspectRatio === ratio) return;
  s.mutateTimeline((tl) => updateAspectRatioDimensions(tl, ratio));
  s.patchProject(project.id, () => ({ aspectRatio: ratio }));
}

export function patchActive(patch: (p: ProjectRecord) => Partial<ProjectRecord>): void {
  const s = useStudioStore.getState();
  if (s.activeProjectId) s.patchProject(s.activeProjectId, patch);
}
