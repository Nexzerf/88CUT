import type { ARollClip } from '@/types/timeline';
import type { View } from './bg-removal';
import { interpolateFaceCenterX } from './face-track';
import { cameraScale } from './timeline-math';

/** What the camera shows of a speaker shot at a local frame. */
export function speakerView(clip: ARollClip, localFrame: number): View {
  return {
    x: (clip.focus?.xPercent ?? interpolateFaceCenterX(clip.faceTrackKeyframes, localFrame)) / 100,
    y: (clip.focus?.yPercent ?? 40) / 100,
    zoom: cameraScale(clip, localFrame),
  };
}
