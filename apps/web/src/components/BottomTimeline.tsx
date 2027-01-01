'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { getTimelineSpan } from '@/lib/timeline-math';
import {
  formatTimecode,
  getActiveProject,
  useStudioStore,
  type SelectedTimelineItem,
} from '@/store/studio-store';
import type { TimelineJSON } from '@/types/timeline';
import { SelectionCard } from './Inspector';

const LANES = ['สติกเกอร์', 'ภาพแทรก', 'คลิปพูด', 'ซับ', 'เอฟเฟกต์', 'เพลง'];
const ZOOM_STEPS = [18, 28, 48, 72, 108, 160];
const EMPTY: TimelineJSON['aRollClips'] = [];

interface ChipProps {
  left: number;
  width: number;
  label: string;
  tint: string;
  selected?: boolean;
  onSelect: () => void;
}

const Chip: React.FC<ChipProps> = ({ left, width, label, tint, selected, onSelect }) => (
  <button
    type="button"
    onClick={onSelect}
    aria-label={label}
    style={{ left, width, backgroundColor: `rgb(${tint} / ${selected ? 0.55 : 0.28})` }}
    className={`absolute inset-y-[3px] truncate rounded-[7px] px-1.5 text-left text-[11px] font-medium text-ink-primary transition-[background-color,box-shadow] duration-150 ${
      selected ? 'shadow-[inset_0_0_0_2px_rgb(var(--text-primary)/0.85)]' : ''
    }`}
  >
    {label}
  </button>
);

/** Moves by itself, so the lanes do not re-render thirty times a second. */
const Playhead: React.FC<{ pxPerFrame: number; scroller: React.RefObject<HTMLDivElement | null> }> = ({
  pxPerFrame,
  scroller,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      const { currentFrame, isPlaying } = useStudioStore.getState();
      const x = currentFrame * pxPerFrame;
      if (ref.current) ref.current.style.transform = `translateX(${x}px)`;
      const box = scroller.current;
      if (isPlaying && box && (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth - 48)) {
        box.scrollTo({ left: Math.max(0, x - 48), behavior: 'smooth' });
      }
    };
    place();
    return useStudioStore.subscribe(place);
  }, [pxPerFrame, scroller]);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-y-0 left-0 z-20 w-0">
      <div className="absolute inset-y-0 -left-px w-[2px] bg-accent-red" />
      <div className="absolute -left-[6px] top-[14px] h-3 w-3 rounded-full bg-accent-red" />
    </div>
  );
};

const Now: React.FC<{ fps: number }> = ({ fps }) => (
  <span className="font-mono text-[12px] tabular-nums">{formatTimecode(useStudioStore((s) => s.currentFrame), fps)}</span>
);

export const BottomTimeline: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const timeline = useStudioStore((s) => getActiveProject(s)?.timeline ?? null);
  const zoom = useStudioStore((s) => s.timelineZoom);
  const selected = useStudioStore((s) => s.selectedItem);
  const { setCurrentFrame, setTimelineZoom, setSelectedItem, setIsPlaying } = useStudioStore.getState();
  const [height, setHeight] = useState(232);
  const scroller = useRef<HTMLDivElement>(null);

  const span = timeline
    ? getTimelineSpan(timeline)
    : { fps: 30, hookFrames: 0, bodyFrames: 0, outroFrames: 0, totalFrames: 300, outroStart: 300 };
  const { fps, hookFrames, outroFrames, totalFrames, outroStart } = span;
  const px = zoom / fps;
  const width = Math.ceil(totalFrames * px) + 80;
  const at = (f: number) => (f + hookFrames) * px;
  const step = zoom >= 64 ? 1 : zoom >= 32 ? 2 : 5;
  const ticks = Array.from({ length: Math.floor(width / zoom / step) + 1 }, (_, i) => i * step);

  const isSel = (kind: SelectedTimelineItem['kind'], id: string) => selected?.kind === kind && selected.id === id;
  const select = (kind: SelectedTimelineItem['kind'], id: string, frame: number) => {
    setIsPlaying(false);
    setSelectedItem({ kind, id });
    setCurrentFrame(frame + hookFrames);
  };

  const seek = (clientX: number) => {
    const box = scroller.current;
    if (box) setCurrentFrame((clientX - box.getBoundingClientRect().left + box.scrollLeft) / px);
  };
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!timeline) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPlaying(false);
    seek(e.clientX);
  };
  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    const startY = e.clientY;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setHeight(Math.max(200, Math.min(400, height + startY - ev.clientY)));
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('lostpointercapture', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', end);
  };
  const zoomBy = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOM_STEPS.find((z) => z > zoom) : [...ZOOM_STEPS].reverse().find((z) => z < zoom);
    if (next) setTimelineZoom(next);
  };

  return (
    <section
      aria-label="ไทม์ไลน์"
      style={isMobile ? undefined : { height }}
      className={`relative flex select-none flex-col bg-panel ${isMobile ? 'min-h-0 flex-1' : 'shrink-0 border-t border-hairline'}`}
    >
      {!isMobile ? (
        <div
          onPointerDown={resize}
          role="separator"
          aria-orientation="horizontal"
          aria-label="ลากเพื่อปรับความสูงไทม์ไลน์"
          className="absolute inset-x-0 -top-1 z-30 h-2 cursor-ns-resize touch-none"
        />
      ) : null}

      {isMobile ? <SelectionCard /> : null}

      <div className="flex h-10 shrink-0 items-center justify-between border-b border-hairline pl-4 pr-2">
        <Now fps={fps} />
        <div className="flex items-center">
          <button type="button" onClick={() => zoomBy(-1)} disabled={zoom <= ZOOM_STEPS[0]} aria-label="ย่อไทม์ไลน์" className="btn-icon h-8 w-8 max-lg:h-10 max-lg:w-10">
            <Minus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => zoomBy(1)} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} aria-label="ขยายไทม์ไลน์" className="btn-icon h-8 w-8 max-lg:h-10 max-lg:w-10">
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex w-[78px] shrink-0 flex-col border-r border-hairline lg:w-[96px]">
          <div className="h-7 shrink-0 border-b border-hairline" />
          {LANES.map((l) => (
            <div key={l} className="flex min-h-0 flex-1 items-center border-b border-hairline pl-3 text-[11px] text-ink-secondary last:border-b-0 lg:pl-4 lg:text-[12px]">
              {l}
            </div>
          ))}
        </div>

        <div ref={scroller} className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain bg-canvas">
          <div style={{ width }} className="relative flex h-full min-w-full flex-col">
            <div
              onPointerDown={scrub}
              onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && seek(e.clientX)}
              className="relative h-7 shrink-0 cursor-ew-resize touch-none border-b border-hairline"
            >
              {ticks.map((t) => (
                <span
                  key={t}
                  style={{ left: t * zoom }}
                  className="absolute inset-y-0 flex items-center border-l border-hairline pl-1.5 font-mono text-[11px] tabular-nums text-ink-muted"
                >
                  {Math.floor(t / 60)}:{String(t % 60).padStart(2, '0')}
                </span>
              ))}
            </div>

            {[0, 1, 2, 3, 4, 5].map((lane) => (
              <div
                key={lane}
                onClick={(e) => e.target === e.currentTarget && timeline && seek(e.clientX)}
                className="relative min-h-0 flex-1 border-b border-hairline last:border-b-0"
              >
                {timeline && lane === 0
                  ? (timeline.stickers ?? []).map((s) => (
                      <Chip key={s.id} left={at(s.startFrame)} width={Math.max(26, (s.endFrame - s.startFrame) * px)} label={s.content} tint="255 159 10" selected={isSel('sticker', s.id)} onSelect={() => select('sticker', s.id, s.startFrame + 8)} />
                    ))
                  : null}
                {timeline && lane === 1
                  ? timeline.bRollOverlays.map((b) => (
                      <Chip key={b.id} left={at(b.timelineStartFrame)} width={Math.max(22, b.durationInFrames * px)} label={b.layout === 'split-top' ? 'ครึ่งบน' : 'เต็มจอ'} tint="48 209 88" selected={isSel('broll', b.id)} onSelect={() => select('broll', b.id, b.timelineStartFrame)} />
                    ))
                  : null}
                {lane === 2
                  ? (timeline?.aRollClips ?? EMPTY).map((c, i) => (
                      <Chip key={c.id} left={at(c.timelineStartFrame)} width={Math.max(10, c.durationInFrames * px - 1)} label={String(i + 1)} tint="10 132 255" selected={isSel('aroll', c.id)} onSelect={() => select('aroll', c.id, c.timelineStartFrame)} />
                    ))
                  : null}
                {lane === 2 && hookFrames > 0 ? (
                  <div style={{ left: 0, width: hookFrames * px - 1 }} className="absolute inset-y-[3px] flex items-center truncate rounded-[7px] bg-accent-amber/36 px-1.5 text-[11px] font-medium">
                    เปิดคลิป
                  </div>
                ) : null}
                {lane === 2 && timeline && outroFrames > 0 ? (
                  <div style={{ left: outroStart * px, width: outroFrames * px }} className="absolute inset-y-[3px] flex items-center truncate rounded-[7px] bg-white px-1.5 text-[11px] font-semibold text-black shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]">
                    CAMT
                  </div>
                ) : null}
                {timeline && lane === 3
                  ? timeline.captions.map((c) => (
                      <Chip key={c.id} left={at(c.startFrame)} width={Math.max(14, (c.endFrame - c.startFrame) * px - 1)} label={c.text} tint="142 142 147" onSelect={() => select('caption', c.id, c.startFrame)} selected={isSel('caption', c.id)} />
                    ))
                  : null}
                {timeline && lane === 4
                  ? timeline.sfxEvents.map((s) => (
                      <Chip key={s.id} left={at(s.startFrame)} width={Math.max(18, 12 * px)} label="♪" tint="191 90 242" selected={isSel('sfx', s.id)} onSelect={() => select('sfx', s.id, s.startFrame)} />
                    ))
                  : null}
                {timeline?.bgmTrack && lane === 5 ? (
                  <div style={{ left: 0, width: totalFrames * px }} className="absolute inset-y-[3px] flex items-center truncate rounded-[7px] bg-fill/24 px-2 text-[11px] text-ink-secondary">
                    เบาลงเองตอนมีคนพูด
                  </div>
                ) : null}
              </div>
            ))}
            {timeline ? <Playhead pxPerFrame={px} scroller={scroller} /> : null}
          </div>
        </div>
      </div>
    </section>
  );
};
