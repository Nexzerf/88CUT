'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  CheckCircle2,
  Download,
  ExternalLink,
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

  // Sync play/pause state into Remotion Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) {
      player.play();
    } else {
      player.pause();
    }
  }, [isPlaying]);

  // Seek Remotion Player when store frame changes externally (timeline scrub / caption click)
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const playerFrame = player.getCurrentFrame();
    if (Math.abs(playerFrame - currentFrame) > 1) {
      player.seekTo(Math.min(totalDurationInFrames - 1, Math.max(0, currentFrame)));
    }
  }, [currentFrame, totalDurationInFrames]);

  // Listen to Remotion Player frame & playback events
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
    <section className="flex-1 min-w-0 bg-canvas flex flex-col min-h-0">
      {/* Optional Live SSE Pipeline Banner */}
      {activeBanner ? (
        <div className="h-8 px-4 bg-panel border-b border-hairline flex items-center justify-between gap-4 text-[12px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2 w-2 rounded-full bg-accent-blue animate-queue-pulse shrink-0" />
            <span className="font-medium text-ink-primary truncate">{activeBanner.stage}</span>
            {activeBanner.detail ? (
              <span className="text-ink-secondary truncate hidden md:inline">
                · {activeBanner.detail}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-32 h-1.5 rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-accent-blue transition-all duration-200"
                style={{ width: `${activeBanner.progress}%` }}
              />
            </div>
            <span className="tabular-nums text-[11px] text-ink-secondary w-8 text-right">
              {activeBanner.progress}%
            </span>
          </div>
        </div>
      ) : null}

      {/* Error or Render Complete Strip */}
      {!activeBanner && (autoEditStatus.error || renderStatus.error) ? (
        <div className="px-4 py-1.5 bg-accent-red/10 border-b border-accent-red/30 text-[12px] text-accent-red flex items-center justify-between">
          <span className="truncate">{autoEditStatus.error || renderStatus.error}</span>
        </div>
      ) : null}

      {!activeBanner && lastRenderOutput ? (
        <div className="h-8 px-4 bg-accent-green/10 border-b border-accent-green/30 text-[12px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-accent-green min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate font-medium">Exported {lastRenderOutput.fileName}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={lastRenderOutput.mp4Url}
              download={lastRenderOutput.fileName}
              className="text-ink-primary hover:underline flex items-center gap-1 text-[11px]"
            >
              <Download className="w-3 h-3" strokeWidth={1.5} /> MP4
            </a>
            <a
              href={lastRenderOutput.srtUrl}
              download={lastRenderOutput.fileName.replace(/\.mp4$/i, '.srt')}
              className="text-ink-primary hover:underline flex items-center gap-1 text-[11px]"
            >
              <Download className="w-3 h-3" strokeWidth={1.5} /> SRT
            </a>
            {lastRenderOutput.driveUrl ? (
              <a
                href={lastRenderOutput.driveUrl}
                target="_blank"
                rel="noreferrer"
                className="text-accent-green hover:underline flex items-center gap-1 text-[11px] font-medium"
              >
                <ExternalLink className="w-3 h-3" strokeWidth={1.5} /> Open in Drive
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Frameless Dark Surround Player Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden">
        <div
          className="relative flex items-center justify-center rounded-md overflow-hidden border border-hairline bg-black shadow-2xl"
          style={{
            aspectRatio: `${timeline.meta.width} / ${timeline.meta.height}`,
            height: isVertical ? '100%' : 'auto',
            width: isVertical ? 'auto' : '100%',
            maxHeight: '100%',
            maxWidth: '100%',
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

      {/* Transport Bar */}
      <div className="h-10 shrink-0 bg-panel border-t border-hairline px-3 flex items-center justify-between gap-3 select-none">
        {/* Left: Undo / Redo */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={pastCount === 0}
            title="Undo (Cmd/Ctrl+Z)"
            className="h-7 w-7 rounded hover:bg-hover disabled:opacity-30 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={futureCount === 0}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            className="h-7 w-7 rounded hover:bg-hover disabled:opacity-30 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        {/* Center: Frame Back, Play/Pause, Frame Forward, Timecode */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCurrentFrame(Math.max(0, currentFrame - 1))}
            title="Previous Frame (Left Arrow)"
            className="h-7 w-7 rounded hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary"
          >
            <SkipBack className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            title="Play / Pause (Space)"
            className="h-7 w-8 rounded bg-elevated border border-hairline hover:bg-hover flex items-center justify-center text-ink-primary"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setCurrentFrame(Math.min(totalDurationInFrames - 1, currentFrame + 1))}
            title="Next Frame (Right Arrow)"
            className="h-7 w-7 rounded hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary"
          >
            <SkipForward className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>

          <div className="ml-2 font-mono text-[12px] tabular-nums text-ink-primary">
            {formatTimecode(currentFrame, fps)}
            <span className="text-ink-muted mx-1">/</span>
            <span className="text-ink-secondary">
              {formatTimecode(totalDurationInFrames, fps)}
            </span>
          </div>

          {playbackRate !== 1 ? (
            <span className="px-1.5 py-0.5 rounded bg-accent-blue/15 text-accent-blue text-[10px] font-medium tabular-nums">
              {playbackRate}x
            </span>
          ) : null}
        </div>

        {/* Right: FPS, Safe-Zone toggle, LUT Preview toggle */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-ink-muted tabular-nums mr-1">{fps} FPS</span>
          <button
            type="button"
            onClick={() => setShowSafeZone(!showSafeZone)}
            title="Toggle TikTok/Reels Safe-Zone Overlay"
            className={`h-7 px-2 rounded border text-[11px] font-medium flex items-center gap-1 transition-colors ${
              showSafeZone
                ? 'bg-accent-amber/15 border-accent-amber/40 text-accent-amber'
                : 'bg-elevated border-hairline text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Frame className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Safe Zone</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewLut(!previewLut)}
            title="Toggle Color LUT Preview"
            className={`h-7 px-2 rounded border text-[11px] font-medium flex items-center gap-1 transition-colors ${
              previewLut && timeline.meta.lutPath
                ? 'bg-accent-blue/15 border-accent-blue/40 text-accent-blue'
                : 'bg-elevated border-hairline text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Palette className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>LUT</span>
          </button>
        </div>
      </div>
    </section>
  );
};
