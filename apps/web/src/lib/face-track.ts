import type { FaceTrackKeyframe } from '@/types/timeline';

export function interpolateFaceCenterX(
  keyframes: FaceTrackKeyframe[] | undefined,
  localFrame: number,
): number {
  if (!keyframes || keyframes.length === 0) return 50;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (localFrame <= sorted[0].frame) return sorted[0].centerXPercent;
  const last = sorted[sorted.length - 1];
  if (localFrame >= last.frame) return last.centerXPercent;
  const i = sorted.findIndex((k) => k.frame > localFrame);
  const a = sorted[i - 1];
  const b = sorted[i];
  const t = (localFrame - a.frame) / Math.max(1, b.frame - a.frame);
  return a.centerXPercent + (b.centerXPercent - a.centerXPercent) * t;
}
