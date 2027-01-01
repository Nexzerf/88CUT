import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { StickerEvent } from '@/types/timeline';

const StickerItem: React.FC<{
  sticker: StickerEvent;
  fontFamily: string;
}> = ({ sticker, fontFamily }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = Math.max(1, sticker.endFrame - sticker.startFrame);

  const exitOpacity = interpolate(frame, [dur - 6, dur], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const popSpring = spring({
    frame,
    fps,
    config: { damping: 11, stiffness: 260, mass: 0.7 },
  });

  let animScale = 1;
  let animRotate = 0;
  let animY = 0;
  let entryOpacity = Math.min(1, frame / 3);

  switch (sticker.animation) {
    case 'pop-bounce': {
      animScale = interpolate(popSpring, [0, 1], [0.2, 1]);
      break;
    }
    case 'wiggle': {
      animScale = interpolate(popSpring, [0, 1], [0.35, 1]);
      animRotate = Math.sin((frame / fps) * Math.PI * 5.5) * 9;
      break;
    }
    case 'float': {
      animScale = interpolate(popSpring, [0, 1], [0.5, 1]);
      animY = Math.sin((frame / fps) * Math.PI * 2.5) * 14;
      break;
    }
    case 'spin-in': {
      animScale = interpolate(popSpring, [0, 1], [0.15, 1]);
      animRotate = interpolate(popSpring, [0, 1], [-180, 0]);
      break;
    }
    case 'stamp': {
      const stampSpr = spring({
        frame,
        fps,
        config: { damping: 16, stiffness: 320, mass: 0.5 },
      });
      animScale = interpolate(stampSpr, [0, 1], [2.0, 1]);
      entryOpacity = interpolate(frame, [0, 3], [0, 1], { extrapolateRight: 'clamp' });
      break;
    }
  }

  const finalScale = sticker.scale * animScale;
  const finalRot = sticker.rotation + animRotate;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: `${sticker.xPercent}%`,
          top: `${sticker.yPercent}%`,
          opacity: entryOpacity * exitOpacity,
          transform: `translate(-50%, -50%) translateY(${animY.toFixed(1)}px) scale(${finalScale.toFixed(3)}) rotate(${finalRot.toFixed(1)}deg)`,
          transformOrigin: 'center center',
        }}
      >
        {sticker.kind === 'emoji' ? (
          <div
            style={{
              fontSize: 112,
              lineHeight: 1,
              filter: 'drop-shadow(0 8px 18px rgba(0, 0, 0, 0.48))',
              userSelect: 'none',
            }}
          >
            {sticker.content}
          </div>
        ) : (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px 26px',
              borderRadius: 18,
              backgroundColor: sticker.color || '#EA580C',
              color: '#FFFFFF',
              fontFamily: `"${fontFamily}", "CMU", "LINE Seed Sans TH", sans-serif`,
              fontSize: 38,
              fontWeight: 900,
              letterSpacing: '0.02em',
              border: '4px solid #FFFFFF',
              boxShadow: '0 10px 26px rgba(0, 0, 0, 0.45)',
              whiteSpace: 'nowrap',
            }}
          >
            {sticker.content}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const StickerLayer: React.FC<{
  stickers: StickerEvent[];
  hookOffsetFrames: number;
  fontFamily?: string;
}> = ({ stickers, hookOffsetFrames, fontFamily = 'CMU' }) => {
  if (!stickers || stickers.length === 0) return null;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {stickers.map((sticker) => {
        const dur = Math.max(1, sticker.endFrame - sticker.startFrame);
        return (
          <Sequence
            key={sticker.id}
            from={Math.max(0, sticker.startFrame + hookOffsetFrames)}
            durationInFrames={dur}
            name={`Sticker-${sticker.id}`}
          >
            <StickerItem sticker={sticker} fontFamily={fontFamily} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
