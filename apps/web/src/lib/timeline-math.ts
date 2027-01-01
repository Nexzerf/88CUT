import type {
  ARollClip,
  BgmTrack,
  HookIntro,
  OutroCard,
  TimelineJSON,
  TransitionIn,
  TransitionType,
} from '@/types/timeline';

/**
 * Single source of truth for every duration, volume and transition curve.
 * The Remotion preview and the in-browser exporter both read from here, so
 * what the user sees while scrubbing is what ends up in the delivered file.
 */

export const OUTRO_FRAMES = 54;
const BGM_RAMP_FRAMES = 10;
const BGM_TAIL_FRAMES = 24;

export function getHookFrames(hook: HookIntro | null | undefined, fps: number): number {
  if (!hook || !hook.enabled) return 0;
  return Math.max(15, Math.round((hook.sourceEndSec - hook.sourceStartSec) * fps));
}

export function getOutroFrames(outro: OutroCard | null | undefined): number {
  return outro && outro.enabled ? Math.max(15, outro.durationFrames) : 0;
}

export interface TimelineSpan {
  fps: number;
  hookFrames: number;
  bodyFrames: number;
  outroFrames: number;
  totalFrames: number;
  outroStart: number;
}

export function getTimelineSpan(timeline: TimelineJSON): TimelineSpan {
  const fps = timeline.meta.fps || 30;
  const hookFrames = getHookFrames(timeline.hookIntro, fps);
  const outroFrames = getOutroFrames(timeline.outroCard);
  const bodyFrames = timeline.meta.durationInFrames;
  return {
    fps,
    hookFrames,
    bodyFrames,
    outroFrames,
    totalFrames: Math.max(30, bodyFrames + hookFrames + outroFrames),
    outroStart: bodyFrames + hookFrames,
  };
}

/** Music level at a global frame: ducked under speech, faded out at the tail. */
export function computeBgmVolume(
  bgm: BgmTrack,
  globalFrame: number,
  hookFrames: number,
  totalFrames: number,
): number {
  const base = bgm.volume;
  const ducked = bgm.duckedVolume ?? base * 0.38;
  const frame = globalFrame - hookFrames;

  let duck = 0;
  for (const w of bgm.duckingWindows ?? []) {
    if (frame >= w.startFrame && frame <= w.endFrame) {
      duck = 1;
      break;
    }
    if (frame < w.startFrame && frame >= w.startFrame - BGM_RAMP_FRAMES) {
      duck = Math.max(duck, 1 - (w.startFrame - frame) / BGM_RAMP_FRAMES);
    } else if (frame > w.endFrame && frame <= w.endFrame + BGM_RAMP_FRAMES) {
      duck = Math.max(duck, 1 - (frame - w.endFrame) / BGM_RAMP_FRAMES);
    }
  }

  const tail = Math.max(0, Math.min(1, (totalFrames - globalFrame) / BGM_TAIL_FRAMES));
  return Math.max(0, (base + (ducked - base) * duck) * tail);
}

/** Closed-form damped spring from 0 to 1 (same feel as UIKit's spring animations). */
export function springValue(
  frame: number,
  fps: number,
  { stiffness = 240, damping = 20, mass = 0.7 } = {},
): number {
  if (frame <= 0) return 0;
  const t = frame / fps;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return (
      1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t))
    );
  }
  return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
}

export interface TransitionFrame {
  /** Offsets as a fraction of the layer's own width / height. */
  tx: number;
  ty: number;
  scale: number;
  opacity: number;
  /** Blur radius in composition pixels (1080-wide space). */
  blur: number;
  /** 0..1 portion of the width that is revealed from the left. */
  reveal: number;
  flash: number;
  glitch: number;
}

const IDENTITY: TransitionFrame = {
  tx: 0,
  ty: 0,
  scale: 1,
  opacity: 1,
  blur: 0,
  reveal: 1,
  flash: 0,
  glitch: 0,
};

/**
 * `layer: 'base'` is the speaker track, which must never expose the black canvas
 * behind it, so sliding moves are paired with enough scale to stay covered.
 * `layer: 'overlay'` is B-roll, which really does travel in from off-screen.
 */
export function computeTransition(
  transitionIn: TransitionIn | undefined,
  localFrame: number,
  fps: number,
  layer: 'base' | 'overlay',
): TransitionFrame {
  const type: TransitionType = transitionIn?.type ?? 'cut';
  const dur = transitionIn?.durationFrames ?? 0;
  if (type === 'cut' || dur <= 0 || localFrame >= dur || localFrame < 0) return IDENTITY;

  const p = localFrame / dur;
  const left = 1 - springOut(localFrame, fps);

  switch (type) {
    case 'cross-dissolve':
      return { ...IDENTITY, opacity: p };
    case 'whip-pan':
      return layer === 'base'
        ? { ...IDENTITY, tx: left * 0.12, scale: 1 + left * 0.24, blur: left * 14 }
        : { ...IDENTITY, tx: left, blur: left * 14 };
    case 'slide-up':
      return layer === 'base'
        ? { ...IDENTITY, ty: left * 0.1, scale: 1 + left * 0.22 }
        : { ...IDENTITY, ty: left };
    case 'zoom-blur':
      return {
        ...IDENTITY,
        scale: 1 + (1 - p) * 0.26,
        blur: (1 - p) * 12,
        opacity: layer === 'overlay' ? Math.min(1, p * 2.5) : 1,
      };
    case 'flash':
      return { ...IDENTITY, flash: (1 - p) * (1 - p) * 0.88 };
    case 'glitch':
      return {
        ...IDENTITY,
        tx: Math.sin(localFrame * 27.3) * (1 - p) * 0.016,
        scale: 1 + (1 - p) * 0.06,
        glitch: 1 - p,
      };
    case 'wipe-left':
      return { ...IDENTITY, reveal: p };
    default:
      return IDENTITY;
  }
}

function springOut(frame: number, fps: number): number {
  return Math.min(1, springValue(frame, fps, { stiffness: 230, damping: 22, mass: 0.6 }));
}

/** Scale of an A-roll clip at a local frame (slow push or instant punch-in). */
export function computeZoom(
  zoom: { fromScale: number; toScale: number } | undefined,
  localFrame: number,
  durationInFrames: number,
): number {
  if (!zoom) return 1;
  const { fromScale, toScale } = zoom;
  const t = Math.max(0, Math.min(1, localFrame / Math.max(1, durationInFrames)));
  const eased = 1 - (1 - t) * (1 - t);
  return fromScale + (toScale - fromScale) * eased;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Zoom of the virtual camera on a shot: it moves, settles and holds until the next move. */
export function cameraScale(clip: Pick<ARollClip, 'camera' | 'zoomKeyframe' | 'durationInFrames'>, localFrame: number): number {
  const { camera } = clip;
  if (!camera) return computeZoom(clip.zoomKeyframe, localFrame, clip.durationInFrames);
  let scale = camera.from;
  for (const m of camera.moves) {
    if (localFrame <= m.atFrame) break;
    const t = Math.min(1, (localFrame - m.atFrame) / m.durationFrames);
    scale += (m.toScale - scale) * easeInOut(t);
  }
  return scale;
}
