import React from 'react';
import { Audio, Sequence } from 'remotion';
import { computeBgmVolume } from '@/lib/timeline-math';
import type { BgmTrack, SfxEvent } from '@/types/timeline';

export const AudioEngine: React.FC<{
  sfxEvents: SfxEvent[];
  bgmTrack: BgmTrack | null;
  hookOffsetFrames: number;
  totalDurationInFrames: number;
}> = ({ sfxEvents, bgmTrack, hookOffsetFrames, totalDurationInFrames }) => (
  <>
    {bgmTrack && bgmTrack.src ? (
      <Sequence from={0} durationInFrames={totalDurationInFrames} name="BGM">
        <Audio
          src={bgmTrack.src}
          loop
          // The music files are shorter than the video: without "extend" the volume
          // callback restarts at frame 0 on every loop and ducking drifts.
          loopVolumeCurveBehavior="extend"
          volume={(f) => computeBgmVolume(bgmTrack, f, hookOffsetFrames, totalDurationInFrames)}
        />
      </Sequence>
    ) : null}

    {sfxEvents.map((sfx) => {
      const from = Math.max(0, sfx.startFrame + hookOffsetFrames);
      if (from >= totalDurationInFrames) return null;
      return (
        <Sequence
          key={sfx.id}
          from={from}
          durationInFrames={Math.max(1, Math.min(180, totalDurationInFrames - from))}
          name={`SFX-${sfx.id}`}
        >
          <Audio src={sfx.src} volume={Math.max(0, Math.min(1, sfx.volume))} />
        </Sequence>
      );
    })}
  </>
);
