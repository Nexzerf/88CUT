import type { ARollClip, Camera, StyleBlueprint } from '@/types/timeline';
import { cameraScale } from './timeline-math';

/**
 * Plays the camera operator. Timing and strength were measured on the reference clips:
 * a push-in from the first frame, then a push-in on an important word or a pull-out on
 * a new thought every 3-5 seconds, a snap at each new chapter, and a slow push to end.
 */

export interface Beat {
  frame: number;
  /** How much the words at this moment deserve a move. */
  weight: number;
  /** A new thought prefers a wider picture. */
  opens: boolean;
}

export interface CameraPlan {
  cameras: Map<string, Camera>;
  /** Strong moves, where a whoosh fits. */
  accents: Array<{ frame: number; kind: 'in' | 'chapter' }>;
}

interface Move {
  frame: number;
  frames: number;
  to: number;
}

const FPS = 30;

export function planCamera(input: {
  clips: ARollClip[];
  beats: Beat[];
  chapters: number[];
  /** Body frames where the speaker is hidden by footage. */
  hidden: Array<[number, number]>;
  /** Zoom that frames this speaker well, and how far in the picture stays sharp. */
  limits: (clip: ARollClip) => { base: number; max: number };
  style: StyleBlueprint;
  totalFrames: number;
}): CameraPlan {
  const { clips, beats, chapters, hidden, limits, style, totalFrames } = input;
  const accents: CameraPlan['accents'] = [];
  const close = 1 + (Math.max(1, style.cameraMotion.punchInZoomScale) - 1) * 1.8;
  const closer = 1 + (close - 1) * 1.55;
  const gap = { high: 2.6, medium: 3.6, low: 5.2 }[style.cameraMotion.punchInFrequency] * FPS;
  const covered = (f: number) => hidden.some(([a, b]) => f >= a - 4 && f < b);

  const moves: Move[] = [];
  const snaps = new Set<number>();
  let level = 1;
  let free = 0;
  const go = (frame: number, frames: number, to: number) => {
    moves.push({ frame: Math.round(frame), frames, to });
    level = to;
    free = frame + gap;
  };

  if (close > 1.01) {
    go(0, 14, close);
    const endPush = totalFrames - 70;
    const jumps = [...chapters].filter((f) => f > FPS && f < endPush).sort((a, b) => a - b);
    let j = 0;
    const order = [...beats].sort((a, b) => a.frame - b.frame);
    while (free < endPush) {
      const nextJump = jumps[j] ?? Infinity;
      const options = order.filter((b) => b.frame >= free && b.frame < free + gap * 0.9 && !covered(b.frame));
      const best = options.reduce<Beat | null>((a, b) => {
        const value = (x: Beat) => x.weight + (level > 1.01 === x.opens ? 0.5 : 0) - (x.frame - free) / (gap * 2);
        return !a || value(b) > value(a) ? b : a;
      }, null);
      const at = best?.frame ?? free + gap * 0.5;
      if (nextJump <= at + FPS) {
        // New chapter: snap in and settle back within a fifth of a second.
        if (!covered(nextJump)) {
          snaps.add(nextJump);
          go(nextJump, 6, 1);
          accents.push({ frame: nextJump, kind: 'chapter' });
        }
        j++;
        continue;
      }
      if (at >= endPush - FPS) break;
      if (covered(at)) {
        free = at + FPS;
        continue;
      }
      if (level > 1.01) go(at, 9, 1);
      else {
        const strong = (best?.weight ?? 0) >= 2.5;
        go(at, strong ? 9 : 13, strong ? closer : close);
        if (strong) accents.push({ frame: at, kind: 'in' });
      }
    }
    if (endPush > FPS * 2) go(endPush, 70, Math.max(level, 1) * 1.16);
  }

  const cameras = new Map<string, Camera>();
  const snapScale = 1 + (close - 1) * 1.6;
  const world: Camera = { from: 1, moves: moves.map((m) => ({ atFrame: m.frame, durationFrames: m.frames, toScale: m.to })) };
  const levelAt = (f: number) => cameraScale({ camera: world, durationInFrames: totalFrames }, f);
  let side = false;
  clips.forEach((clip, i) => {
    const start = clip.timelineStartFrame;
    const end = start + clip.durationInFrames;
    const { base, max } = limits(clip);
    const prev = clips[i - 1];
    // A hard cut inside one take jumps. Changing the size a little makes it look meant.
    if (prev && prev.src === clip.src && clip.sourceStartSec - prev.sourceEndSec > 0.7) side = !side;
    else if (prev && prev.src !== clip.src) side = false;
    const nudge = side && close > 1.01 ? 1.08 : 1;
    const scale = (v: number) => Number(Math.max(1, Math.min(max, base * v * nudge)).toFixed(3));
    const camera: Camera = { from: scale(levelAt(start)), moves: [] };
    for (const m of moves) {
      const from = m.frame - start;
      if (m.frame + m.frames <= start || m.frame >= end) continue;
      if (snaps.has(m.frame)) {
        if (from === 0) camera.from = scale(snapScale);
        else if (from > 0) camera.moves.push({ atFrame: from - 1, durationFrames: 1, toScale: scale(snapScale) });
      }
      const atFrame = Math.max(0, from);
      camera.moves.push({ atFrame, durationFrames: m.frames - (atFrame - from), toScale: scale(m.to) });
    }
    cameras.set(clip.id, camera);
  });
  return { cameras, accents };
}
