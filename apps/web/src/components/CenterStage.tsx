'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  CheckCircle2,
  Download,
  Frame,
  Palette,
  Pause,
  Play,
  Redo2,
  SkipBack,
  SkipForward,
  Undo2,
} from 'lucide-react';
import { MainComposition, type MainCompositionProps } from '@/remotion/MainComposition';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import { createEmptyTimeline } from '@/types/timeline';

export const CenterStage: React.FC = () => {
  const playerRef = useRef<PlayerRef>(null);
  const activeProject = useStudioStore(getActiveProject);
  const currentFrame = useStudioStore((s) => s.currentFrame);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const playbackRate = useStudioStore((s) => s.playbackRate);
  const showSafeZone = useStudioStore((s) => s.showSafeZone);
  const previewLut = useStudioStore((s) => s.previewLut);
  const pastCount = useStudioStore((s) => s.past.length);
  const futureCount = useStudioStore((s) => s.future.length);
  const autoEditStatus = useStudioStore((s) => s.autoEditStatus);
  const renderStatus = useStudioStore((s) => s.renderStatus);
  const lastRenderOutput = useStudioStore((s) => s.lastRenderOutput);

  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const setIsPlaying = useStudioStore((s) => s.setIsPlaying);
  const setShowSafeZone = useStudioStore((s) => s.setShowSafeZone);
  const setPreviewLut = useStudioStore((s) => s.setPreviewLut);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);

  const timeline = useMemo(
    () =>
      activeProject?.timeline ??
      createEmptyTimeline(activeProject?.aspectRatio ?? '9:16', activeProject?.styleId),
    [activeProject],
  );

  const fps = timeline.meta.fps || 30;
  const hookFrames =
    timeline.hookIntro && timeline.hookIntro.enabled
      ? Math.max(
          15,
          Math.round((timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec) * fps),
        )
      : 0;
  const outroFrames =
    timeline.outroCard && timeline.outroCard.enabled
      ? Math.max(15, timeline.outroCard.durationFrames)
      : 0;
  const totalDurationInFrames = Math.max(
    30,
    timeline.meta.durationInFrames + hookFrames + outroFrames,
  );
  const isVertical = timeline.meta.height > timeline.meta.width;

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) player.play();
    else player.pause();
  }, [isPlaying]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const playerFrame = player.getCurrentFrame();
    if (Math.abs(playerFrame - currentFrame) > 1) {
      player.seekTo(Math.min(totalDurationInFrames - 1, Math.max(0, currentFrame)));
    }
  }, [currentFrame, totalDurationInFrames]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrameUpdate = (e: { detail: { frame: number } }) => {
      setCurrentFrame(e.detail.frame);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    player.addEventListener('frameupdate', onFrameUpdate);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);

    return () => {
      player.removeEventListener('frameupdate', onFrameUpdate);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
    };
  }, [setCurrentFrame, setIsPlaying]);

  const inputProps: MainCompositionProps = useMemo(
    () => ({
      timeline,
      showSafeZone,
      previewLut,
    }),
    [timeline, showSafeZone, previewLut],
  );

  const activeBanner = autoEditStatus.running
    ? autoEditStatus
    : renderStatus.running
      ? renderStatus
      : null;

  return (
    <section
      className="flex-1 min-w-0 flex flex-col min-h-0 relative"
      style={{ backgroundColor: 'var(--bg-stage)' }}
    >
      {/* Floating Apple HUD Progress Pill */}
      {activeBanner ? (
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-20 w-[min(460px,92%)] rounded-2xl apple-glass border border-hairline px-4 py-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.5)]">
          <div className="flex items-center justify-between gap-3 text-[12px]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-accent-blue animate-queue-pulse shrink-0" />
              <span className="font-semibold text-ink-primary truncate">{activeBanner.stage}</span>
            </div>
            <span className="tabular-nums font-mono text-[11px] font-medium text-accent-blue shrink-0">
              {activeBanner.progress}%
            </span>
          </div>
          {activeBanner.detail ? (
            <div className="text-[11px] text-ink-secondary truncate mt-0.5">
              {activeBanner.detail}
            </div>
          ) : null}
          <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-accent-blue transition-all duration-200"
              style={{ width: `${activeBanner.progress}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Floating Error Notice */}
      {!activeBanner && (autoEditStatus.error || renderStatus.error) ? (
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-20 max-w-[90%] rounded-full bg-accent-red/15 backdrop-blur-xl border border-accent-red/35 px-4 py-1.5 text-[12px] text-accent-red font-medium shadow-lg">
          {autoEditStatus.error || renderStatus.error}
        </div>
      ) : null}

      {/* Floating Export Complete Toast */}
      {!activeBanner && lastRenderOutput ? (
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-20 rounded-full apple-glass border border-accent-green/40 px-4 py-1.5 text-[12px] flex items-center gap-3 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          <div className="flex items-center gap-1.5 text-accent-green font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
            <span className="truncate max-w-[200px]">{lastRenderOutput.fileName}</span>
          </div>
          <div className="h-3.5 w-[1px] bg-hairline" />
          <a
            href={lastRenderOutput.mp4Url}
            download={lastRenderOutput.fileName}
            className="text-ink-primary hover:text-accent-blue flex items-center gap-1 text-[11px] font-medium transition-colors"
          >
            <Download className="w-3 h-3" strokeWidth={1.7} /> Video
          </a>
          <a
            href={lastRenderOutput.srtUrl}
            download={lastRenderOutput.fileName.replace(/\.(mp4|webm)$/i, '.srt')}
            className="text-ink-primary hover:text-accent-blue flex items-center gap-1 text-[11px] font-medium transition-colors"
          >
            <Download className="w-3 h-3" strokeWidth={1.7} /> SRT
          </a>
        </div>
      ) : null}

      {/* Frameless Apple Cinema Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-6 pt-5 pb-3 overflow-hidden">
        <div
          className="relative flex items-center justify-center rounded-2xl overflow-hidden bg-black"
          style={{
            aspectRatio: `${timeline.meta.width} / ${timeline.meta.height}`,
            height: isVertical ? '100%' : 'auto',
            width: isVertical ? 'auto' : '100%',
            maxHeight: '100%',
            maxWidth: '100%',
            boxShadow:
              '0 24px 72px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.09)',
          }}
        >
          <Player
            ref={playerRef}
            component={MainComposition}
            inputProps={inputProps}
            durationInFrames={totalDurationInFrames}
            fps={fps}
            compositionWidth={timeline.meta.width}
            compositionHeight={timeline.meta.height}
            playbackRate={playbackRate}
            style={{ width: '100%', height: '100%' }}
            controls={false}
            clickToPlay
            doubleClickToFullscreen
            acknowledgeRemotionLicense
          />
        </div>
      </div>

      {/* Floating Apple Glass Transport Capsule */}
      <div className="shrink-0 px-5 pb-3.5 pt-1 flex items-center justify-center select-none">
        <div className="h-11 px-3 rounded-full apple-glass border border-hairline shadow-[0_8px_28px_rgba(0,0,0,0.4)] flex items-center gap-3">
          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 pr-2 border-r border-hairline">
            <button
              type="button"
              onClick={undo}
              disabled={pastCount === 0}
              title="Undo (Cmd/Ctrl+Z)"
              className="h-7 w-7 rounded-full hover:bg-hover/80 disabled:opacity-25 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={futureCount === 0}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              className="h-7 w-7 rounded-full hover:bg-hover/80 disabled:opacity-25 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>

          {/* Core Playback Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCurrentFrame(Math.max(0, currentFrame - 1))}
              title="Previous Frame (←)"
              className="h-7 w-7 rounded-full hover:bg-hover/80 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            >
              <SkipBack className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying(!isPlaying)}
              title="Play / Pause (Space)"
              className="h-8 w-8 rounded-full bg-ink-primary text-canvas hover:opacity-90 active:scale-95 flex items-center justify-center transition-all shadow-sm"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" strokeWidth={1.5} />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" strokeWidth={1.5} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCurrentFrame(Math.min(totalDurationInFrames - 1, currentFrame + 1))}
              title="Next Frame (→)"
              className="h-7 w-7 rounded-full hover:bg-hover/80 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>

          {/* Precision Tabular Timecode */}
          <div className="px-2.5 py-1 rounded-full bg-black/25 border border-hairline font-mono text-[11px] tabular-nums text-ink-primary flex items-center gap-1.5">
            <span>{formatTimecode(currentFrame, fps)}</span>
            <span className="text-ink-muted">/</span>
            <span className="text-ink-secondary">{formatTimecode(totalDurationInFrames, fps)}</span>
            {playbackRate !== 1 ? (
              <span className="ml-1 text-accent-blue font-semibold">{playbackRate}x</span>
            ) : null}
          </div>

          {/* Viewport Guides */}
          <div className="flex items-center gap-1 pl-2 border-l border-hairline">
            <button
              type="button"
              onClick={() => setShowSafeZone(!showSafeZone)}
              title="TikTok / Reels Safe Zone"
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 transition-colors ${
                showSafeZone
                  ? 'bg-accent-amber/20 text-accent-amber'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-hover/80'
              }`}
            >
              <Frame className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span className="hidden sm:inline">Safe Zone</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewLut(!previewLut)}
              title="LUT Preview"
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 transition-colors ${
                previewLut && timeline.meta.lutPath
                  ? 'bg-accent-blue/20 text-accent-blue'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-hover/80'
              }`}
            >
              <Palette className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span className="hidden sm:inline">LUT</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
