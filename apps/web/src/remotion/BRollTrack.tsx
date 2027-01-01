import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  Video,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { BRollOverlay } from '@/types/timeline';

const BRollOverlayItem: React.FC<{
  overlay: BRollOverlay;
  previewLutFilter?: string;
}> = ({ overlay, previewLutFilter }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const dur = Math.max(1, overlay.durationInFrames);
  const trType = overlay.transitionIn?.type ?? 'cross-dissolve';
  const trDur = Math.max(1, Math.min(overlay.transitionIn?.durationFrames ?? 8, Math.floor(dur / 3)));

  // Subtle slow Ken Burns push on B-roll for pro polish
  const subtleScale = interpolate(frame, [0, dur], [1.0, 1.05], {
    extrapolateRight: 'clamp',
  });

  let opacity = 1;
  let extraTransform = '';
  let blurPx = 0;
  let flashOpacity = 0;
  let clipPath: string | undefined;
  let extraFilter = '';

  if (trType === 'cross-dissolve') {
    const fadeIn = interpolate(frame, [0, trDur], [0, 1], { extrapolateRight: 'clamp' });
    const fadeOut = interpolate(frame, [dur - trDur, dur], [1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    opacity = Math.min(fadeIn, fadeOut);
  } else if (trType === 'whip-pan' && frame < trDur) {
    const spr = spring({
      frame,
      fps,
      config: { damping: 16, stiffness: 240, mass: 0.6 },
    });
    const tx = interpolate(spr, [0, 1], [100, 0]);
    blurPx = interpolate(frame, [0, trDur], [14, 0], { extrapolateRight: 'clamp' });
    extraTransform = `translateX(${tx.toFixed(2)}%)`;
  } else if (trType === 'zoom-blur' && frame < trDur) {
    const z = interpolate(frame, [0, trDur], [1.28, 1.0], { extrapolateRight: 'clamp' });
    blurPx = interpolate(frame, [0, trDur], [12, 0], { extrapolateRight: 'clamp' });
    opacity = interpolate(frame, [0, trDur * 0.5], [0, 1], { extrapolateRight: 'clamp' });
    extraTransform = `scale(${z.toFixed(4)})`;
  } else if (trType === 'flash' && frame < trDur) {
    flashOpacity = interpolate(frame, [0, trDur], [0.85, 0], { extrapolateRight: 'clamp' });
  } else if (trType === 'slide-up' && frame < trDur) {
    const spr = spring({
      frame,
      fps,
      config: { damping: 17, stiffness: 220, mass: 0.65 },
    });
    const ty = interpolate(spr, [0, 1], [100, 0]);
    extraTransform = `translateY(${ty.toFixed(2)}%)`;
  } else if (trType === 'glitch' && frame < trDur) {
    const progress = frame / trDur;
    const jitter = Math.sin(frame * 29.1) * (1 - progress) * 18;
    extraTransform = `translateX(${jitter.toFixed(1)}px) scale(${(1 + (1 - progress) * 0.08).toFixed(3)})`;
    extraFilter = `contrast(1.3) saturate(1.45) hue-rotate(${Math.round((1 - progress) * 75)}deg)`;
  } else if (trType === 'wipe-left' && frame < trDur) {
    const reveal = interpolate(frame, [0, trDur], [100, 0], { extrapolateRight: 'clamp' });
    clipPath = `inset(0 ${reveal.toFixed(1)}% 0 0)`;
  }

  const startFrom = Math.max(0, Math.round(overlay.sourceStartSec * fps));
  const endAt = Math.max(startFrom + 1, Math.round(overlay.sourceEndSec * fps));

  const filter =
    [blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : '', extraFilter, previewLutFilter]
      .filter(Boolean)
      .join(' ') || undefined;

  const isSplitTop = overlay.layout === 'split-top';

  return (
    <AbsoluteFill
      style={{
        height: isSplitTop ? '46%' : '100%',
        opacity,
        overflow: 'hidden',
        transform: extraTransform || undefined,
        clipPath,
        borderBottom: isSplitTop ? '3px solid rgba(255, 255, 255, 0.85)' : undefined,
        boxShadow: isSplitTop ? '0 10px 28px rgba(0, 0, 0, 0.45)' : undefined,
      }}
    >
      <Video
        src={overlay.src}
        startFrom={startFrom}
        endAt={endAt}
        volume={0}
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${subtleScale.toFixed(4)})`,
          filter,
        }}
      />
      {flashOpacity > 0.01 ? (
        <AbsoluteFill
          style={{
            backgroundColor: '#FFE4CC',
            opacity: flashOpacity,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const BRollTrack: React.FC<{
  overlays: BRollOverlay[];
  hookOffsetFrames: number;
  previewLutFilter?: string;
}> = ({ overlays, hookOffsetFrames, previewLutFilter }) => {
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {overlays.map((overlay) => (
        <Sequence
          key={overlay.id}
          from={overlay.timelineStartFrame + hookOffsetFrames}
          durationInFrames={Math.max(1, overlay.durationInFrames)}
          name={`BRoll-${overlay.id}`}
        >
          <BRollOverlayItem overlay={overlay} previewLutFilter={previewLutFilter} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
