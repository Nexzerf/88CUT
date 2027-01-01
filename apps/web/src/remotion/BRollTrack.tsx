import React from 'react';
import { AbsoluteFill, Sequence, Video, useCurrentFrame, useVideoConfig } from 'remotion';
import { computeTransition } from '@/lib/timeline-math';
import { SPLIT_TOP_RATIO, brollExitOpacity, brollPush, splitOpen } from '@/lib/broll-layout';
import type { BRollOverlay } from '@/types/timeline';
import { transitionCss } from './transition-css';

const BRollOverlayItem: React.FC<{ overlay: BRollOverlay; previewLutFilter?: string }> = ({
  overlay,
  previewLutFilter,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const startFrom = Math.max(0, Math.round(overlay.sourceStartSec * fps));
  const isSplit = overlay.layout === 'split-top';
  const tr = computeTransition(isSplit ? undefined : overlay.transitionIn, frame, fps, 'overlay');

  const video = (
    <Video
      src={overlay.src}
      startFrom={startFrom}
      endAt={startFrom + overlay.durationInFrames + 2}
      volume={0}
      muted
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        transform: `scale(${brollPush(overlay, frame).toFixed(4)})`,
        transformOrigin: '50% 45%',
        filter: previewLutFilter,
      }}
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
  overlays: BRollOverlay[];
  hookOffsetFrames: number;
  previewLutFilter?: string;
}> = ({ overlays, hookOffsetFrames, previewLutFilter }) => (
  <AbsoluteFill style={{ pointerEvents: 'none' }}>
    {overlays.map((overlay) => (
      <Sequence
        key={overlay.id}
        from={overlay.timelineStartFrame + hookOffsetFrames}
        durationInFrames={Math.max(1, overlay.durationInFrames)}
        premountFor={30}
        name={`BRoll-${overlay.id}`}
      >
        <BRollOverlayItem overlay={overlay} previewLutFilter={previewLutFilter} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
