import type { BRollOverlay } from '@/types/timeline';
import { springValue } from './timeline-math';

/** Height of a split-screen B-roll, measured from the reference clips. */
export const SPLIT_TOP_RATIO = 0.465;
/** Where to crop the speaker in the lower part so the face stays in view. */
export const SPLIT_SPEAKER_Y = 18;

/** How far a split-screen panel has opened: 0 = hidden, 1 = fully open. */
export function splitOpen(overlay: BRollOverlay, localFrame: number, fps: number): number {
  if (overlay.layout !== 'split-top') return 0;
  if (localFrame < 0 || localFrame >= overlay.durationInFrames) return 0;
  if (!overlay.transitionIn || overlay.transitionIn.type === 'cut') return 1;
  return Math.max(0, Math.min(1, springValue(localFrame + 1, fps, { stiffness: 260, damping: 28, mass: 0.7 })));
}

/** Openness of whichever split panel is on screen at a body frame. */
export function splitOpenAt(overlays: BRollOverlay[], bodyFrame: number, fps: number): number {
  for (const o of overlays) {
    const s = splitOpen(o, bodyFrame - o.timelineStartFrame, fps);
    if (s > 0) return s;
  }
  return 0;
}

export function brollPush(overlay: BRollOverlay, localFrame: number): number {
  return 1 + 0.05 * Math.min(1, localFrame / Math.max(1, overlay.durationInFrames));
}

/** Only a dissolve fades out again; every other style ends on a hard cut. */
export function brollExitOpacity(overlay: BRollOverlay, localFrame: number): number {
  if (overlay.layout === 'split-top' || overlay.transitionIn?.type !== 'cross-dissolve') return 1;
  const dur = Math.max(1, overlay.transitionIn.durationFrames);
  return Math.max(0, Math.min(1, (overlay.durationInFrames - localFrame) / dur));
}
