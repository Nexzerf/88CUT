import React from 'react';
import { AbsoluteFill, Img, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { OutroCard } from '@/types/timeline';

const OutroCardContent: React.FC<{
  imageSrc: string;
  durationFrames: number;
}> = ({ imageSrc, durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  const fadeOut = interpolate(
    frame,
    [Math.max(8, durationFrames - 8), durationFrames],
    [1, 0.92],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );
  const pop = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 180, mass: 0.8 },
  });
  const scale = interpolate(pop, [0, 1], [0.94, 1.0]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#FFFFFF',
        opacity: Math.min(fadeIn, fadeOut),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Img
        src={imageSrc}
        style={{
          width: '58%',
          maxHeight: '42%',
          objectFit: 'contain',
          transform: `scale(${scale.toFixed(4)})`,
        }}
      />
    </AbsoluteFill>
  );
};

export const OutroCardLayer: React.FC<{
  outroCard: OutroCard | null | undefined;
  startFrame: number;
  fontBaseUrl?: string;
}> = ({ outroCard, startFrame, fontBaseUrl = '' }) => {
  if (!outroCard || !outroCard.enabled || outroCard.durationFrames <= 0) {
    return null;
  }

  const prefix = fontBaseUrl.replace(/\/+$/, '');
  const resolvedSrc =
    outroCard.imageSrc.startsWith('http://') || outroCard.imageSrc.startsWith('https://')
      ? outroCard.imageSrc
      : `${prefix}${outroCard.imageSrc.startsWith('/') ? '' : '/'}${outroCard.imageSrc}`;

  return (
    <Sequence from={Math.max(0, startFrame)} durationInFrames={outroCard.durationFrames} name="CAMTOutro">
      <OutroCardContent imageSrc={resolvedSrc} durationFrames={outroCard.durationFrames} />
    </Sequence>
  );
};
