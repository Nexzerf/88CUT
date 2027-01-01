import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  Video,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type {
  ARollClip,
  BackgroundRemovalConfig,
  FaceTrackKeyframe,
  HookIntro,
  TransitionIn,
} from '@/types/timeline';
import { BgRemovedVideo } from './BgRemovedVideo';

function interpolateFaceCenterX(
  keyframes: FaceTrackKeyframe[] | undefined,
  localFrame: number,
): number {
  if (!keyframes || keyframes.length === 0) return 50;
  if (keyframes.length === 1) return keyframes[0].centerXPercent;

  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (localFrame <= sorted[0].frame) return sorted[0].centerXPercent;
  const last = sorted[sorted.length - 1];
  if (localFrame >= last.frame) return last.centerXPercent;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localFrame >= a.frame && localFrame <= b.frame) {
      const span = Math.max(1, b.frame - a.frame);
      const t = (localFrame - a.frame) / span;
      return a.centerXPercent + (b.centerXPercent - a.centerXPercent) * t;
    }
  }
  return 50;
}

export function getTransitionStyle(
  transitionIn: TransitionIn | undefined,
  localFrame: number,
  fps: number,
): {
  transform: string;
  opacity: number;
  filter: string;
  clipPath?: string;
  flashOpacity: number;
  glitchOffset: number;
} {
  if (!transitionIn || transitionIn.type === 'cut' || transitionIn.durationFrames <= 0) {
    return { transform: '', opacity: 1, filter: '', flashOpacity: 0, glitchOffset: 0 };
  }

  const dur = Math.max(1, transitionIn.durationFrames);
  if (localFrame >= dur) {
    return { transform: '', opacity: 1, filter: '', flashOpacity: 0, glitchOffset: 0 };
  }

  const progress = Math.min(1, localFrame / dur);

  switch (transitionIn.type) {
    case 'cross-dissolve':
      return {
        transform: '',
        opacity: interpolate(progress, [0, 1], [0, 1]),
        filter: '',
        flashOpacity: 0,
        glitchOffset: 0,
      };
    case 'whip-pan': {
      const ease = spring({
        frame: localFrame,
        fps,
        config: { damping: 16, stiffness: 230, mass: 0.6 },
      });
      const tx = interpolate(ease, [0, 1], [28, 0]);
      const blur = interpolate(progress, [0, 0.5, 1], [12, 5, 0]);
      return {
        transform: `translateX(${tx.toFixed(2)}%)`,
        opacity: 1,
        filter: blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : '',
        flashOpacity: 0,
        glitchOffset: 0,
      };
    }
    case 'zoom-blur': {
      const scale = interpolate(progress, [0, 1], [1.26, 1.0]);
      const blur = interpolate(progress, [0, 1], [12, 0]);
      return {
        transform: `scale(${scale.toFixed(4)})`,
        opacity: interpolate(progress, [0, 0.35, 1], [0.4, 1, 1]),
        filter: blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : '',
        flashOpacity: 0,
        glitchOffset: 0,
      };
    }
    case 'flash': {
      const flashOpacity = interpolate(progress, [0, 0.25, 1], [0.88, 0.42, 0]);
      return {
        transform: '',
        opacity: 1,
        filter: '',
        flashOpacity,
        glitchOffset: 0,
      };
    }
    case 'slide-up': {
      const ease = spring({
        frame: localFrame,
        fps,
        config: { damping: 17, stiffness: 210, mass: 0.65 },
      });
      const ty = interpolate(ease, [0, 1], [36, 0]);
      return {
        transform: `translateY(${ty.toFixed(2)}%)`,
        opacity: interpolate(progress, [0, 0.25, 1], [0.4, 1, 1]),
        filter: '',
        flashOpacity: 0,
        glitchOffset: 0,
      };
    }
    case 'glitch': {
      const jitter = Math.sin(localFrame * 27.3) * (1 - progress) * 18;
      const hue = Math.round((1 - progress) * 70);
      return {
        transform: `translateX(${jitter.toFixed(1)}px) scale(${(1 + (1 - progress) * 0.06).toFixed(3)})`,
        opacity: 1,
        filter: `contrast(1.25) saturate(1.4) hue-rotate(${hue}deg)`,
        flashOpacity: 0,
        glitchOffset: Math.abs(jitter),
      };
    }
    case 'wipe-left': {
      const reveal = interpolate(progress, [0, 1], [100, 0]);
      return {
        transform: '',
        opacity: 1,
        filter: '',
        clipPath: `inset(0 ${reveal.toFixed(1)}% 0 0)`,
        flashOpacity: 0,
        glitchOffset: 0,
      };
    }
    default:
      return { transform: '', opacity: 1, filter: '', flashOpacity: 0, glitchOffset: 0 };
  }
}

const ARollClipItem: React.FC<{
  clip: ARollClip;
  previewLutFilter?: string;
  bgRemoval?: BackgroundRemovalConfig;
}> = ({ clip, previewLutFilter, bgRemoval }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const zoomScale = React.useMemo(() => {
    if (!clip.zoomKeyframe) return 1;
    const { fromScale, toScale } = clip.zoomKeyframe;
    if (Math.abs(fromScale - toScale) < 0.001) return fromScale;
    const spr = spring({
      frame,
      fps,
      config: { damping: 20, stiffness: 110, mass: 0.9 },
      durationInFrames: Math.min(clip.durationInFrames, 24),
    });
    return interpolate(spr, [0, 1], [fromScale, toScale]);
  }, [clip.zoomKeyframe, clip.durationInFrames, frame, fps]);

  const centerXPercent = interpolateFaceCenterX(clip.faceTrackKeyframes, frame);
  const tr = getTransitionStyle(clip.transitionIn, frame, fps);

  const combinedFilter = [tr.filter, previewLutFilter].filter(Boolean).join(' ') || undefined;
  const combinedTransform = [`scale(${zoomScale.toFixed(4)})`, tr.transform]
    .filter(Boolean)
    .join(' ');

  const startFrom = Math.max(0, Math.round(clip.sourceStartSec * fps));
  const endAt = Math.max(startFrom + 1, Math.round(clip.sourceEndSec * fps));

  return (
    <AbsoluteFill
      style={{
        opacity: tr.opacity,
        overflow: 'hidden',
        backgroundColor: '#000000',
        clipPath: tr.clipPath,
      }}
    >
      {bgRemoval?.enabled ? (
        <>
          <BgRemovedVideo
            src={clip.src}
            startFromSec={clip.sourceStartSec}
            centerXPercent={centerXPercent}
            zoomScale={zoomScale}
            config={bgRemoval}
            transform={tr.transform || undefined}
            filter={combinedFilter}
            muted
          />
          <Audio src={clip.src} startFrom={startFrom} endAt={endAt} />
        </>
      ) : (
        <Video
          src={clip.src}
          startFrom={startFrom}
          endAt={endAt}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: `${centerXPercent.toFixed(2)}% 50%`,
            transform: combinedTransform,
            transformOrigin: `${centerXPercent.toFixed(2)}% 45%`,
            filter: combinedFilter,
          }}
        />
      )}

      {tr.glitchOffset > 1 ? (
        <AbsoluteFill
          style={{
            background:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 2px, transparent 2px, transparent 8px)',
            mixBlendMode: 'overlay',
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {tr.flashOpacity > 0.01 ? (
        <AbsoluteFill
          style={{
            backgroundColor: '#FFE4CC',
            opacity: tr.flashOpacity,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const ARollTrack: React.FC<{
  clips: ARollClip[];
  hookIntro: HookIntro | null;
  previewLutFilter?: string;
  bgRemoval?: BackgroundRemovalConfig;
}> = ({ clips, hookIntro, previewLutFilter, bgRemoval }) => {
  const { fps } = useVideoConfig();

  const hookDurationFrames =
    hookIntro && hookIntro.enabled
      ? Math.max(15, Math.round((hookIntro.sourceEndSec - hookIntro.sourceStartSec) * fps))
      : 0;

  const hookSrc =
    hookIntro?.sourceClipSrc ||
    clips.find((c) => c.id === hookIntro?.sourceClipId)?.src ||
    clips[0]?.src;

  return (
    <AbsoluteFill style={{ backgroundColor: '#000000' }}>
      {hookIntro && hookIntro.enabled && hookSrc && hookDurationFrames > 0 ? (
        <Sequence from={0} durationInFrames={hookDurationFrames} name="HookIntro">
          <ARollClipItem
            clip={{
              id: 'hook-intro-clip',
              src: hookSrc,
              sourceStartSec: hookIntro.sourceStartSec,
              sourceEndSec: hookIntro.sourceEndSec,
              timelineStartFrame: 0,
              durationInFrames: hookDurationFrames,
              zoomKeyframe: { fromScale: 1.04, toScale: 1.12 },
              transitionIn: { type: 'zoom-blur', durationFrames: 8 },
            }}
            previewLutFilter={previewLutFilter}
            bgRemoval={bgRemoval}
          />
        </Sequence>
      ) : null}

      {clips.map((clip) => (
        <Sequence
          key={clip.id}
          from={clip.timelineStartFrame + hookDurationFrames}
          durationInFrames={Math.max(1, clip.durationInFrames)}
          name={`ARoll-${clip.id}`}
        >
          <ARollClipItem
            clip={clip}
            previewLutFilter={previewLutFilter}
            bgRemoval={bgRemoval}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
