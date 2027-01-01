import React from 'react';
import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { PopText } from '@/types/timeline';

const PopTextItem: React.FC<{
  item: PopText;
  fontFamily: string;
}> = ({ item, fontFamily }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = Math.max(1, item.endFrame - item.startFrame);

  const spr = spring({
    frame,
    fps,
    config:
      item.animation === 'stamp'
        ? { damping: 14, stiffness: 320, mass: 0.7 }
        : { damping: 15, stiffness: 240, mass: 0.55 },
  });

  const fadeOut = interpolate(frame, [Math.max(0, dur - 6), dur], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Signature CAMT Orange rounded chapter banner pill (ref2: "#1 อย่ายัดทุกอย่างลง Portfolio")
  if (item.animation === 'camt-pill') {
    const ty = interpolate(spr, [0, 1], [-28, 0]);
    return (
      <div
        style={{
          position: 'absolute',
          left: `${item.xPercent}%`,
          top: `${Math.min(item.yPercent, 22)}%`,
          transform: `translate(-50%, calc(-50% + ${ty.toFixed(1)}px))`,
          opacity: Math.min(spr, fadeOut),
          padding: '12px 28px',
          borderRadius: 12,
          backgroundColor: '#EA580C',
          color: '#FFFFFF',
          fontFamily: `"${fontFamily}", "CMU", "LINE Seed Sans TH", sans-serif`,
          fontSize: 40,
          fontWeight: 700,
          letterSpacing: '-0.01em',
          whiteSpace: 'nowrap',
          boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        }}
      >
        {item.text}
      </div>
    );
  }

  let transform = 'translate(-50%, -50%)';
  if (item.animation === 'spring-pop') {
    const sc = interpolate(spr, [0, 1], [0.55, 1]);
    transform = `translate(-50%, -50%) scale(${sc.toFixed(3)})`;
  } else if (item.animation === 'slide-up') {
    const ty = interpolate(spr, [0, 1], [36, 0]);
    transform = `translate(-50%, calc(-50% + ${ty.toFixed(1)}px))`;
  } else if (item.animation === 'stamp') {
    const sc = interpolate(spr, [0, 1], [1.65, 1]);
    transform = `translate(-50%, -50%) scale(${sc.toFixed(3)}) rotate(-2deg)`;
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: `${item.xPercent}%`,
        top: `${item.yPercent}%`,
        transform,
        opacity: Math.min(spr, fadeOut),
        padding: '10px 22px',
        borderRadius: 12,
        backgroundColor: 'rgba(13, 13, 15, 0.86)',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        color: '#F5F5F7',
        fontFamily: `"${fontFamily}", "CMU", "LINE Seed Sans TH", sans-serif`,
        fontSize: 44,
        fontWeight: 700,
        letterSpacing: '-0.01em',
        whiteSpace: 'nowrap',
        boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
      }}
    >
      {item.text}
    </div>
  );
};

export const PopTextLayer: React.FC<{
  popTexts: PopText[];
  hookOffsetFrames: number;
  fontFamily?: string;
}> = ({ popTexts, hookOffsetFrames, fontFamily = 'CMU' }) => {
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {popTexts.map((item) => {
        const duration = Math.max(1, item.endFrame - item.startFrame);
        return (
          <Sequence
            key={item.id}
            from={item.startFrame + hookOffsetFrames}
            durationInFrames={duration}
            name={`PopText-${item.id}`}
          >
            <PopTextItem item={item} fontFamily={fontFamily} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
