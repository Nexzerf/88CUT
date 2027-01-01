'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import { createEmptyTimeline } from '@/types/timeline';

const LABEL_COL_WIDTH = 122;

export const BottomTimeline: React.FC = () => {
  const activeProject = useStudioStore(getActiveProject);
  const currentFrame = useStudioStore((s) => s.currentFrame);
  const timelineZoom = useStudioStore((s) => s.timelineZoom);
  const selectedItem = useStudioStore((s) => s.selectedItem);

  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const setTimelineZoom = useStudioStore((s) => s.setTimelineZoom);
  const setSelectedItem = useStudioStore((s) => s.setSelectedItem);

  const [height, setHeight] = useState(210);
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
  const trackWidthPx = Math.max(760, Math.ceil(totalSeconds * timelineZoom) + 80);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(165, Math.min(360, startH + (startY - ev.clientY)));
      setHeight(next);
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

  const handleRulerMouseDown = (e: React.MouseEvent) => {
    seekFromPointer(e.clientX);
    const onMove = (ev: MouseEvent) => seekFromPointer(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
    { key: 's1', label: 'S1 · Stickers' },
    { key: 'v2', label: 'V2 · B-Roll' },
    { key: 'v1', label: 'V1 · A-Roll' },
    { key: 't1', label: 'T1 · Captions' },
    { key: 'a1', label: 'A1 · SFX' },
    { key: 'a2', label: 'A2 · BGM' },
  ];

  return (
    <section
      style={{ height }}
      className="shrink-0 bg-panel border-t border-hairline flex flex-col select-none relative"
    >
      <div
        onMouseDown={startResize}
        title="Drag to resize timeline"
        className="h-1 w-full cursor-ns-resize hover:bg-accent-blue/60 transition-colors absolute top-0 left-0 z-20"
      />

      {/* Timeline Mini Toolbar */}
      <div className="h-7 px-3 border-b border-hairline flex items-center justify-between text-[11px] text-ink-secondary">
        <div className="flex items-center gap-3 tabular-nums">
          <span className="font-mono text-ink-primary">{formatTimecode(currentFrame, fps)}</span>
          <span>
            {timeline.aRollClips.length} A-Roll · {timeline.bRollOverlays.length} B-Roll ·{' '}
            {stickers.length} Stickers · {timeline.sfxEvents.length} SFX
          </span>
          {timeline.bgmTrack?.bpm ? (
            <span className="text-accent-blue">{timeline.bgmTrack.bpm} BPM</span>
          ) : null}
          {timeline.meta.bgRemoval?.enabled ? (
            <span className="text-accent-green">AI BG Cut ON</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom - 12)}
            className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <span className="font-mono tabular-nums w-10 text-center text-[10px]">
            {Math.round((timelineZoom / 48) * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom + 12)}
            className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Track Labels + Multi-Track Grid */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div
          style={{ width: LABEL_COL_WIDTH }}
          className="shrink-0 bg-panel border-r border-hairline flex flex-col"
        >
          <div className="h-5 border-b border-hairline px-2.5 flex items-center text-[10px] font-medium uppercase tracking-wider text-ink-muted">
            Tracks
          </div>
          <div className="flex-1 flex flex-col">
            {tracks.map((tr) => (
              <div
                key={tr.key}
                className="flex-1 px-2.5 border-b border-hairline/60 last:border-b-0 flex items-center text-[10px] font-medium text-ink-secondary truncate"
              >
                {tr.label}
              </div>
            ))}
          </div>
        </div>

        <div ref={scrollAreaRef} className="flex-1 overflow-x-auto overflow-y-hidden relative bg-canvas">
          <div style={{ width: trackWidthPx }} className="h-full flex flex-col relative">
            {/* Ruler */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-5 border-b border-hairline bg-panel/70 relative cursor-ew-resize"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * timelineZoom }}
                  className="absolute top-0 bottom-0 border-l border-hairline pl-1 flex items-center text-[10px] font-mono tabular-nums text-ink-muted"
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
                  className="pointer-events-none absolute top-0 bottom-0 border-l border-accent-blue/15"
                />
              ))}

              {/* S1: Stickers */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/60 relative"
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
                        width: Math.max(22, (st.endFrame - st.startFrame) * pxPerFrame),
                      }}
                      className={`absolute top-0.5 bottom-0.5 rounded px-1 text-left text-[10px] truncate border ${
                        isSel
                          ? 'bg-accent-amber/35 border-accent-amber text-ink-primary'
                          : 'bg-accent-amber/15 border-accent-amber/40 text-ink-primary hover:bg-accent-amber/25'
                      }`}
                    >
                      {st.content}
                    </button>
                  );
                })}
              </div>

              {/* V2: B-Roll */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/60 relative"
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
                        width: Math.max(20, ov.durationInFrames * pxPerFrame),
                      }}
                      className={`absolute top-0.5 bottom-0.5 rounded px-1.5 text-left text-[10px] truncate border ${
                        isSel
                          ? 'bg-accent-green/35 border-accent-green text-ink-primary'
                          : 'bg-accent-green/15 border-accent-green/45 text-ink-primary hover:bg-accent-green/25'
                      }`}
                    >
                      {ov.layout === 'split-top' ? 'Split' : 'B-Roll'} · {ov.transitionIn?.type ?? 'cut'}
                    </button>
                  );
                })}
              </div>

              {/* V1: A-Roll (Clickable for Per-Clip Transition!) */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/60 relative"
              >
                {timeline.hookIntro && timeline.hookIntro.enabled && hookFrames > 0 ? (
                  <div
                    style={{ left: 0, width: Math.max(20, hookFrames * pxPerFrame) }}
                    className="absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center text-[10px] font-medium bg-accent-amber/20 border border-accent-amber/50 text-accent-amber truncate"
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
                        width: Math.max(14, clip.durationInFrames * pxPerFrame - 1),
                      }}
                      title="คลิกเพื่อเปลี่ยน Transition ของซีนนี้"
                      className={`absolute top-0.5 bottom-0.5 rounded px-1.5 text-left text-[10px] truncate border ${
                        isSel
                          ? 'bg-accent-blue/35 border-accent-blue text-ink-primary'
                          : 'bg-accent-blue/15 border-accent-blue/40 text-ink-primary hover:bg-accent-blue/25'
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
                      width: Math.max(26, outroFrames * pxPerFrame),
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center text-[10px] font-semibold bg-white/90 border border-white text-black truncate"
                  >
                    CAMT
                  </div>
                ) : null}
              </div>

              {/* T1: Captions */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/60 relative"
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
                      width: Math.max(16, (cap.endFrame - cap.startFrame) * pxPerFrame - 1),
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded px-1.5 text-left text-[10px] truncate bg-elevated border border-hairline text-ink-primary hover:border-accent-blue/60"
                  >
                    {cap.text}
                  </button>
                ))}
              </div>

              {/* A1: SFX */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 border-b border-hairline/60 relative"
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
                      className={`absolute top-0.5 bottom-0.5 rounded px-1 text-[9px] font-medium truncate border ${
                        isSel
                          ? 'bg-accent-amber/40 border-accent-amber text-ink-primary'
                          : 'bg-accent-amber/15 border-accent-amber/45 text-accent-amber hover:bg-accent-amber/25'
                      }`}
                    >
                      SFX
                    </button>
                  );
                })}
              </div>

              {/* A2: BGM */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) seekFromPointer(e.clientX);
                }}
                className="flex-1 relative"
              >
                {timeline.bgmTrack ? (
                  <div
                    style={{ left: 0, width: Math.max(60, totalFrames * pxPerFrame) }}
                    className="absolute top-0.5 bottom-0.5 rounded px-2 flex items-center text-[10px] text-ink-secondary bg-elevated/80 border border-hairline truncate"
                  >
                    BGM · {timeline.bgmTrack.bpm ?? 118} BPM · Auto-Ducking ON
                  </div>
                ) : null}
              </div>

              {/* Playhead */}
              <div
                style={{ left: playheadLeft }}
                className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-accent-blue z-10"
              >
                <div className="w-2.5 h-2.5 -ml-[4px] -mt-1.5 rounded-sm bg-accent-blue" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
