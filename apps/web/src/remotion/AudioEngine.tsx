import React from 'react';
import { Audio, Sequence } from 'remotion';
import type { BgmTrack, SfxEvent } from '@/types/timeline';

const RAMP_FRAMES = 10;

function computeBgmVolumeAtFrame(bgm: BgmTrack, frame: number, hookOffsetFrames: number): number {
  const baseVol = bgm.volume;
  const duckedVol = bgm.duckedVolume ?? Math.min(baseVol, baseVol * 0.38);
  const adjustedFrame = frame - hookOffsetFrames;

  if (!bgm.duckingWindows || bgm.duckingWindows.length === 0) {
    return baseVol;
  }

  let duckAmount = 0; // 0 = full volume, 1 = fully ducked
  for (const w of bgm.duckingWindows) {
    if (adjustedFrame >= w.startFrame && adjustedFrame <= w.endFrame) {
      duckAmount = 1;
      break;
    }
    if (adjustedFrame >= w.startFrame - RAMP_FRAMES && adjustedFrame < w.startFrame) {
      const t = (adjustedFrame - (w.startFrame - RAMP_FRAMES)) / RAMP_FRAMES;
      duckAmount = Math.max(duckAmount, t);
    } else if (adjustedFrame > w.endFrame && adjustedFrame <= w.endFrame + RAMP_FRAMES) {
      const t = 1 - (adjustedFrame - w.endFrame) / RAMP_FRAMES;
      duckAmount = Math.max(duckAmount, t);
    }
  }

  return baseVol + (duckedVol - baseVol) * duckAmount;
}

export const AudioEngine: React.FC<{
  sfxEvents: SfxEvent[];
  bgmTrack: BgmTrack | null;
  hookOffsetFrames: number;
  totalDurationInFrames: number;
}> = ({ sfxEvents, bgmTrack, hookOffsetFrames, totalDurationInFrames }) => {
  return (
    <>
      {bgmTrack && bgmTrack.src ? (
        <Sequence from={0} durationInFrames={totalDurationInFrames} name="BGM">
          <Audio
            src={bgmTrack.src}
            loop
            volume={(f) => {
              const target = computeBgmVolumeAtFrame(bgmTrack, f, hookOffsetFrames);
              // Gentle 15-frame fade-out at end of video
              const tailFade =
                f > totalDurationInFrames - 15
                  ? Math.max(0, (totalDurationInFrames - f) / 15)
                  : 1;
              return Math.max(0, target * tailFade);
            }}
          />
        </Sequence>
      ) : null}

      {sfxEvents.map((sfx) => (
        <Sequence
          key={sfx.id}
          from={Math.max(0, sfx.startFrame + hookOffsetFrames)}
          durationInFrames={Math.min(180, Math.max(15, totalDurationInFrames - sfx.startFrame))}
          name={`SFX-${sfx.id}`}
        >
          <Audio src={sfx.src} volume={Math.max(0, Math.min(2, sfx.volume))} />
        </Sequence>
      ))}
    </>
  );
};
