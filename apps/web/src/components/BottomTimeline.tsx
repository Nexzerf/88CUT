'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import { createEmptyTimeline } from '@/types/timeline';

const LABEL_COL_WIDTH = 132;

export const BottomTimeline: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const activeProject = useStudioStore(getActiveProject);
  const currentFrame = useStudioStore((s) => s.currentFrame);
  const timelineZoom = useStudioStore((s) => s.timelineZoom);
  const selectedItem = useStudioStore((s) => s.selectedItem);

  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const setTimelineZoom = useStudioStore((s) => s.setTimelineZoom);
  const setSelectedItem = useStudioStore((s) => s.setSelectedItem);

  const [height, setHeight] = useState(218);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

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
  const totalFrames = Math.max(60, timeline.meta.durationInFrames + hookFrames + outroFrames);
  const totalSeconds = totalFrames / fps;
  const pxPerFrame = timelineZoom / fps;
  const trackWidthPx = Math.max(640, Math.ceil(totalSeconds * timelineZoom) + 80);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) => {
      setHeight(Math.max(170, Math.min(360, startH + (startY - ev.clientY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const seekFromPointer = (clientX: number) => {
    const container = scrollAreaRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left + container.scrollLeft;
    const frame = Math.max(0, Math.min(totalFrames - 1, Math.round(x / pxPerFrame)));
    setCurrentFrame(frame);
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromPointer(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromPointer(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const tickStepSec = timelineZoom >= 64 ? 1 : timelineZoom >= 32 ? 2 : 5;
  const rulerTicks: number[] = [];
  for (let s = 0; s <= Math.ceil(totalSeconds); s += tickStepSec) {
    rulerTicks.push(s);
  }

  const beatFrames = timeline.bgmTrack?.beatFrames ?? [];
  const playheadLeft = currentFrame * pxPerFrame;
  const stickers = timeline.stickers ?? [];

  const tracks = [
    { key: 's1', label: 'Stickers', dot: 'bg-accent-amber' },
    { key: 'v2', label: 'B-Roll', dot: 'bg-accent-green' },
    { key: 'v1', label: 'A-Roll', dot: 'bg-accent-blue' },
    { key: 't1', label: 'Captions', dot: 'bg-ink-secondary' },
    { key: 'a1', label: 'SFX', dot: 'bg-accent-amber' },
    { key: 'a2', label: 'BGM', dot: 'bg-accent-blue/60' },
  ];

  const labelColW = embedded ? 86 : LABEL_COL_WIDTH;

  return (
    <section
      style={embedded ? undefined : { height }}
      className={`${
        embedded ? 'flex-1 h-full min-h-0' : 'shrink-0 border-t border-hairline'
      } bg-panel flex flex-col select-none relative`}
    >
      {/* Subtle Top Drag Handle (Desktop only) */}
      {!embedded ? (
        <div
          onMouseDown={startResize}
          title="Drag to resize timeline"
          className="h-1 w-full cursor-ns-resize hover:bg-accent-blue/60 transition-colors absolute top-0 left-0 z-20"
        />
      ) : null}

      {/* Apple Magnetic Timeline Header Bar */}
      <div className="h-8 px-3 lg:px-4 border-b border-hairline flex items-center justify-between text-[11px] text-ink-secondary">
        <div className="flex items-center gap-2 lg:gap-3 tabular-nums min-w-0">
          <span className="font-mono font-medium text-ink-primary shrink-0">
            {formatTimecode(currentFrame, fps)}
          </span>
          <span className="truncate text-[10px] lg:text-[11px]">
            {timeline.aRollClips.length} A · {timeline.bRollOverlays.length} B · {stickers.length} Stk ·{' '}
            {timeline.sfxEvents.length} SFX
          </span>
          {timeline.bgmTrack?.bpm ? (
            <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-accent-blue/12 text-accent-blue text-[10px] font-medium shrink-0">
              {timeline.bgmTrack.bpm} BPM
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom - 12)}
            className="h-6 w-6 rounded-md hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
          <span className="font-mono tabular-nums w-9 text-center text-[10px] text-ink-secondary">
            {Math.round((timelineZoom / 48) * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom + 12)}
            className="h-6 w-6 rounded-md hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Multi-Track Canvas */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div
          style={{ width: labelColW }}
          className="shrink-0 bg-panel border-r border-hairline flex flex-col"
        >
          <div className="h-7 border-b border-hairline px-2.5 flex items-center text-[10px] font-medium text-ink-muted">
            Tracks
          </div>
          <div className="flex-1 flex flex-col">
            {tracks.map((tr) => (
              <div
                key={tr.key}
                className="flex-1 px-2.5 border-b border-hairline/60 last:border-b-0 flex items-center gap-1.5 text-[10px] lg:text-[11px] font-medium text-ink-secondary truncate"
              >
                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${tr.dot}`} />
                <span className="truncate">{tr.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div ref={scrollAreaRef} className="flex-1 overflow-x-auto overflow-y-hidden relative bg-canvas touch-scroll">
          <div style={{ width: trackWidthPx }} className="h-full flex flex-col relative">
            {/* Touch-Friendly Timecode Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-7 border-b border-hairline bg-panel/60 relative cursor-ew-resize touch-none"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * timelineZoom }}
                  className="absolute top-0 bottom-0 border-l border-hairline pl-1.5 flex items-center text-[10px] font-mono tabular-nums text-ink-muted"
                >
                  {formatTimecode(sec * fps, fps).slice(0, 5)}
                </div>
              ))}
            </div>

            <div className="flex-1 flex flex-col relative">
              {beatFrames.map((bf, i) => (
                <div
                  key={i}
                  style={{ left: (bf + hookFrames) * pxPerFrame }}
                  className="pointer-events-none absolute top-0 bottom-0 border-l border-accent-blue/10"
                />
              ))}

              {/* Stickers */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/50 relative"
              >
                {stickers.map((st) => {
                  const isSel = selectedItem?.kind === 'sticker' && selectedItem.id === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItem({ kind: 'sticker', id: st.id });
                        setCurrentFrame(st.startFrame + hookFrames);
                      }}
                      style={{
                        left: (st.startFrame + hookFrames) * pxPerFrame,
                        width: Math.max(24, (st.endFrame - st.startFrame) * pxPerFrame),
                      }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md px-1.5 text-left text-[10px] truncate border transition-all ${
                        isSel
                          ? 'bg-accent-amber/35 border-accent-amber text-ink-primary'
                          : 'bg-accent-amber/15 border-accent-amber/35 text-ink-primary hover:bg-accent-amber/25'
                      }`}
                    >
                      {st.content}
                    </button>
                  );
                })}
              </div>

              {/* B-Roll */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/50 relative"
              >
                {timeline.bRollOverlays.map((ov) => {
                  const isSel = selectedItem?.kind === 'broll' && selectedItem.id === ov.id;
                  return (
                    <button
                      key={ov.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItem({ kind: 'broll', id: ov.id });
                        setCurrentFrame(ov.timelineStartFrame + hookFrames);
                      }}
                      style={{
                        left: (ov.timelineStartFrame + hookFrames) * pxPerFrame,
                        width: Math.max(22, ov.durationInFrames * pxPerFrame),
                      }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md px-1.5 text-left text-[10px] font-medium truncate border transition-all ${
                        isSel
                          ? 'bg-accent-green/35 border-accent-green text-ink-primary'
                          : 'bg-accent-green/15 border-accent-green/40 text-ink-primary hover:bg-accent-green/25'
                      }`}
                    >
                      {ov.layout === 'split-top' ? 'Split' : 'B-Roll'} · {ov.transitionIn?.type ?? 'cut'}
                    </button>
                  );
                })}
              </div>

              {/* A-Roll */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/50 relative"
              >
                {timeline.hookIntro && timeline.hookIntro.enabled && hookFrames > 0 ? (
                  <div
                    style={{ left: 0, width: Math.max(24, hookFrames * pxPerFrame) }}
                    className="absolute top-0.5 bottom-0.5 rounded-md px-1.5 flex items-center text-[10px] font-semibold bg-accent-amber/20 border border-accent-amber/45 text-accent-amber truncate"
                  >
                    HOOK
                  </div>
                ) : null}

                {timeline.aRollClips.map((clip, idx) => {
                  const isSel = selectedItem?.kind === 'aroll' && selectedItem.id === clip.id;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItem({ kind: 'aroll', id: clip.id });
                        setCurrentFrame(clip.timelineStartFrame + hookFrames);
                      }}
                      style={{
                        left: (clip.timelineStartFrame + hookFrames) * pxPerFrame,
                        width: Math.max(16, clip.durationInFrames * pxPerFrame - 1),
                      }}
                      title="คลิกเพื่อเปลี่ยน Transition ของซีนนี้"
                      className={`absolute top-0.5 bottom-0.5 rounded-md px-1.5 text-left text-[10px] font-medium truncate border transition-all ${
                        isSel
                          ? 'bg-accent-blue/40 border-accent-blue text-ink-primary'
                          : 'bg-accent-blue/18 border-accent-blue/40 text-ink-primary hover:bg-accent-blue/28'
                      }`}
                    >
                      A{idx + 1}
                      {clip.transitionIn && clip.transitionIn.type !== 'cut'
                        ? ` · ${clip.transitionIn.type}`
                        : ''}
                    </button>
                  );
                })}

                {timeline.outroCard && timeline.outroCard.enabled && outroFrames > 0 ? (
                  <div
                    style={{
                      left: (timeline.meta.durationInFrames + hookFrames) * pxPerFrame,
                      width: Math.max(28, outroFrames * pxPerFrame),
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded-md px-1.5 flex items-center text-[10px] font-bold bg-white/90 text-black truncate"
                  >
                    CAMT
                  </div>
                ) : null}
              </div>

              {/* Captions */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/50 relative"
              >
                {timeline.captions.map((cap) => (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentFrame(cap.startFrame + hookFrames);
                    }}
                    style={{
                      left: (cap.startFrame + hookFrames) * pxPerFrame,
                      width: Math.max(18, (cap.endFrame - cap.startFrame) * pxPerFrame - 1),
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded-md px-1.5 text-left text-[10px] truncate bg-elevated border border-hairline text-ink-primary hover:border-accent-blue/60"
                  >
                    {cap.text}
                  </button>
                ))}
              </div>

              {/* SFX */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/50 relative"
              >
                {timeline.sfxEvents.map((sfx) => {
                  const isSel = selectedItem?.kind === 'sfx' && selectedItem.id === sfx.id;
                  return (
                    <button
                      key={sfx.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItem({ kind: 'sfx', id: sfx.id });
                        setCurrentFrame(sfx.startFrame + hookFrames);
                      }}
                      style={{
                        left: (sfx.startFrame + hookFrames) * pxPerFrame,
                        width: Math.max(22, 16 * pxPerFrame),
                      }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md px-1 text-[9px] font-semibold truncate border ${
                        isSel
                          ? 'bg-accent-amber/40 border-accent-amber text-ink-primary'
                          : 'bg-accent-amber/15 border-accent-amber/40 text-accent-amber hover:bg-accent-amber/25'
                      }`}
                    >
                      SFX
                    </button>
                  );
                })}
              </div>

              {/* BGM */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 relative"
              >
                {timeline.bgmTrack ? (
                  <div
                    style={{ left: 0, width: Math.max(80, totalFrames * pxPerFrame) }}
                    className="absolute top-0.5 bottom-0.5 rounded-md px-2.5 flex items-center text-[10px] font-medium text-ink-secondary bg-elevated/80 border border-hairline truncate"
                  >
                    BGM · {timeline.bgmTrack.bpm ?? 118} BPM · Auto-Ducking
                  </div>
                ) : null}
              </div>

              {/* Apple Blue Playhead Needle */}
              <div
                style={{ left: playheadLeft }}
                className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-accent-blue z-10"
              >
                <div className="w-2.5 h-2.5 -ml-[4px] -mt-1.5 rounded-full bg-accent-blue shadow-[0_0_8px_rgba(10,132,255,0.65)]" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
