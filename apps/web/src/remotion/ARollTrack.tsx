import React from 'react';
import { AbsoluteFill, Audio, Sequence, Video, useCurrentFrame, useVideoConfig } from 'remotion';
import { computeTransition, computeZoom, getHookFrames } from '@/lib/timeline-math';
import { SPLIT_SPEAKER_Y, SPLIT_TOP_RATIO, splitOpenAt } from '@/lib/broll-layout';
import { interpolateFaceCenterX } from '@/lib/face-track';
import type { ARollClip, BRollOverlay, BackgroundRemovalConfig, HookIntro } from '@/types/timeline';
import { BgRemovedVideo } from './BgRemovedVideo';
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
  bgRemoval?: BackgroundRemovalConfig;
}> = ({ clip, overlays, tailFrames = 0, previewLutFilter, bgRemoval }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const zoom = computeZoom(clip.zoomKeyframe, frame, clip.durationInFrames);
  const centerX = interpolateFaceCenterX(clip.faceTrackKeyframes, frame);
  const tr = computeTransition(clip.transitionIn, frame, fps, 'base');

  const startFrom = Math.max(0, Math.round(clip.sourceStartSec * fps));
  const endAt = startFrom + clip.durationInFrames + tailFrames + 2;
  const volume = (f: number) => (f < clip.durationInFrames ? 1 : 0);
  const open = splitOpenAt(overlays, clip.timelineStartFrame + frame, fps);
  const centerY = 50 + (SPLIT_SPEAKER_Y - 50) * open;

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        top: `${(open * SPLIT_TOP_RATIO * 100).toFixed(3)}%`,
        height: `${(100 - open * SPLIT_TOP_RATIO * 100).toFixed(3)}%`,
      }}
    >
      <AbsoluteFill style={{ ...transitionCss(tr), overflow: 'hidden' }}>
        {bgRemoval?.enabled ? (
          <>
            <BgRemovedVideo
              src={clip.src}
              startFromSec={clip.sourceStartSec}
              centerXPercent={centerX}
              zoomScale={zoom}
              config={bgRemoval}
              filter={previewLutFilter}
            />
            <Audio src={clip.src} startFrom={startFrom} endAt={endAt} volume={volume} />
          </>
        ) : (
          <Video
            src={clip.src}
            startFrom={startFrom}
            endAt={endAt}
            volume={volume}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: `${centerX.toFixed(2)}% ${centerY.toFixed(2)}%`,
              transform: `scale(${zoom.toFixed(4)})`,
              transformOrigin: `${centerX.toFixed(2)}% 45%`,
              filter: previewLutFilter,
            }}
          />
        )}
      </AbsoluteFill>
      {tr.flash > 0.01 ? (
        <AbsoluteFill style={{ backgroundColor: '#FFF3E8', opacity: tr.flash }} />
      ) : null}
    </AbsoluteFill>
  );
};

export const ARollTrack: React.FC<{
  clips: ARollClip[];
  overlays: BRollOverlay[];
  hookIntro: HookIntro | null;
  previewLutFilter?: string;
  bgRemoval?: BackgroundRemovalConfig;
}> = ({ clips, overlays, hookIntro, previewLutFilter, bgRemoval }) => {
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
            bgRemoval={bgRemoval}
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
              bgRemoval={bgRemoval}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
