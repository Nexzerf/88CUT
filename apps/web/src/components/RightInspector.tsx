'use client';

import React, { useState } from 'react';
import {
  Check,
  Eraser,
  Film,
  Mic,
  Music,
  Palette,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Volume2,
} from 'lucide-react';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import type { CaptionPreset } from '@/types/timeline';

export const RightInspector: React.FC = () => {
  const rightTab = useStudioStore((s) => s.rightTab);
  const activeProject = useStudioStore(getActiveProject);
  const assets = useStudioStore((s) => s.assets);
  const currentFrame = useStudioStore((s) => s.currentFrame);
  const selectedItem = useStudioStore((s) => s.selectedItem);

  const setRightTab = useStudioStore((s) => s.setRightTab);
  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const setSelectedItem = useStudioStore((s) => s.setSelectedItem);
  const mutateTimeline = useStudioStore((s) => s.mutateTimeline);

  const [editingWordKey, setEditingWordKey] = useState<string | null>(null);
  const [wordDraft, setWordDraft] = useState('');

  const timeline = activeProject?.timeline ?? null;
  const fps = timeline?.meta.fps ?? 30;
  const hookOffset =
    timeline?.hookIntro && timeline.hookIntro.enabled
      ? Math.max(
          15,
          Math.round((timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec) * fps),
        )
      : 0;
  const timelineFrame = currentFrame - hookOffset;

  const lutAssets = assets.filter((a) => a.type === 'lut');
  const bgmAssets = assets.filter((a) => a.type === 'bgm');
  const sfxAssets = assets.filter((a) => a.type === 'sfx');
  const fontAssets = assets.filter((a) => a.type === 'font');

  const fillerCount =
    timeline?.captions.reduce(
      (acc, seg) => acc + seg.words.filter((w) => w.isFiller).length,
      0,
    ) ?? 0;
  const retakeCount = timeline?.captions.filter((c) => c.isRetake).length ?? 0;

  function trimAllFillers() {
    mutateTimeline((tl) => ({
      ...tl,
      captions: tl.captions.map((seg) => {
        const words = seg.words.filter((w) => !w.isFiller);
        return {
          ...seg,
          words,
          text: words.map((w) => w.word).join(' '),
        };
      }),
    }));
  }

  function keepLastTakeOnly() {
    mutateTimeline((tl) => ({
      ...tl,
      captions: tl.captions.filter((seg) => !seg.isRetake),
    }));
  }

  function commitWordEdit(segId: string, wordIdx: number) {
    const trimmed = wordDraft.trim();
    setEditingWordKey(null);
    mutateTimeline((tl) => ({
      ...tl,
      captions: tl.captions.map((seg) => {
        if (seg.id !== segId) return seg;
        const nextWords = trimmed
          ? seg.words.map((w, idx) => (idx === wordIdx ? { ...w, word: trimmed } : w))
          : seg.words.filter((_, idx) => idx !== wordIdx);
        return {
          ...seg,
          words: nextWords,
          text: nextWords.map((w) => w.word).join(' '),
        };
      }),
    }));
  }

  function toggleWordHighlight(segId: string, wordIdx: number) {
    mutateTimeline((tl) => ({
      ...tl,
      captions: tl.captions.map((seg) => {
        if (seg.id !== segId) return seg;
        return {
          ...seg,
          words: seg.words.map((w, idx) =>
            idx === wordIdx ? { ...w, isHighlight: !w.isHighlight } : w,
          ),
        };
      }),
    }));
  }

  // Selected B-Roll or SFX contextual quick-editor
  const selectedBRoll =
    selectedItem?.kind === 'broll'
      ? timeline?.bRollOverlays.find((b) => b.id === selectedItem.id) ?? null
      : null;
  const selectedSfx =
    selectedItem?.kind === 'sfx'
      ? timeline?.sfxEvents.find((s) => s.id === selectedItem.id) ?? null
      : null;

  return (
    <aside className="w-[310px] shrink-0 bg-panel border-l border-hairline flex flex-col min-h-0 select-none">
      {/* Segmented Tabs */}
      <div className="h-10 px-2.5 border-b border-hairline flex items-center">
        <div className="w-full grid grid-cols-2 rounded-md bg-elevated border border-hairline p-0.5">
          {(
            [
              ['captions', 'Captions'],
              ['director', 'Director'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setRightTab(k)}
              className={`py-0.5 text-[11px] font-medium rounded transition-colors ${
                rightTab === k
                  ? 'bg-hover text-ink-primary'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Contextual Selection Banner (when user clicks a B-Roll or SFX block on timeline) */}
      {selectedBRoll ? (
        <div className="p-2.5 bg-elevated border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-green flex items-center gap-1">
              <Film className="w-3.5 h-3.5" strokeWidth={1.5} /> Selected B-Roll
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[10px] text-ink-muted hover:text-ink-primary"
            >
              Close
            </button>
          </div>
          <div className="text-[11px] text-ink-secondary truncate">{selectedBRoll.matchReason || 'B-Roll Clip'}</div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.map((b) =>
                    b.id === selectedBRoll.id
                      ? { ...b, layout: b.layout === 'split-top' ? 'fullscreen' : 'split-top' }
                      : b,
                  ),
                }))
              }
              className="h-6 px-2 rounded bg-panel border border-hairline text-[10px] text-ink-primary hover:bg-hover"
            >
              {selectedBRoll.layout === 'split-top' ? 'Split-Top' : 'Full'}
            </button>
            <button
              type="button"
              onClick={() =>
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.map((b) =>
                    b.id === selectedBRoll.id
                      ? { ...b, timelineStartFrame: Math.max(0, b.timelineStartFrame - 5) }
                      : b,
                  ),
                }))
              }
              className="flex-1 h-6 rounded bg-panel border border-hairline text-[11px] tabular-nums hover:bg-hover"
            >
              −5f
            </button>
            <button
              type="button"
              onClick={() =>
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.map((b) =>
                    b.id === selectedBRoll.id
                      ? { ...b, timelineStartFrame: b.timelineStartFrame + 5 }
                      : b,
                  ),
                }))
              }
              className="flex-1 h-6 rounded bg-panel border border-hairline text-[11px] tabular-nums hover:bg-hover"
            >
              +5f
            </button>
            <button
              type="button"
              onClick={() => {
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.filter((b) => b.id !== selectedBRoll.id),
                }));
                setSelectedItem(null);
              }}
              className="h-6 px-2 rounded bg-accent-red/15 text-accent-red text-[11px] flex items-center gap-1 hover:bg-accent-red/25"
            >
              <Trash2 className="w-3 h-3" strokeWidth={1.5} /> Delete
            </button>
          </div>
        </div>
      ) : null}

      {selectedSfx ? (
        <div className="p-2.5 bg-elevated border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-amber flex items-center gap-1">
              <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Selected SFX
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[10px] text-ink-muted hover:text-ink-primary"
            >
              Close
            </button>
          </div>
          {sfxAssets.length > 0 ? (
            <select
              value={selectedSfx.assetId}
              onChange={(e) => {
                const chosen = sfxAssets.find((a) => a.id === e.target.value);
                if (!chosen) return;
                mutateTimeline((tl) => ({
                  ...tl,
                  sfxEvents: tl.sfxEvents.map((s) =>
                    s.id === selectedSfx.id ? { ...s, assetId: chosen.id, src: chosen.url } : s,
                  ),
                }));
              }}
              className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
            >
              {sfxAssets.map((a) => (
                <option key={a.id} value={a.id} className="bg-panel">
                  {a.name}
                </option>
              ))}
            </select>
          ) : null}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                mutateTimeline((tl) => ({
                  ...tl,
                  sfxEvents: tl.sfxEvents.map((s) =>
                    s.id === selectedSfx.id ? { ...s, startFrame: Math.max(0, s.startFrame - 3) } : s,
                  ),
                }))
              }
              className="flex-1 h-6 rounded bg-panel border border-hairline text-[11px] tabular-nums hover:bg-hover"
            >
              −3f
            </button>
            <button
              type="button"
              onClick={() =>
                mutateTimeline((tl) => ({
                  ...tl,
                  sfxEvents: tl.sfxEvents.map((s) =>
                    s.id === selectedSfx.id ? { ...s, startFrame: s.startFrame + 3 } : s,
                  ),
                }))
              }
              className="flex-1 h-6 rounded bg-panel border border-hairline text-[11px] tabular-nums hover:bg-hover"
            >
              +3f
            </button>
            <button
              type="button"
              onClick={() => {
                mutateTimeline((tl) => ({
                  ...tl,
                  sfxEvents: tl.sfxEvents.filter((s) => s.id !== selectedSfx.id),
                }));
                setSelectedItem(null);
              }}
              className="h-6 px-2 rounded bg-accent-red/15 text-accent-red text-[11px] flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" strokeWidth={1.5} /> Delete
            </button>
          </div>
        </div>
      ) : null}

      {/* Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* CAPTIONS TAB */}
        {rightTab === 'captions' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={trimAllFillers}
                disabled={fillerCount === 0}
                className="h-7 px-2 rounded bg-elevated hover:bg-hover border border-hairline disabled:opacity-40 text-[11px] font-medium text-ink-primary flex items-center justify-center gap-1 transition-colors"
              >
                <Eraser className="w-3.5 h-3.5 text-accent-amber" strokeWidth={1.5} />
                <span className="tabular-nums">Trim Fillers ({fillerCount})</span>
              </button>
              <button
                type="button"
                onClick={keepLastTakeOnly}
                disabled={retakeCount === 0}
                className="h-7 px-2 rounded bg-elevated hover:bg-hover border border-hairline disabled:opacity-40 text-[11px] font-medium text-ink-primary flex items-center justify-center gap-1 transition-colors"
              >
                <Scissors className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
                <span className="tabular-nums">Last Take ({retakeCount})</span>
              </button>
            </div>

            <div className="text-[10px] text-ink-muted">
              Click word to seek · Double-click to fix Thai typo · Right-click to toggle highlight
            </div>

            <div className="space-y-2">
              {(timeline?.captions ?? []).map((seg) => {
                const isActiveSeg =
                  timelineFrame >= seg.startFrame && timelineFrame <= seg.endFrame;
                return (
                  <div
                    key={seg.id}
                    className={`rounded-lg p-2.5 border transition-colors ${
                      seg.isRetake
                        ? 'bg-accent-amber/5 border-accent-amber/30 opacity-75'
                        : isActiveSeg
                          ? 'bg-accent-blue/10 border-accent-blue/45'
                          : 'bg-elevated border-hairline'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentFrame(seg.startFrame + hookOffset)}
                        className="font-mono text-[10px] tabular-nums text-ink-muted hover:text-accent-blue"
                      >
                        {formatTimecode(seg.startFrame, fps)} – {formatTimecode(seg.endFrame, fps)}
                      </button>
                      {seg.isRetake ? (
                        <span className="px-1.5 py-0.5 rounded bg-accent-amber/20 text-accent-amber text-[9px] font-semibold uppercase">
                          Retake
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {seg.words.map((w, idx) => {
                        const key = `${seg.id}:${idx}`;
                        const isWordActive =
                          timelineFrame >= w.startFrame && timelineFrame <= w.endFrame;
                        if (editingWordKey === key) {
                          return (
                            <input
                              key={key}
                              autoFocus
                              value={wordDraft}
                              onChange={(e) => setWordDraft(e.target.value)}
                              onBlur={() => commitWordEdit(seg.id, idx)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitWordEdit(seg.id, idx);
                                if (e.key === 'Escape') setEditingWordKey(null);
                              }}
                              className="h-6 px-1.5 w-24 rounded bg-panel border border-accent-blue text-[12px] text-ink-primary outline-none"
                            />
                          );
                        }
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setCurrentFrame(w.startFrame + hookOffset)}
                            onDoubleClick={() => {
                              setEditingWordKey(key);
                              setWordDraft(w.word);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              toggleWordHighlight(seg.id, idx);
                            }}
                            className={`px-1.5 py-0.5 rounded text-[12px] leading-snug transition-colors ${
                              isWordActive
                                ? 'bg-accent-blue text-white font-medium'
                                : w.isFiller
                                  ? 'bg-accent-amber/20 text-accent-amber border border-accent-amber/30'
                                  : w.isHighlight
                                    ? 'bg-hover text-ink-primary underline decoration-accent-blue decoration-2'
                                    : 'hover:bg-hover text-ink-primary'
                            }`}
                          >
                            {w.word}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {(!timeline || timeline.captions.length === 0) && (
                <div className="text-center py-8 text-[11px] text-ink-muted">
                  Run Auto-Edit to generate synced Thai word-level captions.
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* DIRECTOR TAB */}
        {rightTab === 'director' && timeline ? (
          <div className="space-y-4">
            {/* Cold-Open Hook */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary">Cold-Open Hook</span>
                <button
                  type="button"
                  disabled={!timeline.hookIntro}
                  onClick={() =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      hookIntro: tl.hookIntro
                        ? { ...tl.hookIntro, enabled: !tl.hookIntro.enabled }
                        : null,
                    }))
                  }
                  className={`h-5 w-9 rounded-full transition-colors p-0.5 disabled:opacity-40 ${
                    timeline.hookIntro?.enabled ? 'bg-accent-blue' : 'bg-panel border border-hairline'
                  }`}
                >
                  <div
                    className={`h-4 w-4 rounded-full bg-white transition-transform ${
                      timeline.hookIntro?.enabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {timeline.hookIntro ? (
                <input
                  type="text"
                  value={timeline.hookIntro.hookText}
                  onChange={(e) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      hookIntro: tl.hookIntro ? { ...tl.hookIntro, hookText: e.target.value } : null,
                    }))
                  }
                  placeholder="Hook overlay text..."
                  className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none focus:border-accent-blue"
                />
              ) : (
                <div className="text-[11px] text-ink-muted">
                  Auto-detected on clips longer than 8s.
                </div>
              )}
            </div>

            {/* Audio Mastering & BGM Ducking */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
                  Voice Polish (Denoise + Loudnorm)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: { ...tl.meta, vocalPolish: !tl.meta.vocalPolish },
                    }))
                  }
                  className={`h-5 w-9 rounded-full transition-colors p-0.5 ${
                    timeline.meta.vocalPolish ? 'bg-accent-blue' : 'bg-panel border border-hairline'
                  }`}
                >
                  <div
                    className={`h-4 w-4 rounded-full bg-white transition-transform ${
                      timeline.meta.vocalPolish ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary flex items-center gap-1">
                  <Music className="w-3 h-3" strokeWidth={1.5} /> BGM Track
                </label>
                <select
                  value={timeline.bgmTrack?.assetId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) {
                      mutateTimeline((tl) => ({ ...tl, bgmTrack: null }));
                      return;
                    }
                    const found = bgmAssets.find((a) => a.id === id);
                    if (!found) return;
                    mutateTimeline((tl) => ({
                      ...tl,
                      bgmTrack: {
                        assetId: found.id,
                        src: found.url,
                        volume: tl.bgmTrack?.volume ?? 0.14,
                        duckedVolume: tl.bgmTrack?.duckedVolume ?? 0.05,
                        bpm: found.bpm,
                        beatFrames: (found.beatTimesSec ?? []).map((t) => Math.round(t * fps)),
                        duckingWindows: tl.bgmTrack?.duckingWindows ?? [],
                      },
                    }));
                  }}
                  className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none"
                >
                  <option value="" className="bg-panel">
                    None
                  </option>
                  {bgmAssets.map((b) => (
                    <option key={b.id} value={b.id} className="bg-panel">
                      {b.name} {b.bpm ? `(${b.bpm} BPM)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {timeline.bgmTrack ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-ink-secondary">BGM Ducking Level</span>
                    <span className="font-mono tabular-nums text-ink-primary">
                      {Math.round((timeline.bgmTrack.duckedVolume ?? 0.05) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={Math.round((timeline.bgmTrack.duckedVolume ?? 0.05) * 100)}
                    onChange={(e) => {
                      const val = Number(e.target.value) / 100;
                      mutateTimeline((tl) => ({
                        ...tl,
                        bgmTrack: tl.bgmTrack ? { ...tl.bgmTrack, duckedVolume: val } : null,
                      }));
                    }}
                    className="w-full accent-accent-blue"
                  />
                </div>
              ) : null}
            </div>

            {/* Color LUT */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.5} />
                Color LUT (.cube)
              </div>
              <select
                value={timeline.meta.lutPath ?? ''}
                onChange={(e) =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    meta: { ...tl.meta, lutPath: e.target.value || null },
                  }))
                }
                className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none"
              >
                <option value="" className="bg-panel">
                  None (Original Color)
                </option>
                {lutAssets.map((l) => (
                  <option key={l.id} value={l.filePath} className="bg-panel">
                    {l.name}
                  </option>
                ))}
              </select>
              {timeline.meta.lutPath ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-ink-secondary">LUT Intensity</span>
                    <span className="font-mono tabular-nums text-ink-primary">
                      {Math.round((timeline.meta.lutIntensity ?? 0.75) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((timeline.meta.lutIntensity ?? 0.75) * 100)}
                    onChange={(e) =>
                      mutateTimeline((tl) => ({
                        ...tl,
                        meta: { ...tl.meta, lutIntensity: Number(e.target.value) / 100 },
                      }))
                    }
                    className="w-full accent-accent-blue"
                  />
                </div>
              ) : null}
            </div>

            {/* CAMT End-Card Outro */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 flex items-center justify-between">
              <div>
                <div className="text-[12px] font-medium text-ink-primary">CAMT End-Card Outro</div>
                <div className="text-[10px] text-ink-muted">Official 1.5s white CAMT logo card</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    outroCard: {
                      enabled: !(tl.outroCard?.enabled ?? false),
                      durationFrames: tl.outroCard?.durationFrames ?? 45,
                      imageSrc: tl.outroCard?.imageSrc ?? '/brand/camt-outro.png',
                    },
                  }))
                }
                className={`h-5 w-9 rounded-full transition-colors p-0.5 ${
                  timeline.outroCard?.enabled ? 'bg-accent-blue' : 'bg-panel border border-hairline'
                }`}
              >
                <div
                  className={`h-4 w-4 rounded-full bg-white transition-transform ${
                    timeline.outroCard?.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Caption Appearance */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2.5">
              <div className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                Caption Styling
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['camt-brand', 'CAMT Brand'],
                    ['pop-highlight', 'Pop Highlight'],
                    ['minimal-box', 'Minimal Box'],
                    ['bold-stroke', 'Bold Stroke'],
                    ['kinetic-word', 'Kinetic Word'],
                  ] as Array<[CaptionPreset, string]>
                ).map(([preset, label]) => {
                  const active = (timeline.meta.captionStyle?.preset ?? 'camt-brand') === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        mutateTimeline((tl) => ({
                          ...tl,
                          meta: {
                            ...tl.meta,
                            captionStyle: {
                              preset,
                              fontFamily: tl.meta.captionStyle?.fontFamily ?? 'LINE Seed Sans TH',
                              headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
                              fontSize: tl.meta.captionStyle?.fontSize ?? 54,
                              primaryColor: '#FFFFFF',
                              highlightColor: preset === 'camt-brand' ? '#6D28D9' : '#FFD60A',
                              strokeColor: preset === 'camt-brand' ? '#EA580C' : '#0A0A0C',
                              positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 75,
                              maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
                            },
                          },
                        }))
                      }
                      className={`h-7 px-2 rounded border text-[11px] flex items-center justify-between transition-colors ${
                        active
                          ? 'bg-accent-blue/15 border-accent-blue/50 text-accent-blue font-medium'
                          : 'bg-panel border-hairline text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      <span>{label}</span>
                      {active ? <Check className="w-3 h-3" strokeWidth={1.5} /> : null}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Subtitle Font</label>
                <select
                  value={timeline.meta.captionStyle?.fontFamily ?? 'LINE Seed Sans TH'}
                  onChange={(e) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: {
                        ...tl.meta,
                        captionStyle: {
                          preset: tl.meta.captionStyle?.preset ?? 'pop-highlight',
                          fontFamily: e.target.value,
                          headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
                          fontSize: tl.meta.captionStyle?.fontSize ?? 56,
                          primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
                          highlightColor: tl.meta.captionStyle?.highlightColor ?? '#FFD60A',
                          strokeColor: tl.meta.captionStyle?.strokeColor ?? '#0A0A0C',
                          positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 74,
                          maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
                        },
                      },
                    }))
                  }
                  className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none"
                >
                  <option value="LINE Seed Sans TH" className="bg-panel">
                    LINE Seed Sans TH (Bundled)
                  </option>
                  <option value="CMU" className="bg-panel">
                    CMU Font (Official Bundled)
                  </option>
                  <option value="IBM Plex Sans Thai" className="bg-panel">
                    IBM Plex Sans Thai
                  </option>
                  {fontAssets.map((f) => (
                    <option key={f.id} value={f.name} className="bg-panel">
                      {f.name} (Vault)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Headline / Pop-Text Font</label>
                <select
                  value={timeline.meta.captionStyle?.headlineFontFamily ?? 'CMU'}
                  onChange={(e) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: {
                        ...tl.meta,
                        captionStyle: {
                          preset: tl.meta.captionStyle?.preset ?? 'pop-highlight',
                          fontFamily: tl.meta.captionStyle?.fontFamily ?? 'LINE Seed Sans TH',
                          headlineFontFamily: e.target.value,
                          fontSize: tl.meta.captionStyle?.fontSize ?? 56,
                          primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
                          highlightColor: tl.meta.captionStyle?.highlightColor ?? '#FFD60A',
                          strokeColor: tl.meta.captionStyle?.strokeColor ?? '#0A0A0C',
                          positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 74,
                          maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
                        },
                      },
                    }))
                  }
                  className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none"
                >
                  <option value="CMU" className="bg-panel">
                    CMU Font (Official Bundled)
                  </option>
                  <option value="LINE Seed Sans TH" className="bg-panel">
                    LINE Seed Sans TH (Bundled)
                  </option>
                  <option value="IBM Plex Sans Thai" className="bg-panel">
                    IBM Plex Sans Thai
                  </option>
                  {fontAssets.map((f) => (
                    <option key={f.id} value={f.name} className="bg-panel">
                      {f.name} (Vault)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-ink-secondary">Vertical Position</span>
                  <span className="font-mono tabular-nums text-ink-primary">
                    {timeline.meta.captionStyle?.positionYPercent ?? 74}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={88}
                  value={timeline.meta.captionStyle?.positionYPercent ?? 74}
                  onChange={(e) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: {
                        ...tl.meta,
                        captionStyle: {
                          preset: tl.meta.captionStyle?.preset ?? 'pop-highlight',
                          fontFamily: tl.meta.captionStyle?.fontFamily ?? 'LINE Seed Sans TH',
                          headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
                          fontSize: tl.meta.captionStyle?.fontSize ?? 56,
                          primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
                          highlightColor: tl.meta.captionStyle?.highlightColor ?? '#FFD60A',
                          strokeColor: tl.meta.captionStyle?.strokeColor ?? '#0A0A0C',
                          positionYPercent: Number(e.target.value),
                          maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
                        },
                      },
                    }))
                  }
                  className="w-full accent-accent-blue"
                />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
};
