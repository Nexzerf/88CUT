'use client';

import type { AudioCodec, VideoCodec } from 'mediabunny';
import type { BRollOverlay, TimelineJSON } from '@/types/timeline';
import { drawCover, drawSegmentedFrame, ensureImageSegmenter, type FrameImage, type View } from './bg-removal';
import {
  SPLIT_TOP_RATIO,
  brollExitOpacity,
  brollPush,
  splitOpen,
  splitOpenAt,
} from './broll-layout';
import { drawBlurred } from './canvas-blur';
import { speakerView } from './camera';
import { gradeFrame, gradeSettingsFor } from './color-grade';
import { openFrameSource, type FrameSource } from './frame-source';
import { drawOverlays, ensureOverlayFonts, type OverlayAssets } from './overlay-renderer';
import { renderSoundtrack } from './audio-mix';
import { generateSrtFromTimeline } from './srt';
import { computeTransition, computeZoom, getTimelineSpan, type TransitionFrame } from './timeline-math';

export interface ExportProgress {
  label: string;
  progress: number;
  detail?: string;
}

export interface WebExportResult {
  videoBlob: Blob;
  srtBlob: Blob;
  videoFileName: string;
  srtFileName: string;
  mimeType: string;
  width: number;
  height: number;
  durationSec: number;
}

interface OutputPlan {
  width: number;
  height: number;
  video: VideoCodec;
  audio: AudioCodec;
  bitrate: number;
  container: 'mp4' | 'webm';
}

/** Picks the best file this device can write: full-HD H.264 first, smaller sizes after. */
async function planOutput(isVertical: boolean): Promise<OutputPlan> {
  if (typeof VideoEncoder === 'undefined') {
    throw new Error('เบราว์เซอร์นี้ยังเรนเดอร์วิดีโอไม่ได้ ลองอัปเดต iOS หรือเปิดใน Chrome / Safari เวอร์ชันล่าสุดครับ');
  }
  const mb = await import('mediabunny');
  const sizes = [
    { long: 1920, short: 1080, bitrate: 12_000_000 },
    { long: 1280, short: 720, bitrate: 6_000_000 },
  ];
  const dims = (s: (typeof sizes)[number]) => ({
    width: isVertical ? s.short : s.long,
    height: isVertical ? s.long : s.short,
  });

  for (const s of sizes) {
    if (await mb.canEncodeVideo('avc', { ...dims(s), bitrate: s.bitrate })) {
      if (!(await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192_000 }))) {
        const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
        registerAacEncoder();
      }
      return { ...dims(s), video: 'avc', audio: 'aac', bitrate: s.bitrate, container: 'mp4' };
    }
  }
  for (const s of sizes) {
    for (const codec of ['vp9', 'vp8'] as const) {
      if (await mb.canEncodeVideo(codec, { ...dims(s), bitrate: s.bitrate })) {
        return { ...dims(s), video: codec, audio: 'opus', bitrate: s.bitrate, container: 'webm' };
      }
    }
  }
  throw new Error('เครื่องนี้ไม่มีตัวเข้ารหัสวิดีโอที่ใช้ได้ ลองเปิดใน Chrome หรือ Safari เวอร์ชันล่าสุดครับ');
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('หน่วยความจำไม่พอสำหรับเรนเดอร์ ลองปิดแอปอื่นแล้วทำใหม่ครับ');
  return [canvas, ctx];
}

/** Lets the page repaint. Unlike setTimeout it is not slowed down in background tabs. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

function safeFileName(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9\u0E00-\u0E7F_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || '88CUT'
  );
}

const BROLL_KEY = 'broll:';

/** Draws the finished picture for any frame, using the same maths as the preview. */
class Compositor {
  private readonly layer: HTMLCanvasElement;
  private readonly lctx: CanvasRenderingContext2D;
  private readonly held: HTMLCanvasElement;
  private readonly hctx: CanvasRenderingContext2D;
  private shownClip = '';

  constructor(
    private readonly timeline: TimelineJSON,
    private readonly ctx: CanvasRenderingContext2D,
    private readonly W: number,
    private readonly H: number,
    private readonly sources: Map<string, FrameSource>,
    private readonly assets: OverlayAssets,
    private readonly customBg: HTMLImageElement | null,
  ) {
    [this.layer, this.lctx] = makeCanvas(W, H);
    [this.held, this.hctx] = makeCanvas(W, H);
  }

  async draw(globalFrame: number): Promise<void> {
    const { ctx, W, H, timeline } = this;
    const { fps, hookFrames, outroStart, outroFrames } = getTimelineSpan(timeline);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);

    if (outroFrames === 0 || globalFrame < outroStart) {
      const frame = globalFrame - hookFrames;
      if (frame < 0) await this.drawHook(globalFrame, hookFrames, fps);
      else {
        await this.drawSpeaker(frame, fps);
        for (const b of timeline.bRollOverlays) {
          const local = frame - b.timelineStartFrame;
          if (local >= 0 && local < b.durationInFrames) await this.drawBroll(b, local, fps);
        }
      }
    }
    drawOverlays(ctx, timeline, globalFrame, W, H, this.assets);
  }

  private async drawHook(frame: number, hookFrames: number, fps: number) {
    const hook = this.timeline.hookIntro!;
    const src = hook.sourceClipSrc || this.timeline.aRollClips[0]?.src;
    const img = await this.sources.get(src ?? '')?.frameAt(hook.sourceStartSec + frame / fps, 'hook');
    if (!img) return;
    const zoom = computeZoom({ fromScale: 1.04, toScale: 1.12 }, frame, hookFrames);
    this.paintSpeaker(this.ctx, img, { x: 0.5, y: 0.4, zoom }, 0);
  }

  private async drawSpeaker(frame: number, fps: number) {
    const clips = this.timeline.aRollClips;
    const clip = clips.find(
      (c) => frame >= c.timelineStartFrame && frame < c.timelineStartFrame + c.durationInFrames,
    );
    if (!clip) return;
    const local = frame - clip.timelineStartFrame;
    const raw = await this.sources.get(clip.src)?.frameAt(clip.sourceStartSec + local / fps, clip.id);
    if (!raw) return;

    const tr = computeTransition(clip.transitionIn, local, fps, 'base');
    const needsPrevious = tr.opacity < 1 || tr.reveal < 1;
    if (clip.id !== this.shownClip) {
      // Before the new clip replaces it, keep the last picture for dissolves and wipes.
      if (this.shownClip) this.hctx.drawImage(this.layer, 0, 0);
      this.shownClip = clip.id;
    }
    if (needsPrevious) this.ctx.drawImage(this.held, 0, 0);

    const open = splitOpenAt(this.timeline.bRollOverlays, frame, fps);
    const img = gradeFrame(raw, gradeSettingsFor(this.timeline, clip.grade, frame));
    this.lctx.fillStyle = '#000000';
    this.lctx.fillRect(0, 0, this.W, this.H);
    this.paintSpeaker(this.lctx, img, speakerView(clip, local), open);
    this.paintLayer(tr, 0, 0, this.W, this.H);
  }

  private paintSpeaker(ctx: CanvasRenderingContext2D, img: FrameImage, view: View, open: number) {
    const { W, H, timeline } = this;
    const top = Math.round(open * SPLIT_TOP_RATIO * H);
    const bg = timeline.meta.bgRemoval;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, W, H - top);
    ctx.clip();
    if (bg?.enabled) {
      ctx.translate(0, top);
      drawSegmentedFrame({
        ctx,
        frame: img,
        width: W,
        height: H - top,
        config: bg,
        customBgImg: this.customBg,
        view,
      });
    } else {
      drawCover(ctx, img, { x: 0, y: top, w: W, h: H - top }, view);
    }
    ctx.restore();
  }

  private async drawBroll(b: BRollOverlay, local: number, fps: number) {
    const raw = await this.sources.get(BROLL_KEY + b.src)?.frameAt(b.sourceStartSec + local / fps, b.id);
    if (!raw) return;
    const img = gradeFrame(raw, gradeSettingsFor(this.timeline, b.grade, b.timelineStartFrame + local));
    const { ctx, W, H } = this;
    const view: View = { x: 0.5, y: 0.45, zoom: brollPush(b, local) };
    if (b.layout === 'split-top') {
      const open = splitOpen(b, local, fps);
      const h = Math.round(SPLIT_TOP_RATIO * H);
      const y = Math.round((open - 1) * h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, y + h);
      ctx.clip();
      drawCover(ctx, img, { x: 0, y, w: W, h }, view);
      ctx.restore();
      return;
    }
    // The speaker layer must survive underneath, so B-roll is painted from its own canvas.
    const tr = computeTransition(b.transitionIn, local, fps, 'overlay');
    const fade = brollExitOpacity(b, local);
    if (tr.blur < 0.4 && tr.tx === 0 && tr.ty === 0 && tr.scale === 1 && tr.reveal === 1) {
      ctx.save();
      ctx.globalAlpha = tr.opacity * fade;
      drawCover(ctx, img, { x: 0, y: 0, w: W, h: H }, view);
      ctx.restore();
      if (tr.flash > 0.01) this.paintFlash(tr.flash);
      return;
    }
    this.lctx.fillStyle = '#000000';
    this.lctx.fillRect(0, 0, W, H);
    drawCover(this.lctx, img, { x: 0, y: 0, w: W, h: H }, view);
    this.paintLayer({ ...tr, opacity: tr.opacity * fade }, 0, 0, W, H);
  }

  private paintLayer(tr: TransitionFrame, x: number, y: number, w: number, h: number) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = tr.opacity;
    if (tr.reveal < 1) {
      ctx.beginPath();
      ctx.rect(x, y, w * tr.reveal, h);
      ctx.clip();
    }
    const sw = w * tr.scale;
    const sh = h * tr.scale;
    const dx = x + (w - sw) / 2 + tr.tx * w;
    const dy = y + (h - sh) / 2 + tr.ty * h;
    drawBlurred(ctx, this.layer, tr.blur * (Math.min(this.W, this.H) / 1080), dx, dy, sw, sh);
    if (tr.glitch > 0.05) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = tr.glitch * 0.35;
      ctx.drawImage(this.layer, dx + w * 0.012 * tr.glitch, dy, sw, sh);
    }
    ctx.restore();
    if (tr.flash > 0.01) this.paintFlash(tr.flash);
  }

  private paintFlash(alpha: number) {
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = '#FFF3E8';
    this.ctx.fillRect(0, 0, this.W, this.H);
    this.ctx.restore();
  }
}

/** Renders the whole timeline to a finished video file, entirely on this device. */
export async function exportTimelineInBrowser(params: {
  timeline: TimelineJSON;
  projectName: string;
  getBlob: (src: string) => Promise<Blob | null>;
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}): Promise<WebExportResult> {
  const { timeline, signal } = params;
  const emit = (label: string, progress: number, detail?: string) =>
    params.onProgress?.({ label, progress: Math.round(progress), detail });
  const checkAbort = () => {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  };

  emit('เตรียมไฟล์', 1);
  const mb = await import('mediabunny');
  const plan = await planOutput(timeline.meta.height > timeline.meta.width);
  const { width, height } = plan;
  const { fps, totalFrames } = getTimelineSpan(timeline);

  const sources = new Map<string, FrameSource>();
  let output: InstanceType<typeof mb.Output> | null = null;
  try {
    await ensureOverlayFonts(timeline);
    const assets: OverlayAssets = {};
    if (timeline.outroCard?.enabled) {
      assets.outroLogo = (await loadImage(timeline.outroCard.imageSrc || '/brand/camt-logo.png')) ?? undefined;
    }
    const bg = timeline.meta.bgRemoval;
    const customBg = bg?.enabled && bg.customBgUrl ? await loadImage(bg.customBgUrl) : null;
    if (bg?.enabled) {
      emit('โหลด AI ตัดพื้นหลัง', 2);
      await ensureImageSegmenter();
    }

    // Speaker and B-roll get separate decoders, so one file can be used as both at once.
    const needed = new Set([
      ...timeline.aRollClips.map((c) => c.src),
      ...timeline.bRollOverlays.map((b) => BROLL_KEY + b.src),
      ...(timeline.hookIntro?.enabled && timeline.hookIntro.sourceClipSrc ? [timeline.hookIntro.sourceClipSrc] : []),
    ]);
    for (const key of needed) {
      checkAbort();
      const src = key.startsWith(BROLL_KEY) ? key.slice(BROLL_KEY.length) : key;
      const blob = await params.getBlob(src);
      if (!blob) throw new Error('หาไฟล์คลิปต้นฉบับไม่เจอ ลองเพิ่มคลิปเดิมอีกครั้งแล้วตัดใหม่ครับ');
      try {
        sources.set(key, await openFrameSource(blob, src, width, height));
      } catch {
        throw new Error('เบราว์เซอร์นี้เปิดคลิปบางไฟล์ไม่ได้ (มักเป็น HEVC บน Chrome) ลองใช้ Safari หรือถ่ายเป็น H.264 ครับ');
      }
    }

    emit('มิกซ์เสียง', 4);
    const sound = await renderSoundtrack(timeline, params.getBlob);
    checkAbort();

    const [canvas, ctx] = makeCanvas(width, height);
    ctx.imageSmoothingQuality = 'high';
    const compositor = new Compositor(timeline, ctx, width, height, sources, assets, customBg);

    const target = new mb.BufferTarget();
    output = new mb.Output({
      format: plan.container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
      target,
    });
    const video = new mb.CanvasSource(canvas, { codec: plan.video, bitrate: plan.bitrate, keyFrameInterval: 2 });
    const audio = new mb.AudioBufferSource({ codec: plan.audio, bitrate: 192_000 });
    output.addVideoTrack(video, { frameRate: fps });
    output.addAudioTrack(audio);
    await output.start();

    let lastBreath = performance.now();
    const startedAt = lastBreath;
    for (let f = 0; f < totalFrames; f++) {
      checkAbort();
      if (f % fps === 0) await audio.add(sliceSeconds(sound, f / fps, (f + fps) / fps));
      await compositor.draw(f);
      await video.add(f / fps, 1 / fps);

      const now = performance.now();
      if (now - lastBreath > 60) {
        const left = f > fps ? ((now - startedAt) / f) * (totalFrames - f) : 0;
        emit('เรนเดอร์วิดีโอ', 8 + (f / totalFrames) * 88, left > 1500 ? `เหลือประมาณ ${formatLeft(left)}` : undefined);
        await breathe();
        lastBreath = performance.now();
      }
    }
    emit('บันทึกไฟล์', 97);
    await output.finalize();
    if (!target.buffer) throw new Error('บันทึกไฟล์ไม่สำเร็จ ลองใหม่อีกครั้งครับ');

    const mimeType = plan.container === 'mp4' ? 'video/mp4' : 'video/webm';
    const base = `${safeFileName(params.projectName)}_${new Date().toLocaleDateString('sv-SE')}`;
    emit('เสร็จแล้ว', 100);
    return {
      videoBlob: new Blob([target.buffer], { type: mimeType }),
      srtBlob: new Blob([generateSrtFromTimeline(timeline)], { type: 'text/plain;charset=utf-8' }),
      videoFileName: `${base}.${plan.container}`,
      srtFileName: `${base}.srt`,
      mimeType,
      width,
      height,
      durationSec: totalFrames / fps,
    };
  } catch (err) {
    if (output && (output.state === 'started' || output.state === 'pending')) await output.cancel().catch(() => undefined);
    throw err;
  } finally {
    sources.forEach((s) => s.dispose());
  }
}

function formatLeft(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${Math.max(5, Math.ceil(s / 5) * 5)} วินาที` : `${Math.ceil(s / 60)} นาที`;
}

function sliceSeconds(buffer: AudioBuffer, from: number, to: number): AudioBuffer {
  const a = Math.round(from * buffer.sampleRate);
  const b = Math.min(buffer.length, Math.round(to * buffer.sampleRate));
  const out = new AudioBuffer({
    length: Math.max(1, b - a),
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
  });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(a, b), c);
  }
  return out;
}
