import React from 'react';
import { AbsoluteFill, useVideoConfig } from 'remotion';
import type { TimelineJSON } from '@/types/timeline';
import { ARollTrack } from './ARollTrack';
import { AudioEngine } from './AudioEngine';
import { BRollTrack } from './BRollTrack';
import { BundledFonts } from './BundledFonts';
import { OutroCardLayer } from './OutroCardLayer';
import { PopTextLayer } from './PopTextLayer';
import { StickerLayer } from './StickerLayer';
import { ThaiCaptionLayer } from './ThaiCaptionLayer';

export type MainCompositionProps = {
  timeline: TimelineJSON;
  showSafeZone?: boolean;
  previewLut?: boolean;
};

const SafeZoneOverlay: React.FC<{ isVertical: boolean }> = ({ isVertical }) => {
  if (!isVertical) {
    return (
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        <div
          style={{
            position: 'absolute',
            inset: '5%',
            border: '1px dashed rgba(255, 159, 10, 0.55)',
          }}
        />
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {/* Top status bar / TikTok tabs */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '13%',
          backgroundColor: 'rgba(255, 69, 58, 0.14)',
          borderBottom: '1px dashed rgba(255, 69, 58, 0.65)',
        }}
      />
      {/* Right action rail (Like / Comment / Share) */}
      <div
        style={{
          position: 'absolute',
          top: '45%',
          right: 0,
          width: '16%',
          bottom: '18%',
          backgroundColor: 'rgba(255, 159, 10, 0.12)',
          borderLeft: '1px dashed rgba(255, 159, 10, 0.6)',
        }}
      />
      {/* Bottom caption / username / audio bar */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: '18%',
          backgroundColor: 'rgba(255, 69, 58, 0.14)',
          borderTop: '1px dashed rgba(255, 69, 58, 0.65)',
        }}
      />
    </AbsoluteFill>
  );
};

export const MainComposition: React.FC<MainCompositionProps> = ({
  timeline,
  showSafeZone = false,
  previewLut = false,
}) => {
  const { fps, width, height, durationInFrames } = useVideoConfig();

  const hookOffsetFrames =
    timeline.hookIntro && timeline.hookIntro.enabled
      ? Math.max(
          15,
          Math.round((timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec) * fps),
        )
      : 0;

  // Lightweight live preview LUT simulation (full 3D .cube LUT applied via FFmpeg lut3d during export)
  const previewLutFilter =
    previewLut && timeline.meta.lutPath
      ? `contrast(${(1 + (timeline.meta.lutIntensity ?? 0.75) * 0.14).toFixed(2)}) saturate(${(1 + (timeline.meta.lutIntensity ?? 0.75) * 0.18).toFixed(2)})`
      : undefined;

  const isEmpty = timeline.aRollClips.length === 0 && timeline.bRollOverlays.length === 0;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0A0A0C' }}>
      <BundledFonts baseUrl={timeline.meta.fontBaseUrl} />
      {isEmpty ? (
        <AbsoluteFill
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#636366',
            fontFamily: '"LINE Seed Sans TH", "IBM Plex Sans Thai", -apple-system, sans-serif',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 36, fontWeight: 700, color: '#F5F5F7', letterSpacing: '-0.02em' }}>
            88<span style={{ color: '#8E8E93', fontWeight: 500 }}>CUT</span>
          </div>
          <div style={{ fontSize: 22 }}>
            Drop footage in Media &amp; run Auto-Edit to build your timeline
          </div>
        </AbsoluteFill>
      ) : (
        <>
          <ARollTrack
            clips={timeline.aRollClips}
            hookIntro={timeline.hookIntro}
            previewLutFilter={previewLutFilter}
            bgRemoval={timeline.meta.bgRemoval}
          />
          <BRollTrack
            overlays={timeline.bRollOverlays}
            hookOffsetFrames={hookOffsetFrames}
            previewLutFilter={previewLutFilter}
          />
          <ThaiCaptionLayer
            captions={timeline.captions}
            captionStyle={timeline.meta.captionStyle}
            hookIntro={timeline.hookIntro}
            hookOffsetFrames={hookOffsetFrames}
          />
          <PopTextLayer
            popTexts={timeline.popTexts}
            hookOffsetFrames={hookOffsetFrames}
            fontFamily={
              timeline.meta.captionStyle?.headlineFontFamily ||
              timeline.meta.captionStyle?.fontFamily ||
              'CMU'
            }
          />
          <StickerLayer
            stickers={timeline.stickers ?? []}
            hookOffsetFrames={hookOffsetFrames}
            fontFamily={
              timeline.meta.captionStyle?.headlineFontFamily ||
              timeline.meta.captionStyle?.fontFamily ||
              'CMU'
            }
          />
          <AudioEngine
            sfxEvents={timeline.sfxEvents}
            bgmTrack={timeline.bgmTrack}
            hookOffsetFrames={hookOffsetFrames}
            totalDurationInFrames={durationInFrames}
          />
          <OutroCardLayer
            outroCard={timeline.outroCard}
            startFrame={timeline.meta.durationInFrames + hookOffsetFrames}
            fontBaseUrl={timeline.meta.fontBaseUrl}
          />
        </>
      )}

      {showSafeZone ? <SafeZoneOverlay isVertical={height > width} /> : null}
    </AbsoluteFill>
  );
};
