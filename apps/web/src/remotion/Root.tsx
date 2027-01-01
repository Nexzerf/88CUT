import React from 'react';
import { Composition } from 'remotion';
import { createEmptyTimeline, type TimelineJSON } from '@/types/timeline';
import { MainComposition, type MainCompositionProps } from './MainComposition';

const defaultTimeline: TimelineJSON = createEmptyTimeline('9:16');

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MainComposition"
      component={MainComposition as unknown as React.ComponentType<Record<string, unknown>>}
      durationInFrames={defaultTimeline.meta.durationInFrames}
      fps={defaultTimeline.meta.fps}
      width={defaultTimeline.meta.width}
      height={defaultTimeline.meta.height}
      defaultProps={
        {
          timeline: defaultTimeline,
          showSafeZone: false,
          previewLut: false,
        } satisfies MainCompositionProps
      }
      calculateMetadata={({ props }) => {
        const typed = props as unknown as MainCompositionProps;
        const tl = typed.timeline ?? defaultTimeline;
        const fps = tl.meta.fps || 30;
        const hookFrames =
          tl.hookIntro && tl.hookIntro.enabled
            ? Math.max(15, Math.round((tl.hookIntro.sourceEndSec - tl.hookIntro.sourceStartSec) * fps))
            : 0;
        const outroFrames =
          tl.outroCard && tl.outroCard.enabled ? Math.max(15, tl.outroCard.durationFrames) : 0;
        return {
          fps,
          width: tl.meta.width || 1080,
          height: tl.meta.height || 1920,
          durationInFrames: Math.max(30, (tl.meta.durationInFrames || 30) + hookFrames + outroFrames),
        };
      }}
    />
  );
};
