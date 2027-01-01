'use client';

import React, { useRef, useState } from 'react';
import {
  Check,
  Cpu,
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
import { THAI_ASR_MODELS } from '@/lib/thai-asr-browser';
import { clientGenerateId, saveMediaBlob } from '@/lib/web-storage';
import { formatTimecode, getActiveProject, useStudioStore } from '@/store/studio-store';
import type {
  BackgroundRemovalMode,
  CaptionPreset,
  StickerAnimation,
  TransitionType,
} from '@/types/timeline';
import { AppleSwitch } from './AppleSwitch';

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'whip-pan', label: 'Whip Pan' },
  { value: 'flash', label: 'Flash' },
  { value: 'zoom-blur', label: 'Zoom Blur' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'glitch', label: 'Glitch' },
  { value: 'wipe-left', label: 'Wipe' },
  { value: 'cross-dissolve', label: 'Dissolve' },
  { value: 'cut', label: 'Cut' },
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

interface RightInspectorProps {
  mobileMode?: boolean;
  forcedTab?: 'director' | 'stickers' | 'audio';
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  mobileMode = false,
  forcedTab,
}) => {
  const rightTab = useStudioStore((s) => s.rightTab);
  const activeProject = useStudioStore(getActiveProject);
  const assets = useStudioStore((s) => s.assets);
  const settings = useStudioStore((s) => s.settings);
  const currentFrame = useStudioStore((s) => s.currentFrame);
  const selectedItem = useStudioStore((s) => s.selectedItem);

  const setRightTab = useStudioStore((s) => s.setRightTab);
  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const setSelectedItem = useStudioStore((s) => s.setSelectedItem);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const mutateTimeline = useStudioStore((s) => s.mutateTimeline);

  const [editingWordKey, setEditingWordKey] = useState<string | null>(null);
  const [wordDraft, setWordDraft] = useState('');
  const [mobileAudioSubTab, setMobileAudioSubTab] = useState<'sfx' | 'captions'>('captions');
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const activeTab: 'director' | 'stickers' | 'sfx' | 'captions' =
    forcedTab === 'director'
      ? 'director'
      : forcedTab === 'stickers'
        ? 'stickers'
        : forcedTab === 'audio'
          ? mobileAudioSubTab
          : rightTab;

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
  const activeAsr =
    THAI_ASR_MODELS.find((m) => m.id === settings?.asrEngine) ?? THAI_ASR_MODELS[0];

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
        return { ...seg, words, text: words.map((w) => w.word).join(' ') };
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
        return { ...seg, words: nextWords, text: nextWords.map((w) => w.word).join(' ') };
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
    <aside
      className={`${
        mobileMode ? 'w-full flex-1' : 'w-[336px] shrink-0 border-l border-hairline'
      } bg-panel flex flex-col min-h-0 select-none`}
    >
      {/* Header Segmented Control */}
      {!forcedTab ? (
        <div className="h-12 px-3 border-b border-hairline flex items-center shrink-0">
          <div className="w-full apple-segmented grid grid-cols-4">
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
                className={`py-1 text-[11px] font-medium rounded-[7px] transition-all ${
                  activeTab === k
                    ? 'apple-segmented-active'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : forcedTab === 'audio' ? (
        <div className="h-11 px-3 border-b border-hairline flex items-center shrink-0">
          <div className="w-full apple-segmented grid grid-cols-2">
            {(
              [
                ['captions', 'ซับไทย (Captions)'],
                ['sfx', 'Sound FX'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMobileAudioSubTab(k)}
                className={`py-1 text-[11px] font-medium rounded-[7px] transition-all ${
                  mobileAudioSubTab === k
                    ? 'apple-segmented-active'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Contextual Selection Cards */}
      {selectedARoll ? (
        <div className="p-3 bg-elevated/90 border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-blue flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" strokeWidth={1.6} /> Scene Transition
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[11px] text-ink-muted hover:text-ink-primary"
            >
              Done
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
                className={`py-1 rounded-lg text-[10px] font-medium transition-all ${
                  (selectedARoll.transitionIn?.type ?? 'cut') === opt.value
                    ? 'bg-accent-blue text-white'
                    : 'bg-panel border border-hairline text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {selectedBRoll ? (
        <div className="p-3 bg-elevated/90 border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-green flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5" strokeWidth={1.6} /> Selected B-Roll
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[11px] text-ink-muted hover:text-ink-primary"
            >
              Done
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
              className="h-7 px-2.5 rounded-lg apple-btn-secondary text-[11px] font-medium"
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
              className="flex-1 h-7 px-2 rounded-lg bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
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
              className="h-7 px-2 rounded-lg bg-accent-red/15 text-accent-red hover:bg-accent-red/25"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      ) : null}

      {selectedSticker ? (
        <div className="p-3 bg-elevated/90 border-b border-hairline space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-amber flex items-center gap-1.5">
              <Smile className="w-3.5 h-3.5" strokeWidth={1.6} /> Sticker · {selectedSticker.content}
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
              className="text-[11px] text-accent-red hover:underline font-medium"
            >
              Delete
            </button>
          </div>
          <div className="apple-segmented grid grid-cols-5">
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
                className={`py-0.5 rounded-[7px] text-[10px] font-medium ${
                  selectedSticker.animation === a.value
                    ? 'apple-segmented-active'
                    : 'text-ink-secondary'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-[10px] text-ink-secondary tabular-nums">
            <label className="space-y-1">
              <span>X · {Math.round(selectedSticker.xPercent)}%</span>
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
                className="apple-slider"
              />
            </label>
            <label className="space-y-1">
              <span>Y · {Math.round(selectedSticker.yPercent)}%</span>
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
                className="apple-slider"
              />
            </label>
            <label className="space-y-1">
              <span>Size · {selectedSticker.scale.toFixed(1)}×</span>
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
                className="apple-slider"
              />
            </label>
          </div>
        </div>
      ) : null}

      {selectedSfx ? (
        <div className="p-3 bg-elevated/90 border-b border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-accent-amber flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" strokeWidth={1.6} /> Selected SFX
            </span>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-[11px] text-ink-muted hover:text-ink-primary"
            >
              Done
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
              className="flex-1 h-7 px-2 rounded-lg bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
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
              className="h-7 px-2 rounded-lg bg-accent-red/15 text-accent-red hover:bg-accent-red/25"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Inspector Scroll Area */}
      <div className="flex-1 overflow-y-auto touch-scroll p-3.5 space-y-3.5">
        {!timeline || timeline.aRollClips.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <div className="text-[13px] font-semibold text-ink-primary">Ready to Direct</div>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              เพิ่มคลิปในแถบ <strong className="text-ink-secondary">Clips</strong> แล้วกด{' '}
              <strong className="text-ink-secondary">Auto-Edit พร้อมส่ง</strong> เพื่อใช้งาน AI
              ตัดพื้นหลัง, Transitions, Stickers, SFX และซับไทย OpenThai2.1
            </p>
          </div>
        ) : null}

        {/* DIRECTOR TAB */}
        {activeTab === 'director' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3.5">
            {/* 1. AI Background Removal (macOS Settings Grouped Card) */}
            <div className="apple-card p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="h-6 w-6 rounded-lg bg-accent-blue/15 text-accent-blue flex items-center justify-center">
                    <UserCheck className="w-3.5 h-3.5" strokeWidth={1.7} />
                  </div>
                  <div>
                    <div className="text-[12px] font-semibold text-ink-primary">
                      AI ตัดพื้นหลังคลิป
                    </div>
                    <div className="text-[10px] text-ink-muted">MediaPipe Real-Time Cutout</div>
                  </div>
                </div>
                <AppleSwitch
                  checked={bgCfg.enabled}
                  color="blue"
                  ariaLabel="Toggle AI Background Removal"
                  onChange={(next) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: { ...tl.meta, bgRemoval: { ...bgCfg, enabled: next } },
                    }))
                  }
                />
              </div>

              {bgCfg.enabled ? (
                <div className="space-y-2.5 pt-2 border-t border-hairline">
                  <div className="grid grid-cols-3 gap-1.5">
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
                        className={`py-1.5 px-1.5 rounded-lg text-[10px] font-medium border truncate transition-all ${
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
                        <span>Bokeh Blur</span>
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
                        className="apple-slider"
                      />
                    </label>
                  ) : null}

                  {bgCfg.mode === 'solid' ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-secondary">Background Color</span>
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
                        className="h-6 w-11 rounded-md bg-panel border border-hairline cursor-pointer"
                      />
                    </div>
                  ) : null}

                  {bgCfg.mode === 'custom-image' ? (
                    <label className="flex items-center justify-center gap-1.5 h-8 rounded-lg bg-panel border border-dashed border-hairline hover:bg-hover text-[11px] text-ink-primary cursor-pointer transition-colors">
                      <ImageIcon className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                      <span>{bgCfg.customBgUrl ? 'เปลี่ยนภาพพื้นหลัง' : 'เลือกภาพพื้นหลัง'}</span>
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
                      className="apple-slider"
                    />
                  </label>
                </div>
              ) : null}
            </div>

            {/* 2. Transitions */}
            <div className="apple-card p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                  Transitions
                </span>
                <button
                  type="button"
                  onClick={() => applyTransitionToAll('auto-mix')}
                  className="px-2.5 py-0.5 rounded-full bg-accent-blue/15 text-accent-blue hover:bg-accent-blue/25 text-[10px] font-semibold transition-colors"
                >
                  Auto Mix
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {TRANSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => applyTransitionToAll(opt.value)}
                    className="py-1.5 px-1 rounded-lg bg-panel border border-hairline hover:bg-hover text-[10px] font-medium text-ink-secondary hover:text-ink-primary truncate transition-colors"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Cold-Open Hook & End-Card */}
            <div className="apple-card divide-y divide-hairline">
              {timeline.hookIntro ? (
                <div className="p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                      Cold-Open Hook
                    </span>
                    <AppleSwitch
                      checked={timeline.hookIntro.enabled}
                      color="green"
                      ariaLabel="Toggle Cold-Open Hook"
                      onChange={(next) =>
                        mutateTimeline((tl) => ({
                          ...tl,
                          hookIntro: tl.hookIntro ? { ...tl.hookIntro, enabled: next } : null,
                        }))
                      }
                    />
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
                      className="w-full h-8 px-2.5 rounded-lg bg-panel border border-hairline text-[11px] text-ink-primary outline-none focus:border-accent-blue"
                    />
                  ) : null}
                </div>
              ) : null}

              <div className="p-3 flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                  Voice Polish (EQ + Comp)
                </span>
                <AppleSwitch
                  checked={timeline.meta.vocalPolish}
                  color="green"
                  ariaLabel="Toggle Voice Polish"
                  onChange={(next) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      meta: { ...tl.meta, vocalPolish: next },
                    }))
                  }
                />
              </div>

              <div className="p-3 flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary">
                  CAMT Logo End-Card (1.5s)
                </span>
                <AppleSwitch
                  checked={Boolean(timeline.outroCard?.enabled)}
                  color="green"
                  ariaLabel="Toggle CAMT End-Card"
                  onChange={(next) =>
                    mutateTimeline((tl) => ({
                      ...tl,
                      outroCard: tl.outroCard
                        ? { ...tl.outroCard, enabled: next }
                        : { enabled: next, durationFrames: 45, imageSrc: '/brand/camt-logo.png' },
                    }))
                  }
                />
              </div>
            </div>

            {/* 4. Caption Typography */}
            <div className="apple-card p-3 space-y-2.5">
              <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                Typography &amp; Captions
              </div>
              <div className="grid grid-cols-2 gap-1.5">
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
                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-medium border text-left transition-all ${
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
                className="w-full h-8 px-2.5 rounded-lg bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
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

            {/* 5. BGM Selector */}
            <div className="apple-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.6} />
                  Background Music
                </span>
                <span className="text-[10px] text-accent-blue font-medium tabular-nums">
                  {timeline.bgmTrack?.bpm ? `${timeline.bgmTrack.bpm} BPM` : 'Muted'}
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
                className="w-full h-8 px-2.5 rounded-lg bg-panel border border-hairline text-[11px] text-ink-primary outline-none"
              >
                <option value="">ปิดเพลง BGM</option>
                {bgmAssets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {/* STICKERS TAB */}
        {activeTab === 'stickers' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            <div className="text-[11px] text-ink-secondary">
              คลิกเพื่อวางตรง Playhead ({formatTimecode(currentFrame, fps)}) พร้อมเสียง Pop อัตโนมัติ
            </div>

            <div className="apple-card p-3 space-y-2">
              <div className="text-[11px] font-semibold text-ink-primary">Reaction Emojis</div>
              <div className="grid grid-cols-6 gap-1.5">
                {EMOJI_STICKER_PRESETS.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => insertStickerAtPlayhead(em)}
                    title={em.label}
                    className="h-9 rounded-lg bg-panel hover:bg-hover border border-hairline text-[20px] flex items-center justify-center transition-transform active:scale-90"
                  >
                    {em.content}
                  </button>
                ))}
              </div>
            </div>

            <div className="apple-card p-3 space-y-2">
              <div className="text-[11px] font-semibold text-ink-primary">Motion Badges</div>
              <div className="grid grid-cols-2 gap-1.5">
                {BADGE_STICKER_PRESETS.map((bd) => (
                  <button
                    key={bd.id}
                    type="button"
                    onClick={() => insertStickerAtPlayhead(bd)}
                    className="h-8 px-2 rounded-lg text-white text-[11px] font-bold flex items-center justify-center border border-white/25 hover:brightness-110 active:scale-95 transition-all"
                    style={{ backgroundColor: bd.color || '#EA580C' }}
                  >
                    {bd.content}
                  </button>
                ))}
              </div>
            </div>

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
                  className="apple-card px-2.5 py-1.5 flex items-center justify-between cursor-pointer hover:bg-hover/80"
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
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* SFX TAB */}
        {activeTab === 'sfx' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            <div className="text-[11px] text-ink-secondary">
              คลัง Sound Effect สำเร็จรูป (ใส่ตรง {formatTimecode(currentFrame, fps)})
            </div>

            <div className="space-y-1.5">
              {(sfxAssets.length > 0 ? sfxAssets : BUILTIN_SFX_ASSETS).map((sfx) => (
                <div
                  key={sfx.id}
                  className="apple-card px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => playSfxPreview(sfx.url)}
                      className="h-7 w-7 rounded-full bg-panel border border-hairline flex items-center justify-center text-ink-primary hover:bg-hover shrink-0"
                    >
                      <Play className="w-3 h-3 ml-0.5" strokeWidth={1.7} />
                    </button>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-ink-primary truncate">
                        {sfx.name}
                      </div>
                      <div className="text-[10px] text-ink-muted">
                        {sfx.tags.slice(0, 2).join(' · ')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => insertSfxAtPlayhead(sfx.id, sfx.url)}
                    className="h-7 px-2.5 rounded-lg apple-btn-primary text-[10px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" strokeWidth={1.8} /> ใส่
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
                    className="apple-card px-2.5 py-1.5 flex items-center justify-between cursor-pointer hover:bg-hover/80 text-[11px]"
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
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* CAPTIONS TAB */}
        {activeTab === 'captions' && timeline && timeline.aRollClips.length > 0 ? (
          <div className="space-y-3">
            {/* Open-Source ASR Attribution Pill */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="w-full apple-card px-3 py-2 flex items-center justify-between text-left hover:bg-hover/80 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="w-3.5 h-3.5 text-accent-green shrink-0" strokeWidth={1.7} />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-ink-primary truncate">
                    {activeAsr.label}
                  </div>
                  <div className="text-[10px] text-ink-muted">
                    {activeAsr.rankBadge} · {activeAsr.cerText} · Free Open-Source
                  </div>
                </div>
              </div>
              <span className="text-[10px] text-accent-blue font-medium shrink-0">Change</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={trimAllFillers}
                disabled={fillerCount === 0}
                className="flex-1 h-8 rounded-lg apple-btn-secondary disabled:opacity-40 text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <Eraser className="w-3.5 h-3.5 text-accent-amber" strokeWidth={1.6} />
                <span>Fillers ({fillerCount})</span>
              </button>
              <button
                type="button"
                onClick={keepLastTakeOnly}
                disabled={retakeCount === 0}
                className="flex-1 h-8 rounded-lg apple-btn-secondary disabled:opacity-40 text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <Check className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.6} />
                <span>Last Take ({retakeCount})</span>
              </button>
            </div>

            <div className="text-[10px] text-ink-muted">
              คลิกคำ = ไปเฟรมนั้น · ดับเบิลคลิก = แก้คำสะกดไทย · คลิกขวา = เน้นสี
            </div>

            <div className="space-y-2">
              {timeline.captions.map((seg) => {
                const isActive =
                  timelineFrame >= seg.startFrame && timelineFrame < seg.endFrame;
                return (
                  <div
                    key={seg.id}
                    className={`rounded-xl p-2.5 border transition-colors ${
                      isActive
                        ? 'bg-accent-blue/12 border-accent-blue/50'
                        : 'apple-card'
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
                        <Trash2 className="w-3 h-3" strokeWidth={1.6} />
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
                              className="h-6 px-2 rounded-md bg-panel border border-accent-blue text-[12px] text-ink-primary outline-none w-24"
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
                            className={`px-1.5 py-0.5 rounded-md text-[12px] transition-colors ${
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
