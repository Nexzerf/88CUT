'use client';

import type { CanvasSink, Input, WrappedCanvas } from 'mediabunny';
import type { FrameImage } from './bg-removal';

/** Gives the exporter the exact picture at any time of a source clip. */
export interface FrameSource {
  /** Picture at `sec`. Ascending requests within one shot are decoded in a stream. */
  frameAt(sec: number, shotKey: string): Promise<FrameImage | null>;
  dispose(): void;
}

/**
 * Plays one shot forward and keeps the picture that is on screen at the asked time.
 * Frames are pulled one after another instead of by timestamp: a decoder may hold
 * frames back until it gets more input, so waiting for one exact frame can hang.
 */
class ShotStream {
  private readonly frames: AsyncGenerator<WrappedCanvas, void, unknown>;
  private current: WrappedCanvas | null = null;
  private next: WrappedCanvas | null = null;
  private ended = false;
  private readonly startSec: number;

  constructor(sink: CanvasSink, startSec: number) {
    this.startSec = startSec;
    this.frames = sink.canvases(startSec);
  }

  /** True when `sec` is ahead and close enough to reach by playing on. */
  canReach(sec: number): boolean {
    const at = this.current?.timestamp ?? this.startSec;
    return sec >= at - EPS && sec - at < 2;
  }

  async frameAt(sec: number): Promise<WrappedCanvas | null> {
    for (;;) {
      if (!this.next && !this.ended) {
        const res = await this.frames.next();
        if (res.done) this.ended = true;
        else this.next = res.value;
      }
      if (this.next && (!this.current || this.next.timestamp <= sec + EPS)) {
        this.current = this.next;
        this.next = null;
      } else return this.current;
    }
  }

  stop() {
    void this.frames.return().catch(() => undefined);
  }
}

const EPS = 0.002;
const ZOOM_ROOM = 1.4;
/** The picture on screen, the one after it, and one being drawn. */
const POOL = 4;

class DecodedSource implements FrameSource {
  /** Two at most: a cross-fade shows the end of one shot and the start of the next. */
  private readonly shots = new Map<string, ShotStream>();

  constructor(
    private readonly input: Input,
    private readonly createSink: () => CanvasSink,
    private readonly firstSec: number,
  ) {}

  async frameAt(sec: number, shotKey: string): Promise<FrameImage | null> {
    const t = Math.max(this.firstSec, sec);
    let shot = this.shots.get(shotKey);
    this.shots.delete(shotKey);
    if (shot && !shot.canReach(t)) {
      shot.stop();
      shot = undefined;
    }
    shot ??= new ShotStream(this.createSink(), t);
    this.shots.set(shotKey, shot);
    if (this.shots.size > 2) {
      const [oldKey, old] = this.shots.entries().next().value!;
      old.stop();
      this.shots.delete(oldKey);
    }
    const frame = await shot.frameAt(t);
    if (!frame) return null;
    const c = frame.canvas as HTMLCanvasElement;
    return { image: c, width: c.width, height: c.height };
  }

  dispose() {
    this.shots.forEach((s) => s.stop());
    this.shots.clear();
    this.input.dispose();
  }
}

/** Fallback for formats WebCodecs cannot read: step through a <video> element. */
class SeekingSource implements FrameSource {
  constructor(private readonly video: HTMLVideoElement) {}

  async frameAt(sec: number): Promise<FrameImage | null> {
    const v = this.video;
    const end = Number.isFinite(v.duration) ? v.duration : sec + 1;
    const t = Math.max(0, Math.min(end - 0.04, sec + 0.001));
    if (Math.abs(v.currentTime - t) > 0.004) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          v.removeEventListener('seeked', done);
          resolve();
        };
        const timer = setTimeout(done, 2500);
        v.addEventListener('seeked', done);
        v.currentTime = t;
      });
    }
    return v.videoWidth > 0 ? { image: v, width: v.videoWidth, height: v.videoHeight } : null;
  }

  dispose() {
    this.video.removeAttribute('src');
    this.video.load();
  }
}

async function openSeeking(url: string): Promise<FrameSource> {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 15000);
    v.onloadeddata = () => {
      clearTimeout(timer);
      resolve();
    };
    v.onerror = () => {
      clearTimeout(timer);
      reject(new Error('unsupported'));
    };
    v.src = url;
    v.load();
  });
  return new SeekingSource(v);
}

export async function openFrameSource(
  blob: Blob,
  url: string,
  outW: number,
  outH: number,
): Promise<FrameSource> {
  try {
    const mb = await import('mediabunny');
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error('codec not supported by WebCodecs');
      const w = await track.getDisplayWidth();
      const h = await track.getDisplayHeight();
      // 4K frames are shrunk while decoding, keeping enough detail for the camera to zoom in.
      const scale = Math.min(1, Math.max((outW * ZOOM_ROOM) / w, (outH * ZOOM_ROOM) / h));
      const options = {
        width: Math.round(w * scale),
        height: Math.round(h * scale),
        fit: 'fill' as const,
        poolSize: POOL,
      };
      return new DecodedSource(input, () => new mb.CanvasSink(track, options), await track.getFirstTimestamp());
    } catch (err) {
      input.dispose();
      throw err;
    }
  } catch (err) {
    console.warn('[88CUT] Falling back to <video> seeking:', err);
    return openSeeking(url);
  }
}
