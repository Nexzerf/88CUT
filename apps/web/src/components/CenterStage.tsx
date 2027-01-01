'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { Frame, Pause, Play, Redo2, SkipBack, Undo2 } from 'lucide-react';
import { MainComposition, type MainCompositionProps } from '@/remotion/MainComposition';
import { getTimelineSpan } from '@/lib/timeline-math';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import type { TimelineJSON } from '@/types/timeline';
import { DropHero } from './ClipsPanel';

/** Only this line re-renders on every frame, not the whole stage. */
const Timecode: React.FC<{ fps: number; total: number }> = ({ fps, total }) => {
  const frame = useStudioStore((s) => s.currentFrame);
  return (
    <span className="w-[152px] whitespace-nowrap text-center font-mono text-[12px] tabular-nums text-ink-secondary">
      <span className="text-ink-primary">{formatTimecode(frame, fps)}</span> / {formatTimecode(total, fps)}
    </span>
  );
};

const Preview: React.FC<{ timeline: TimelineJSON }> = ({ timeline }) => {
  const playerRef = useRef<PlayerRef>(null);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const playbackRate = useStudioStore((s) => s.playbackRate);
  const showSafeZone = useStudioStore((s) => s.showSafeZone);
  const { totalFrames } = getTimelineSpan(timeline);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) player.play();
    else player.pause();
  }, [isPlaying]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const { setCurrentFrame, setIsPlaying } = useStudioStore.getState();
    const onFrame = (e: { detail: { frame: number } }) => setCurrentFrame(e.detail.frame);
    const onPlay = () => setIsPlaying(true);
    const onStop = () => setIsPlaying(false);
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onStop);
    player.addEventListener('ended', onStop);
    // Seeks made anywhere else in the studio (timeline, captions, keyboard).
    const unsubscribe = useStudioStore.subscribe((s, prev) => {
      if (s.currentFrame !== prev.currentFrame && Math.abs(player.getCurrentFrame() - s.currentFrame) > 1) {
        player.seekTo(s.currentFrame);
      } else if (s.currentFrame !== prev.currentFrame && !s.isPlaying && player.getCurrentFrame() !== s.currentFrame) {
        player.seekTo(s.currentFrame);
      }
    });
    return () => {
      unsubscribe();
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onStop);
      player.removeEventListener('ended', onStop);
    };
  }, []);

  const inputProps: MainCompositionProps = useMemo(() => ({ timeline, showSafeZone }), [timeline, showSafeZone]);

  return (
    <Player
      ref={playerRef}
      component={MainComposition}
      inputProps={inputProps}
      durationInFrames={totalFrames}
      fps={timeline.meta.fps}
      compositionWidth={timeline.meta.width}
      compositionHeight={timeline.meta.height}
      initialFrame={Math.min(totalFrames - 1, useStudioStore.getState().currentFrame)}
      playbackRate={playbackRate}
      style={{ width: '100%', height: '100%' }}
      controls={false}
      clickToPlay
      acknowledgeRemotionLicense
    />
  );
};

export const CenterStage: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const project = useStudioStore(getActiveProject);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const showSafeZone = useStudioStore((s) => s.showSafeZone);
  const canUndo = useStudioStore((s) => s.past.length > 0);
  const canRedo = useStudioStore((s) => s.future.length > 0);
  const rendering = useStudioStore((s) => s.job.status === 'running');
  const { undo, redo, setCurrentFrame, setIsPlaying, setShowSafeZone } = useStudioStore.getState();

  const timeline = project?.timeline ?? null;
  const ratio = timeline ? timeline.meta.width / timeline.meta.height : project?.aspectRatio === '16:9' ? 16 / 9 : 9 / 16;
  const fps = timeline?.meta.fps ?? 30;
  const empty = (project?.media.length ?? 0) === 0;

  return (
    <section
      aria-label="พรีวิว"
      className={`flex min-w-0 flex-col bg-stage ${isMobile ? 'h-[42dvh] min-h-[220px] shrink-0' : 'min-h-0 flex-1'}`}
    >
      {empty && !timeline ? (
        <DropHero isMobile={false} />
      ) : (
        <>
          {/* The frame is sized from this box alone, so nothing inside it can push the layout. */}
          <div className={`min-h-0 flex-1 ${isMobile ? 'p-3 pb-1.5' : 'p-5 pb-3'}`}>
            <div className="flex h-full w-full items-center justify-center" style={{ containerType: 'size' }}>
              <div
                className="relative overflow-hidden rounded-[14px] bg-black shadow-[0_0_0_1px_var(--hairline),0_20px_50px_rgb(0_0_0/0.28)]"
                style={{ aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio.toFixed(4)}))` }}
              >
                {timeline && !rendering ? (
                  <Preview key={project!.id} timeline={timeline} />
                ) : !timeline ? (
                  <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] leading-relaxed text-white/70">
                    กด “ตัดให้เลย” แล้วพรีวิวจะขึ้นตรงนี้
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className={`flex shrink-0 items-center justify-center ${isMobile ? 'h-12 pb-1' : 'h-[60px] pb-3'}`}>
            <div className="flex h-11 items-center gap-1 rounded-full bg-panel px-1.5 shadow-[0_0_0_0.5px_var(--hairline),0_4px_16px_rgb(0_0_0/0.16)]">
              <button type="button" onClick={undo} disabled={!canUndo} aria-label="เลิกทำ" className="btn-icon h-9 w-9">
                <Undo2 className="h-4 w-4" />
              </button>
              <button type="button" onClick={redo} disabled={!canRedo} aria-label="ทำซ้ำ" className="btn-icon h-9 w-9">
                <Redo2 className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setCurrentFrame(0)} disabled={!timeline} aria-label="กลับไปต้นคลิป" className="btn-icon h-9 w-9">
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                disabled={!timeline}
                aria-label={isPlaying ? 'หยุด' : 'เล่น'}
                className="press mx-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-ink-primary text-canvas disabled:opacity-40"
              >
                {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
              </button>
              <Timecode fps={fps} total={timeline ? getTimelineSpan(timeline).totalFrames : 0} />
              <button
                type="button"
                onClick={() => setShowSafeZone(!showSafeZone)}
                aria-pressed={showSafeZone}
                aria-label="แสดงเขตปลอดภัยของ TikTok และ Reels"
                title="เขตปลอดภัย TikTok / Reels"
                className={`btn-icon h-9 w-9 ${showSafeZone ? '!bg-accent-blue/18 !text-accent-blue' : ''}`}
              >
                <Frame className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
