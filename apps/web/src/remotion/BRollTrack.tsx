import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { gradeSettingsFor } from '@/lib/color-grade';
import { computeTransition } from '@/lib/timeline-math';
import { SPLIT_TOP_RATIO, brollExitOpacity, brollPush, splitOpen } from '@/lib/broll-layout';
import type { BRollOverlay, TimelineJSON } from '@/types/timeline';
import { StageVideo } from './StageVideo';
import { transitionCss } from './transition-css';

const BRollOverlayItem: React.FC<{ overlay: BRollOverlay; timeline: TimelineJSON; previewLutFilter?: string }> = ({
  overlay,
  timeline,
  previewLutFilter,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const startFrom = Math.max(0, Math.round(overlay.sourceStartSec * fps));
  const isSplit = overlay.layout === 'split-top';
  const tr = computeTransition(isSplit ? undefined : overlay.transitionIn, frame, fps, 'overlay');

  const video = (
    <StageVideo
      src={overlay.src}
      startFrom={startFrom}
      endAt={startFrom + overlay.durationInFrames + 2}
      volume={0}
      view={{ x: 0.5, y: 0.45, zoom: brollPush(overlay, frame) }}
      grade={gradeSettingsFor(timeline, overlay.grade, overlay.timelineStartFrame + frame)}
      heightRatio={isSplit ? SPLIT_TOP_RATIO : 1}
      filter={previewLutFilter}
    />
  );

  if (isSplit) {
    const open = splitOpen(overlay, frame, fps);
    return (
      <AbsoluteFill
        style={{
          height: `${SPLIT_TOP_RATIO * 100}%`,
          overflow: 'hidden',
          transform: `translateY(${((open - 1) * 100).toFixed(2)}%)`,
        }}
      >
        {video}
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ overflow: 'hidden', opacity: brollExitOpacity(overlay, frame) }}>
      <AbsoluteFill style={{ ...transitionCss(tr), overflow: 'hidden' }}>{video}</AbsoluteFill>
      {tr.flash > 0.01 ? (
        <AbsoluteFill style={{ backgroundColor: '#FFF3E8', opacity: tr.flash }} />
      ) : null}
    </AbsoluteFill>
  );
};

export const BRollTrack: React.FC<{
  timeline: TimelineJSON;
  hookOffsetFrames: number;
  previewLutFilter?: string;
}> = ({ timeline, hookOffsetFrames, previewLutFilter }) => (
  <AbsoluteFill style={{ pointerEvents: 'none' }}>
    {timeline.bRollOverlays.map((overlay) => (
      <Sequence
        key={overlay.id}
        from={overlay.timelineStartFrame + hookOffsetFrames}
        durationInFrames={Math.max(1, overlay.durationInFrames)}
        premountFor={30}
        name={`BRoll-${overlay.id}`}
      >
        <BRollOverlayItem overlay={overlay} timeline={timeline} previewLutFilter={previewLutFilter} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
