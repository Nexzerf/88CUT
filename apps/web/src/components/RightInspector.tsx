'use client';

import React, { useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Film,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Play,
  Plus,
  Scissors,
  SlidersHorizontal,
  Smile,
  Trash2,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { BUILTIN_SFX_ASSETS, pickBuiltinSfxByTag } from '@/lib/builtin-assets';
import { BADGE_STICKER_PRESETS, EMOJI_STICKER_PRESETS, type StickerPreset } from '@/lib/stickers';
import { clientGenerateId, saveMediaBlob } from '@/lib/web-storage';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import type {
  BackgroundRemovalMode,
  CaptionPreset,
  StickerAnimation,
  TransitionType,
} from '@/types/timeline';

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'whip-pan', label: 'Whip Pan' },
  { value: 'flash', label: 'Light Flash' },
  { value: 'zoom-blur', label: 'Zoom Blur' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'glitch', label: 'RGB Glitch' },
  { value: 'wipe-left', label: 'Wipe Left' },
  { value: 'cross-dissolve', label: 'Dissolve' },
  { value: 'cut', label: 'Hard Cut' },
];

const BG_MODES: Array<{ value: BackgroundRemovalMode; label: string }> = [
  { value: 'gradient-camt', label: 'CAMT Studio' },
  { value: 'blur', label: 'Bokeh Blur' },
  { value: 'gradient-studio', label: 'Dark Studio' },
  { value: 'green-screen', label: 'Green Screen' },
  { value: 'solid', label: 'Solid Color' },
  { value: 'custom-image', label: 'Custom Image' },
];

const STICKER_ANIMS: Array<{ value: StickerAnimation; label: string }> = [
  { value: 'pop-bounce', label: 'Pop' },
  { value: 'wiggle', label: 'Wiggle' },
  { value: 'float', label: 'Float' },
  { value: 'spin-in', label: 'Spin' },
  { value: 'stamp', label: 'Stamp' },
];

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
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const timeline = activeProject?.timeline ?? null;
  const fps = timeline?.meta.fps ?? 30;
  const hookOffset =
    timeline?.hookIntro && timeline.hookIntro.enabled
      ? Math.max(
          15,
          Math.round((timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec) * fps),
        )
      : 0;
  const timelineFrame = Math.max(0, currentFrame - hookOffset);

  const bgmAssets = assets.filter((a) => a.type === 'bgm');
  const sfxAssets = assets.filter((a) => a.type === 'sfx');
  const fontAssets = assets.filter((a) => a.type === 'font');

  const fillerCount =
    timeline?.captions.reduce(
      (acc, seg) => acc + seg.words.filter((w) => w.isFiller).length,
      0,
    ) ?? 0;
  const retakeCount = timeline?.captions.filter((c) => c.isRetake).length ?? 0;

  function playSfxPreview(url: string) {
    if (!previewAudioRef.current) previewAudioRef.current = new Audio();
    previewAudioRef.current.src = url;
    void previewAudioRef.current.play();
  }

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

  function insertStickerAtPlayhead(preset: StickerPreset) {
    if (!timeline) return;
    const popSfx = pickBuiltinSfxByTag('sticker');
    const id = clientGenerateId('stk');
    const startF = Math.min(Math.max(0, timeline.meta.durationInFrames - 20), timelineFrame);
    const endF = Math.min(timeline.meta.durationInFrames, startF + 54);

    mutateTimeline((tl) => ({
      ...tl,
      stickers: [
        ...(tl.stickers ?? []),
        {
          id,
          kind: preset.kind,
          content: preset.content,
          startFrame: startF,
          endFrame: Math.max(startF + 18, endF),
          xPercent: preset.kind === 'badge' ? 50 : 78,
          yPercent: preset.kind === 'badge' ? 22 : 28,
          scale: preset.kind === 'badge' ? 0.95 : 1.0,
          rotation: preset.kind === 'badge' ? -3 : 8,
          animation: preset.defaultAnimation,
          color: preset.color,
        },
      ],
      sfxEvents: [
        ...tl.sfxEvents,
        {
          id: clientGenerateId('sfx'),
          assetId: popSfx.id,
          src: popSfx.url,
          startFrame: startF,
          volume: 0.65,
        },
      ],
    }));
    setSelectedItem({ kind: 'sticker', id });
    playSfxPreview(popSfx.url);
  }

  function insertSfxAtPlayhead(assetId: string, url: string) {
    if (!timeline) return;
    const id = clientGenerateId('sfx');
    mutateTimeline((tl) => ({
      ...tl,
      sfxEvents: [
        ...tl.sfxEvents,
        {
          id,
          assetId,
          src: url,
          startFrame: timelineFrame,
          volume: 0.78,
        },
      ],
    }));
    setSelectedItem({ kind: 'sfx', id });
    playSfxPreview(url);
  }

  function applyTransitionToAll(type: TransitionType | 'auto-mix') {
    const cycle: TransitionType[] = [
      'whip-pan',
      'flash',
      'zoom-blur',
      'slide-up',
      'glitch',
      'wipe-left',
      'cross-dissolve',
    ];
    mutateTimeline((tl) => ({
      ...tl,
      aRollClips: tl.aRollClips.map((c, idx) => {
        if (idx === 0) return c;
        const chosen = type === 'auto-mix' ? cycle[idx % cycle.length] : type;
        return {
          ...c,
          transitionIn: {
            type: chosen,
            durationFrames: chosen === 'cut' ? 0 : chosen === 'flash' ? 7 : 9,
          },
        };
      }),
      bRollOverlays: tl.bRollOverlays.map((b, idx) => {
        const chosen = type === 'auto-mix' ? cycle[(idx + 1) % cycle.length] : type;
        return {
          ...b,
          transitionIn: {
            type: chosen,
            durationFrames: chosen === 'cut' ? 0 : 9,
          },
        };
      }),
    }));
  }

  async function handleCustomBgUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file || !timeline) return;
    const url = await saveMediaBlob(clientGenerateId('bgimg'), file);
    mutateTimeline((tl) => ({
      ...tl,
      meta: {
        ...tl.meta,
        bgRemoval: {
          enabled: true,
          mode: 'custom-image',
          blurAmount: tl.meta.bgRemoval?.blurAmount ?? 14,
          solidColor: tl.meta.bgRemoval?.solidColor ?? '#141418',
          customBgUrl: url,
          edgeSoftness: tl.meta.bgRemoval?.edgeSoftness ?? 2,
        },
      },
    }));
  }

  const selectedARoll =
    selectedItem?.kind === 'aroll'
      ? timeline?.aRollClips.find((c) => c.id === selectedItem.id) ?? null
      : null;
  const selectedBRoll =
    selectedItem?.kind === 'broll'
      ? timeline?.bRollOverlays.find((b) => b.id === selectedItem.id) ?? null
      : null;
  const selectedSfx =
    selectedItem?.kind === 'sfx'
      ? timeline?.sfxEvents.find((s) => s.id === selectedItem.id) ?? null
      : null;
  const selectedSticker =
    selectedItem?.kind === 'sticker'
      ? (timeline?.stickers ?? []).find((s) => s.id === selectedItem.id) ?? null
      : null;

  const bgCfg = timeline?.meta.bgRemoval ?? {
    enabled: false,
    mode: 'gradient-camt' as BackgroundRemovalMode,
    blurAmount: 14,
    solidColor: '#141418',
    customBgUrl: null,
    edgeSoftness: 2,
  };

  return (
    <aside className="w-[320px] shrink-0 bg-panel border-l border-hairline flex flex-col min-h-0 select-none">
      {/* 4 Segmented Tabs */}
      <div className="h-10 px-2 border-b border-hairline flex items-center">
        <div className="w-full grid grid-cols-4 rounded-md bg-elevated border border-hairline p-0.5">
          {(
            [
              ['director', 'Director'],
              ['stickers', 'Stickers'],
              ['sfx', 'SFX'],
              ['captions', 'Captions'],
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

      {/* Contextual Selection Banner: A-Roll Transition */}
      {selectedARoll ? (
        <div className="p-2.5 bg-elevated border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-blue flex items-center gap-1">
              <Layers className="w-3.5 h-3.5" strokeWidth={1.5} /> A-Roll Transition
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[10px] text-ink-muted hover:text-ink-primary"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {TRANSITION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    aRollClips: tl.aRollClips.map((c) =>
                      c.id === selectedARoll.id
                        ? {
                            ...c,
                            transitionIn: {
                              type: opt.value,
                              durationFrames: opt.value === 'cut' ? 0 : 9,
                            },
                          }
                        : c,
                    ),
                  }))
                }
                className={`py-1 rounded text-[10px] border transition-colors ${
                  (selectedARoll.transitionIn?.type ?? 'cut') === opt.value
                    ? 'bg-accent-blue text-white border-accent-blue'
                    : 'bg-panel border-hairline text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Contextual Selection Banner: B-Roll */}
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
              {selectedBRoll.layout === 'split-top' ? 'Split-Top' : 'Fullscreen'}
            </button>
            <select
              value={selectedBRoll.transitionIn?.type ?? 'whip-pan'}
              onChange={(e) => {
                const tr = e.target.value as TransitionType;
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.map((b) =>
                    b.id === selectedBRoll.id
                      ? { ...b, transitionIn: { type: tr, durationFrames: tr === 'cut' ? 0 : 9 } }
                      : b,
                  ),
                }));
              }}
              className="flex-1 h-6 px-1.5 rounded bg-panel border border-hairline text-[10px] text-ink-primary outline-none"
            >
              {TRANSITION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                mutateTimeline((tl) => ({
                  ...tl,
                  bRollOverlays: tl.bRollOverlays.filter((b) => b.id !== selectedBRoll.id),
                }));
                setSelectedItem(null);
              }}
              className="h-6 px-2 rounded bg-accent-red/15 text-accent-red text-[10px] flex items-center gap-1 hover:bg-accent-red/25"
            >
              <Trash2 className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Contextual Selection Banner: Sticker */}
      {selectedSticker ? (
        <div className="p-2.5 bg-elevated border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-amber flex items-center gap-1">
              <Smile className="w-3.5 h-3.5" strokeWidth={1.5} /> Sticker: {selectedSticker.content}
            </span>
            <button
              type="button"
              onClick={() => {
                mutateTimeline((tl) => ({
                  ...tl,
                  stickers: (tl.stickers ?? []).filter((s) => s.id !== selectedSticker.id),
                }));
                setSelectedItem(null);
              }}
              className="text-[10px] text-accent-red hover:underline"
            >
              Delete
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {STICKER_ANIMS.map((a) => (
              <button
                key={a.value}
                type="button"
                onClick={() =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    stickers: (tl.stickers ?? []).map((s) =>
                      s.id === selectedSticker.id ? { ...s, animation: a.value } : s,
                    ),
                  }))
                }
                className={`py-0.5 rounded text-[10px] border ${
                  selectedSticker.animation === a.value
                    ? 'bg-accent-blue text-white border-accent-blue'
                    : 'bg-panel border-hairline text-ink-secondary'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 text-[10px] text-ink-secondary">
            <label className="space-y-0.5">
              <span>X: {Math.round(selectedSticker.xPercent)}%</span>
              <input
                type="range"
                min={10}
                max={90}
                value={selectedSticker.xPercent}
                onChange={(e) =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    stickers: (tl.stickers ?? []).map((s) =>
                      s.id === selectedSticker.id ? { ...s, xPercent: Number(e.target.value) } : s,
                    ),
                  }))
                }
                className="w-full accent-accent-blue"
              />
            </label>
            <label className="space-y-0.5">
              <span>Y: {Math.round(selectedSticker.yPercent)}%</span>
              <input
                type="range"
                min={12}
                max={86}
                value={selectedSticker.yPercent}
                onChange={(e) =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    stickers: (tl.stickers ?? []).map((s) =>
                      s.id === selectedSticker.id ? { ...s, yPercent: Number(e.target.value) } : s,
                    ),
                  }))
                }
                className="w-full accent-accent-blue"
              />
            </label>
            <label className="space-y-0.5">
              <span>Size: {selectedSticker.scale.toFixed(1)}x</span>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.1}
                value={selectedSticker.scale}
                onChange={(e) =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    stickers: (tl.stickers ?? []).map((s) =>
                      s.id === selectedSticker.id ? { ...s, scale: Number(e.target.value) } : s,
                    ),
                  }))
                }
                className="w-full accent-accent-blue"
              />
            </label>
          </div>
        </div>
      ) : null}

      {/* Contextual Selection Banner: SFX */}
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
          <div className="flex items-center gap-1.5">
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
              className="flex-1 h-6 px-1.5 rounded bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
            >
              {sfxAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                mutateTimeline((tl) => ({
                  ...tl,
                  sfxEvents: tl.sfxEvents.filter((s) => s.id !== selectedSfx.id),
                }));
                setSelectedItem(null);
              }}
              className="h-6 px-2 rounded bg-accent-red/15 text-accent-red text-[10px] hover:bg-accent-red/25"
            >
              <Trash2 className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!timeline || timeline.aRollClips.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-ink-muted leading-relaxed">
            เพิ่มคลิปทางซ้ายแล้วกด <strong className="text-ink-secondary">Auto-Edit พร้อมส่ง</strong>
            <br />
            เพื่อเปิดใช้งาน AI ตัดพื้นหลัง, Transitions, Stickers, SFX และซับไทย
          </div>
        ) : null}

        {/* DIRECTOR TAB */}
        {rightTab === 'director' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            {/* 1. AI Video Background Removal Card */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
                  AI ตัดพื้นหลังคลิป
                </span>
                <button
                  type="button"
                  onClick={() =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: {
                        ...tl.meta,
                        bgRemoval: {
                          ...bgCfg,
                          enabled: !bgCfg.enabled,
                        },
                      },
                    }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                    bgCfg.enabled
                      ? 'bg-accent-blue text-white'
                      : 'bg-panel text-ink-secondary border border-hairline'
                  }`}
                >
                  {bgCfg.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="text-[10px] text-ink-muted">
                ใช้ MediaPipe AI ตัดฉากหลังคนพูดในเบราว์เซอร์แบบเรียลไทม์ + ฝังลงไฟล์ Export
              </p>
              {bgCfg.enabled ? (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-3 gap-1">
                    {BG_MODES.map((m) => (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() =>
                          mutateTimeline((tl) => ({
                            ...tl,
                            meta: {
                              ...tl.meta,
                              bgRemoval: { ...bgCfg, enabled: true, mode: m.value },
                            },
                          }))
                        }
                        className={`py-1 px-1 rounded text-[10px] font-medium border truncate ${
                          bgCfg.mode === m.value
                            ? 'bg-accent-blue text-white border-accent-blue'
                            : 'bg-panel border-hairline text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {bgCfg.mode === 'blur' ? (
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10px] text-ink-secondary tabular-nums">
                        <span>Blur Strength</span>
                        <span>{bgCfg.blurAmount}px</span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={32}
                        value={bgCfg.blurAmount}
                        onChange={(e) =>
                          mutateTimeline((tl) => ({
                            ...tl,
                            meta: {
                              ...tl.meta,
                              bgRemoval: { ...bgCfg, blurAmount: Number(e.target.value) },
                            },
                          }))
                        }
                        className="w-full accent-accent-blue"
                      />
                    </label>
                  ) : null}

                  {bgCfg.mode === 'solid' ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-ink-secondary">Background Color</span>
                      <input
                        type="color"
                        value={bgCfg.solidColor}
                        onChange={(e) =>
                          mutateTimeline((tl) => ({
                            ...tl,
                            meta: {
                              ...tl.meta,
                              bgRemoval: { ...bgCfg, solidColor: e.target.value },
                            },
                          }))
                        }
                        className="h-6 w-10 rounded bg-panel border border-hairline cursor-pointer"
                      />
                    </div>
                  ) : null}

                  {bgCfg.mode === 'custom-image' ? (
                    <label className="flex items-center justify-center gap-1.5 h-7 rounded bg-panel border border-dashed border-hairline hover:bg-hover text-[10px] text-ink-primary cursor-pointer">
                      <ImageIcon className="w-3 h-3" strokeWidth={1.5} />
                      <span>{bgCfg.customBgUrl ? 'เปลี่ยนภาพพื้นหลัง' : 'อัปโหลดภาพพื้นหลังใหม่'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          void handleCustomBgUpload(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : null}

                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10px] text-ink-secondary tabular-nums">
                      <span>Edge Feather</span>
                      <span>{bgCfg.edgeSoftness}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={0.5}
                      value={bgCfg.edgeSoftness}
                      onChange={(e) =>
                        mutateTimeline((tl) => ({
                          ...tl,
                          meta: {
                            ...tl.meta,
                            bgRemoval: { ...bgCfg, edgeSoftness: Number(e.target.value) },
                          },
                        }))
                      }
                      className="w-full accent-accent-blue"
                    />
                  </label>
                </div>
              ) : null}
            </div>

            {/* 2. Transitions Pack */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                  Transitions ทั้งคลิป
                </span>
                <button
                  type="button"
                  onClick={() => applyTransitionToAll('auto-mix')}
                  className="px-2 py-0.5 rounded bg-panel border border-hairline hover:bg-hover text-[10px] text-accent-blue font-medium"
                >
                  Auto Mix
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {TRANSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => applyTransitionToAll(opt.value)}
                    className="py-1 px-1 rounded bg-panel border border-hairline hover:bg-hover text-[10px] text-ink-secondary hover:text-ink-primary truncate"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Cold-Open Hook */}
            {timeline.hookIntro ? (
              <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                    <Scissors className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                    Cold-Open Hook
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      mutateTimeline((tl) => ({
                        ...tl,
                        hookIntro: tl.hookIntro
                          ? { ...tl.hookIntro, enabled: !tl.hookIntro.enabled }
                          : null,
                      }))
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      timeline.hookIntro.enabled
                        ? 'bg-accent-blue text-white'
                        : 'bg-panel text-ink-secondary border border-hairline'
                    }`}
                  >
                    {timeline.hookIntro.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                {timeline.hookIntro.enabled ? (
                  <input
                    value={timeline.hookIntro.hookText}
                    onChange={(e) =>
                      mutateTimeline((tl) => ({
                        ...tl,
                        hookIntro: tl.hookIntro
                          ? { ...tl.hookIntro, hookText: e.target.value }
                          : null,
                      }))
                    }
                    placeholder="หัวข้อเปิดคลิป..."
                    className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary outline-none focus:border-accent-blue"
                  />
                ) : null}
              </div>
            ) : null}

            {/* 4. Caption Style & Font */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                สไตล์ซับไตเติล &amp; ฟอนต์
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ['camt-brand', 'CAMT Brand'],
                    ['pop-highlight', 'Pop Highlight'],
                    ['minimal-box', 'Minimal Box'],
                    ['bold-stroke', 'Bold Stroke'],
                  ] as Array<[CaptionPreset, string]>
                ).map(([preset, label]) => (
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
                    className={`py-1 px-2 rounded text-[11px] border text-left ${
                      (timeline.meta.captionStyle?.preset ?? 'camt-brand') === preset
                        ? 'bg-accent-blue text-white border-accent-blue'
                        : 'bg-panel border-hairline text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                value={timeline.meta.captionStyle?.fontFamily ?? 'LINE Seed Sans TH'}
                onChange={(e) =>
                  mutateTimeline((tl) => ({
                    ...tl,
                    meta: {
                      ...tl.meta,
                      captionStyle: {
                        preset: tl.meta.captionStyle?.preset ?? 'camt-brand',
                        fontFamily: e.target.value,
                        headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
                        fontSize: tl.meta.captionStyle?.fontSize ?? 54,
                        primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
                        highlightColor: tl.meta.captionStyle?.highlightColor ?? '#6D28D9',
                        strokeColor: tl.meta.captionStyle?.strokeColor ?? '#EA580C',
                        positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 75,
                        maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
                      },
                    },
                  }))
                }
                className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
              >
                <option value="LINE Seed Sans TH">LINE Seed Sans TH (Official)</option>
                <option value="CMU">CMU Font (Official 2025)</option>
                <option value="IBM Plex Sans Thai">IBM Plex Sans Thai</option>
                {fontAssets.map((f) => (
                  <option key={f.id} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. BGM + Voice Polish + CAMT Outro */}
            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                  เพลงพื้นหลัง BGM
                </span>
                <span className="text-[10px] text-ink-muted tabular-nums">
                  {timeline.bgmTrack?.bpm ? `${timeline.bgmTrack.bpm} BPM` : 'Off'}
                </span>
              </div>
              <select
                value={timeline.bgmTrack?.assetId ?? ''}
                onChange={(e) => {
                  const chosen = bgmAssets.find((b) => b.id === e.target.value);
                  mutateTimeline((tl) => ({
                    ...tl,
                    bgmTrack: chosen
                      ? {
                          assetId: chosen.id,
                          src: chosen.url,
                          volume: tl.bgmTrack?.volume ?? 0.16,
                          duckedVolume: tl.bgmTrack?.duckedVolume ?? 0.055,
                          bpm: chosen.bpm ?? 118,
                          beatFrames: (chosen.beatTimesSec ?? []).map((t) =>
                            Math.round(t * (tl.meta.fps || 30)),
                          ),
                          duckingWindows: tl.bgmTrack?.duckingWindows ?? [],
                        }
                      : null,
                  }));
                }}
                className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
              >
                <option value="">ปิดเพลง BGM</option>
                {bgmAssets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center justify-between pt-1 border-t border-hairline">
                <span className="text-[11px] text-ink-primary flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
                  Voice Polish (EQ + Comp)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: { ...tl.meta, vocalPolish: !tl.meta.vocalPolish },
                    }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    timeline.meta.vocalPolish
                      ? 'bg-accent-green text-black'
                      : 'bg-panel text-ink-secondary border border-hairline'
                  }`}
                >
                  {timeline.meta.vocalPolish ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-hairline">
                <span className="text-[11px] text-ink-primary">CAMT Logo End-Card (1.5s)</span>
                <button
                  type="button"
                  onClick={() =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      outroCard: tl.outroCard
                        ? { ...tl.outroCard, enabled: !tl.outroCard.enabled }
                        : { enabled: true, durationFrames: 45, imageSrc: '/brand/camt-logo.png' },
                    }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    timeline.outroCard?.enabled
                      ? 'bg-accent-blue text-white'
                      : 'bg-panel text-ink-secondary border border-hairline'
                  }`}
                >
                  {timeline.outroCard?.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* STICKERS & EMOJIS TAB */}
        {rightTab === 'stickers' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            <div className="text-[11px] text-ink-secondary">
              คลิกเพื่อวางสติ๊กเกอร์ที่ตำแหน่ง Playhead ({formatTimecode(currentFrame, fps)}) พร้อมเสียง Pop อัตโนมัติ
            </div>

            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-ink-primary">Reaction Emojis</div>
              <div className="grid grid-cols-6 gap-1.5">
                {EMOJI_STICKER_PRESETS.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => insertStickerAtPlayhead(em)}
                    title={em.label}
                    className="h-9 rounded-md bg-panel hover:bg-hover border border-hairline text-[20px] flex items-center justify-center transition-transform active:scale-90"
                  >
                    {em.content}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-ink-primary">Motion Badges</div>
              <div className="grid grid-cols-2 gap-1.5">
                {BADGE_STICKER_PRESETS.map((bd) => (
                  <button
                    key={bd.id}
                    type="button"
                    onClick={() => insertStickerAtPlayhead(bd)}
                    className="h-8 px-2 rounded-md text-white text-[11px] font-bold flex items-center justify-center border border-white/25 hover:opacity-90 active:scale-95 transition-transform"
                    style={{ backgroundColor: bd.color || '#EA580C' }}
                  >
                    {bd.content}
                  </button>
                ))}
              </div>
            </div>

            {/* Placed Stickers List */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-ink-secondary">
                บนไทม์ไลน์ ({(timeline.stickers ?? []).length})
              </div>
              {(timeline.stickers ?? []).map((st) => (
                <div
                  key={st.id}
                  onClick={() => {
                    setSelectedItem({ kind: 'sticker', id: st.id });
                    setCurrentFrame(st.startFrame + hookOffset);
                  }}
                  className="rounded-md bg-elevated border border-hairline px-2.5 py-1.5 flex items-center justify-between cursor-pointer hover:bg-hover"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[15px]">{st.content}</span>
                    <span className="text-[10px] font-mono tabular-nums text-ink-muted">
                      {formatTimecode(st.startFrame + hookOffset, fps)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      mutateTimeline((tl) => ({
                        ...tl,
                        stickers: (tl.stickers ?? []).filter((x) => x.id !== st.id),
                      }));
                    }}
                    className="p-1 text-ink-muted hover:text-accent-red"
                  >
                    <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* SFX TAB */}
        {rightTab === 'sfx' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            <div className="text-[11px] text-ink-secondary">
              คลัง Sound Effect สำเร็จรูป (กดฟังหรือกดใส่ตรง Playhead {formatTimecode(currentFrame, fps)})
            </div>

            <div className="space-y-1.5">
              {(sfxAssets.length > 0 ? sfxAssets : BUILTIN_SFX_ASSETS).map((sfx) => (
                <div
                  key={sfx.id}
                  className="rounded-md bg-elevated border border-hairline px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => playSfxPreview(sfx.url)}
                      className="h-6 w-6 rounded bg-panel border border-hairline flex items-center justify-center text-ink-primary hover:bg-hover shrink-0"
                    >
                      <Play className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-ink-primary truncate">
                        {sfx.name}
                      </div>
                      <div className="text-[10px] text-ink-muted tabular-nums">
                        {sfx.tags.slice(0, 2).join(' · ')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => insertSfxAtPlayhead(sfx.id, sfx.url)}
                    className="h-6 px-2 rounded bg-accent-blue text-white text-[10px] font-medium flex items-center gap-1 hover:bg-accent-blue/90 shrink-0"
                  >
                    <Plus className="w-3 h-3" strokeWidth={1.75} /> ใส่
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-hairline">
              <div className="text-[11px] font-medium text-ink-secondary">
                SFX บนไทม์ไลน์ ({timeline.sfxEvents.length})
              </div>
              {timeline.sfxEvents.map((ev) => {
                const asset = sfxAssets.find((a) => a.id === ev.assetId);
                return (
                  <div
                    key={ev.id}
                    onClick={() => {
                      setSelectedItem({ kind: 'sfx', id: ev.id });
                      setCurrentFrame(ev.startFrame + hookOffset);
                    }}
                    className="rounded-md bg-elevated border border-hairline px-2.5 py-1 flex items-center justify-between cursor-pointer hover:bg-hover text-[11px]"
                  >
                    <span className="truncate text-ink-primary">{asset?.name ?? 'SFX'}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-mono tabular-nums text-ink-muted">
                        {formatTimecode(ev.startFrame + hookOffset, fps)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          mutateTimeline((tl) => ({
                            ...tl,
                            sfxEvents: tl.sfxEvents.filter((x) => x.id !== ev.id),
                          }));
                        }}
                        className="text-ink-muted hover:text-accent-red"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* CAPTIONS TAB */}
        {rightTab === 'captions' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={trimAllFillers}
                disabled={fillerCount === 0}
                className="flex-1 h-7 rounded-md bg-elevated border border-hairline hover:bg-hover disabled:opacity-40 text-[10px] font-medium text-ink-primary flex items-center justify-center gap-1"
              >
                <Eraser className="w-3 h-3 text-accent-amber" strokeWidth={1.5} />
                <span>Trim Fillers ({fillerCount})</span>
              </button>
              <button
                type="button"
                onClick={keepLastTakeOnly}
                disabled={retakeCount === 0}
                className="flex-1 h-7 rounded-md bg-elevated border border-hairline hover:bg-hover disabled:opacity-40 text-[10px] font-medium text-ink-primary flex items-center justify-center gap-1"
              >
                <Check className="w-3 h-3 text-accent-green" strokeWidth={1.5} />
                <span>Last Take ({retakeCount})</span>
              </button>
            </div>

            <div className="text-[10px] text-ink-muted">
              คลิกคำเพื่อกระโดดไปเฟรมนั้น · ดับเบิลคลิกเพื่อแก้คำสะกดไทยทันที
            </div>

            <div className="space-y-2">
              {timeline.captions.map((seg) => {
                const isActive =
                  timelineFrame >= seg.startFrame && timelineFrame < seg.endFrame;
                return (
                  <div
                    key={seg.id}
                    className={`rounded-lg p-2 border transition-colors ${
                      isActive
                        ? 'bg-accent-blue/10 border-accent-blue/50'
                        : 'bg-elevated border-hairline'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-ink-muted font-mono tabular-nums mb-1.5">
                      <span>{formatTimecode(seg.startFrame + hookOffset, fps)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          mutateTimeline((tl) => ({
                            ...tl,
                            captions: tl.captions.filter((c) => c.id !== seg.id),
                          }))
                        }
                        className="hover:text-accent-red"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {seg.words.map((w, idx) => {
                        const key = `${seg.id}-${idx}`;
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
                              className="h-6 px-1.5 rounded bg-panel border border-accent-blue text-[12px] text-ink-primary outline-none w-24"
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
                            title="คลิก = ไปที่เฟรม · ดับเบิลคลิก = แก้คำ · คลิกขวา = เน้นสี"
                            className={`px-1.5 py-0.5 rounded text-[12px] transition-colors ${
                              w.isHighlight
                                ? 'bg-accent-amber/20 text-accent-amber font-semibold'
                                : 'bg-panel/80 text-ink-primary hover:bg-hover'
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
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
};
