import React from 'react';
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPLIT_TOP_RATIO, splitOpenAt } from '@/lib/broll-layout';
import { speakerView } from '@/lib/camera';
import { gradeSettingsFor } from '@/lib/color-grade';
import { computeTransition, getHookFrames } from '@/lib/timeline-math';
import type { ARollClip, BRollOverlay, TimelineJSON } from '@/types/timeline';
import { StageVideo } from './StageVideo';
import { transitionCss } from './transition-css';

/** Start loading the next clip a second early so a cut never flashes black. */
const PREMOUNT_FRAMES = 30;
const NO_OVERLAYS: BRollOverlay[] = [];

const ARollClipItem: React.FC<{
  clip: ARollClip;
  overlays: BRollOverlay[];
  /** Keeps playing (silently) under the next clip while that one fades in. */
  tailFrames?: number;
  previewLutFilter?: string;
  timeline: TimelineJSON;
}> = ({ clip, overlays, tailFrames = 0, previewLutFilter, timeline }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const tr = computeTransition(clip.transitionIn, frame, fps, 'base');

  const startFrom = Math.max(0, Math.round(clip.sourceStartSec * fps));
  const endAt = startFrom + clip.durationInFrames + tailFrames + 2;
  const cleanVoice = timeline.meta.cleanVoice !== false ? clip.audioSrc : undefined;
  const volume = (f: number) => (f < clip.durationInFrames ? 1 : 0);
  const open = splitOpenAt(overlays, clip.timelineStartFrame + frame, fps);

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        top: `${(open * SPLIT_TOP_RATIO * 100).toFixed(3)}%`,
        height: `${(100 - open * SPLIT_TOP_RATIO * 100).toFixed(3)}%`,
      }}
    >
      <AbsoluteFill style={{ ...transitionCss(tr), overflow: 'hidden' }}>
        <StageVideo
          src={clip.src}
          startFrom={startFrom}
          endAt={endAt}
          volume={cleanVoice ? 0 : volume}
          view={speakerView(clip, frame)}
          grade={gradeSettingsFor(timeline, clip.grade, clip.timelineStartFrame + frame)}
          heightRatio={1 - open * SPLIT_TOP_RATIO}
          bgRemoval={timeline.meta.bgRemoval}
          filter={previewLutFilter}
        />
        {cleanVoice ? (
          <Audio src={cleanVoice} startFrom={startFrom} endAt={endAt} volume={volume} />
        ) : null}
      </AbsoluteFill>
      {tr.flash > 0.01 ? (
        <AbsoluteFill style={{ backgroundColor: '#FFF3E8', opacity: tr.flash }} />
      ) : null}
    </AbsoluteFill>
  );
};

export const ARollTrack: React.FC<{ timeline: TimelineJSON; previewLutFilter?: string }> = ({
  timeline,
  previewLutFilter,
}) => {
  const { aRollClips: clips, bRollOverlays: overlays, hookIntro } = timeline;
  const { fps } = useVideoConfig();
  const hookFrames = getHookFrames(hookIntro, fps);
  const hookSrc =
    hookIntro?.sourceClipSrc ||
    clips.find((c) => c.id === hookIntro?.sourceClipId)?.src ||
    clips[0]?.src;

  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      {hookIntro && hookSrc && hookFrames > 0 ? (
        <Sequence from={0} durationInFrames={hookFrames} name="HookIntro">
          <ARollClipItem
            clip={{
              id: 'hook-intro-clip',
              src: hookSrc,
              sourceStartSec: hookIntro.sourceStartSec,
              sourceEndSec: hookIntro.sourceEndSec,
              timelineStartFrame: 0,
              durationInFrames: hookFrames,
              zoomKeyframe: { fromScale: 1.04, toScale: 1.12 },
            }}
            overlays={NO_OVERLAYS}
            previewLutFilter={previewLutFilter}
            timeline={timeline}
          />
        </Sequence>
      ) : null}

      {clips.map((clip, i) => {
        // Dissolves and wipes need the previous picture underneath, not black.
        const next = clips[i + 1]?.transitionIn;
        const tail =
          next && (next.type === 'cross-dissolve' || next.type === 'wipe-left') ? next.durationFrames : 0;
        return (
          <Sequence
            key={clip.id}
            from={clip.timelineStartFrame + hookFrames}
            durationInFrames={Math.max(1, clip.durationInFrames + tail)}
            premountFor={PREMOUNT_FRAMES}
            name={`ARoll-${clip.id}`}
          >
            <ARollClipItem
              clip={clip}
              overlays={overlays}
              tailFrames={tail}
              previewLutFilter={previewLutFilter}
              timeline={timeline}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
