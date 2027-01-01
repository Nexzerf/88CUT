'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Type,
  Upload,
  Volume2,
} from 'lucide-react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import {
  clientGenerateId,
  deleteMediaBlob,
  probeBrowserVideo,
  resolveClipUrl,
  saveMediaBlob,
} from '@/lib/web-storage';
import { getActiveProject, useStudioStore, type VaultAssetWithUrl } from '@/store/studio-store';
import type { AssetType, ProjectMediaItem } from '@/types/timeline';

interface LeftPanelProps {
  onRunAutoEdit: () => void;
  mobileMode?: boolean;
}

const MediaClipCard: React.FC<{
  clip: ProjectMediaItem;
  index: number;
  total: number;
  onToggleRole: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onDelete: (id: string) => void;
}> = ({ clip, index, total, onToggleRole, onMove, onDelete }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const src = resolveClipUrl(clip);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const vid = videoRef.current;
    if (!vid || !vid.duration || Number.isNaN(vid.duration)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    vid.currentTime = ratio * vid.duration;
  };

  return (
    <div className="group apple-card overflow-hidden transition-colors hover:border-white/15">
      <div
        onMouseMove={handleMouseMove}
        className="relative h-[92px] bg-black cursor-ew-resize overflow-hidden"
      >
        {src ? (
          <video
            ref={videoRef}
            src={src}
            muted
            preload="metadata"
            playsInline
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[11px] text-ink-muted">
            Re-add video
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/70 to-transparent" />
        <button
          type="button"
          onClick={() => onToggleRole(clip.id)}
          title="คลิกสลับ A-Roll (คลิปพูดหลัก) / B-Roll (ภาพประกอบ)"
          className={`absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide backdrop-blur-md border transition-all ${
            clip.role === 'a-roll'
              ? 'bg-accent-blue/85 text-white border-white/20'
              : 'bg-accent-green/85 text-black border-white/25'
          }`}
        >
          {clip.role === 'a-roll' ? 'A-Roll' : 'B-Roll'}
        </button>
        <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-md text-[10px] font-mono text-white/95 tabular-nums">
          {clip.durationSec.toFixed(1)}s
        </span>
      </div>

      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <div className="text-[12px] font-medium text-ink-primary truncate" title={clip.name}>
            {index + 1}. {clip.name}
          </div>
          <div className="text-[10px] text-ink-muted tabular-nums mt-0.5">
            {clip.width}×{clip.height} · {(clip.sizeBytes / (1024 * 1024)).toFixed(1)} MB
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(clip.id, -1)}
            className="h-6 w-6 rounded-md hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink-primary disabled:opacity-25 transition-colors"
            title="Move Up"
          >
            <ArrowUp className="w-3 h-3" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(clip.id, 1)}
            className="h-6 w-6 rounded-md hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink-primary disabled:opacity-25 transition-colors"
            title="Move Down"
          >
            <ArrowDown className="w-3 h-3" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(clip.id)}
            className="h-6 w-6 rounded-md hover:bg-accent-red/15 flex items-center justify-center text-ink-muted hover:text-accent-red transition-colors"
            title="Remove clip"
          >
            <Trash2 className="w-3 h-3" strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </div>
  );
};

export const LeftPanel: React.FC<LeftPanelProps> = ({ onRunAutoEdit, mobileMode = false }) => {
  const leftTab = useStudioStore((s) => s.leftTab);
  const leftCollapsed = useStudioStore((s) => s.leftCollapsed);
  const activeProject = useStudioStore(getActiveProject);
  const styles = useStudioStore((s) => s.styles);
  const assets = useStudioStore((s) => s.assets);
  const settings = useStudioStore((s) => s.settings);
  const autoEditStatus = useStudioStore((s) => s.autoEditStatus);
  const scriptDraft = useStudioStore((s) => s.scriptDraft);

  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const setLeftCollapsed = useStudioStore((s) => s.setLeftCollapsed);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setAssets = useStudioStore((s) => s.setAssets);
  const setSettings = useStudioStore((s) => s.setSettings);
  const mutateTimeline = useStudioStore((s) => s.mutateTimeline);
  const setScriptDraft = useStudioStore((s) => s.setScriptDraft);

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showScriptBox, setShowScriptBox] = useState(false);
  const [vaultFilter, setVaultFilter] = useState<'all' | AssetType>('all');
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const currentAsr =
    settings?.asrEngine === 'whisper-th-fast' ? 'whisper-th-fast' : 'openthaigpt-2.1';

  function selectAsrEngine(engine: 'openthaigpt-2.1' | 'whisper-th-fast') {
    if (!settings) return;
    setSettings({ ...settings, asrEngine: engine });
  }

  if (leftCollapsed && !mobileMode) {
    return (
      <aside className="w-10 shrink-0 bg-panel border-r border-hairline flex flex-col items-center py-3">
        <button
          type="button"
          onClick={() => setLeftCollapsed(false)}
          title="Expand Media Panel"
          className="h-7 w-7 rounded-lg hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.6} />
        </button>
      </aside>
    );
  }

  async function handleMediaUpload(files: FileList | null) {
    if (!files || files.length === 0 || !activeProject) return;
    setUploadingMedia(true);
    setUploadError(null);

    try {
      const added: ProjectMediaItem[] = [];
      const hasExistingARoll = activeProject.media.some((m) => m.role === 'a-roll');

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const isVideo =
          file.type.startsWith('video/') ||
          /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(file.name);
        if (!isVideo) continue;

        const clipId = clientGenerateId('clip');
        const url = await saveMediaBlob(clipId, file);
        const probe = await probeBrowserVideo(file, url);

        const role: ProjectMediaItem['role'] =
          !hasExistingARoll && added.length === 0 ? 'a-roll' : 'b-roll';

        added.push({
          id: clipId,
          name: file.name,
          filePath: `idb://${clipId}`,
          mediaUrl: url,
          role,
          durationSec: probe.durationSec,
          width: probe.width,
          height: probe.height,
          fps: probe.fps,
          hasAudio: probe.hasAudio,
          sizeBytes: file.size,
        });
      }

      if (added.length === 0) {
        setUploadError('ไม่พบไฟล์วิดีโอที่รองรับ (รองรับ MP4, MOV, WebM, MKV)');
        return;
      }

      upsertProject({
        ...activeProject,
        media: [...activeProject.media, ...added],
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'เพิ่มคลิปไม่สำเร็จ');
    } finally {
      setUploadingMedia(false);
      if (mediaInputRef.current) mediaInputRef.current.value = '';
    }
  }

  function handleToggleRole(clipId: string) {
    if (!activeProject) return;
    const nextMedia = activeProject.media.map((m) =>
      m.id === clipId
        ? { ...m, role: (m.role === 'a-roll' ? 'b-roll' : 'a-roll') as ProjectMediaItem['role'] }
        : m,
    );
    upsertProject({ ...activeProject, media: nextMedia, updatedAt: new Date().toISOString() });
  }

  function handleMoveClip(clipId: string, dir: -1 | 1) {
    if (!activeProject) return;
    const idx = activeProject.media.findIndex((m) => m.id === clipId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= activeProject.media.length) return;
    const next = [...activeProject.media];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    upsertProject({ ...activeProject, media: next, updatedAt: new Date().toISOString() });
  }

  async function handleDeleteClip(clipId: string) {
    if (!activeProject) return;
    await deleteMediaBlob(clipId);
    const nextMedia = activeProject.media.filter((m) => m.id !== clipId);
    upsertProject({ ...activeProject, media: nextMedia, updatedAt: new Date().toISOString() });
  }

  async function handleVaultUpload(type: AssetType, files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadingAsset(true);
    try {
      const nextAssets = [...assets];
      for (const file of Array.from(files)) {
        const id = clientGenerateId(type);
        const url = await saveMediaBlob(id, file);
        nextAssets.push({
          id,
          type,
          name: file.name.replace(/\.[^.]+$/, ''),
          filePath: `idb://${id}`,
          url,
          tags: [type, 'custom'],
          createdAt: new Date().toISOString(),
        });
      }
      setAssets(nextAssets);
      await ensureVaultFontsLoaded(nextAssets);
    } finally {
      setUploadingAsset(false);
    }
  }

  async function handleDeleteAsset(id: string) {
    if (id.startsWith('builtin-')) return;
    await deleteMediaBlob(id);
    setAssets(assets.filter((a) => a.id !== id));
  }

  function toggleAudioPreview(asset: VaultAssetWithUrl) {
    if (playingAudioId === asset.id) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    if (!audioPlayerRef.current) {
      audioPlayerRef.current = new Audio();
      audioPlayerRef.current.onended = () => setPlayingAudioId(null);
    }
    audioPlayerRef.current.src = asset.url;
    void audioPlayerRef.current.play();
    setPlayingAudioId(asset.id);
  }

  function applyVaultAssetToTimeline(asset: VaultAssetWithUrl) {
    if (asset.type === 'font') {
      mutateTimeline((tl) => ({
        ...tl,
        meta: {
          ...tl.meta,
          captionStyle: {
            preset: tl.meta.captionStyle?.preset ?? 'camt-brand',
            fontFamily: asset.name,
            headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
            fontSize: tl.meta.captionStyle?.fontSize ?? 54,
            primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
            highlightColor: tl.meta.captionStyle?.highlightColor ?? '#6D28D9',
            strokeColor: tl.meta.captionStyle?.strokeColor ?? '#EA580C',
            positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 75,
            maxWordsPerLine: tl.meta.captionStyle?.maxWordsPerLine ?? 5,
          },
        },
      }));
    } else if (asset.type === 'bgm') {
      mutateTimeline((tl) => ({
        ...tl,
        bgmTrack: {
          assetId: asset.id,
          src: asset.url,
          volume: tl.bgmTrack?.volume ?? 0.16,
          duckedVolume: tl.bgmTrack?.duckedVolume ?? 0.055,
          bpm: asset.bpm ?? 118,
          beatFrames: (asset.beatTimesSec ?? []).map((t) => Math.round(t * (tl.meta.fps || 30))),
          duckingWindows: tl.bgmTrack?.duckingWindows ?? [],
        },
      }));
    } else if (asset.type === 'sfx') {
      const currentFrame = useStudioStore.getState().currentFrame;
      mutateTimeline((tl) => ({
        ...tl,
        sfxEvents: [
          ...tl.sfxEvents,
          {
            id: clientGenerateId('sfx'),
            assetId: asset.id,
            src: asset.url,
            startFrame: Math.max(0, currentFrame),
            volume: 0.72,
          },
        ],
      }));
    }
  }

  const mediaList = activeProject?.media ?? [];
  const aRollCount = mediaList.filter((m) => m.role === 'a-roll').length;
  const bRollCount = mediaList.filter((m) => m.role === 'b-roll').length;
  const filteredAssets =
    vaultFilter === 'all' ? assets : assets.filter((a) => a.type === vaultFilter);

  return (
    <aside
      className={`${
        mobileMode ? 'w-full flex-1' : 'w-[292px] shrink-0 border-r border-hairline'
      } bg-panel flex flex-col min-h-0 select-none`}
    >
      {/* Header Segmented Control */}
      <div className="h-11 px-3 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
        <div className="flex-1 apple-segmented grid grid-cols-3">
          {(
            [
              ['media', 'Media'],
              ['styles', 'Styles'],
              ['vault', 'Audio'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLeftTab(key)}
              className={`py-1 text-[11px] font-medium rounded-[7px] transition-all ${
                leftTab === key
                  ? 'apple-segmented-active'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {!mobileMode ? (
          <button
            type="button"
            onClick={() => setLeftCollapsed(true)}
            title="Collapse Panel"
            className="h-7 w-7 rounded-lg hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink-primary transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        ) : null}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto touch-scroll p-3.5 space-y-3">
        {/* MEDIA TAB */}
        {leftTab === 'media' ? (
          <>
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleMediaUpload(e.dataTransfer.files);
              }}
              className="block rounded-xl border border-dashed border-hairline bg-elevated/50 hover:bg-elevated active:bg-hover px-3.5 py-3.5 text-center cursor-pointer transition-all"
            >
              <div className="h-8 w-8 mx-auto mb-1.5 rounded-full bg-hover/80 flex items-center justify-center text-ink-secondary">
                <Upload className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <div className="text-[12px] font-semibold text-ink-primary">
                {uploadingMedia
                  ? 'กำลังนำเข้าคลิป...'
                  : mediaList.length > 0
                    ? 'เพิ่มคลิป A-Roll / B-Roll'
                    : mobileMode
                      ? 'เลือกคลิปจากเครื่อง หรือถ่ายทันที'
                      : 'วางไฟล์วิดีโอทั้งหมดที่นี่'}
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">
                เลือกได้หลายคลิปพร้อมกัน · MP4, MOV, WebM
              </div>
              <input
                ref={mediaInputRef}
                type="file"
                multiple
                accept="video/*"
                className="hidden"
                onChange={(e) => void handleMediaUpload(e.target.files)}
              />
            </label>

            {uploadError ? (
              <div className="px-3 py-2 rounded-xl bg-accent-red/12 border border-accent-red/30 text-[11px] text-accent-red">
                {uploadError}
              </div>
            ) : null}

            {mediaList.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-ink-secondary px-0.5 tabular-nums">
                  <span>
                    {mediaList.length} คลิป ({aRollCount} A-Roll · {bRollCount} B-Roll)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowScriptBox((v) => !v)}
                    className="text-accent-blue hover:underline font-medium"
                  >
                    {showScriptBox ? 'ซ่อนสคริปต์' : '+ สคริปต์เอง'}
                  </button>
                </div>

                {/* 1-Tap Urgent Shoot ASR Speed Switcher */}
                <div className="apple-segmented grid grid-cols-2">
                  <button
                    type="button"
                    onClick={() => selectAsrEngine('openthaigpt-2.1')}
                    className={`py-1 px-2 text-[10px] font-medium rounded-[7px] transition-all truncate ${
                      currentAsr === 'openthaigpt-2.1'
                        ? 'apple-segmented-active'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    OpenThai2.1 #1 (แม่นสุด)
                  </button>
                  <button
                    type="button"
                    onClick={() => selectAsrEngine('whisper-th-fast')}
                    className={`py-1 px-2 text-[10px] font-medium rounded-[7px] transition-all truncate ${
                      currentAsr === 'whisper-th-fast'
                        ? 'apple-segmented-active'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    Fast Mode (งานรีบไวสุด)
                  </button>
                </div>

                {showScriptBox ? (
                  <div className="apple-card p-2.5 space-y-1.5">
                    <div className="text-[10px] font-medium text-ink-secondary">
                      สคริปต์ซับไทย (1 บรรทัด = 1 ซับ · เว้นว่างเพื่อใช้ AI ฟังเสียงอัตโนมัติ)
                    </div>
                    <textarea
                      value={scriptDraft}
                      onChange={(e) => setScriptDraft(e.target.value)}
                      rows={3}
                      placeholder="พิมพ์หรือวางบทพูดที่นี่..."
                      className="w-full rounded-lg bg-panel border border-hairline px-2.5 py-1.5 text-[11px] text-ink-primary placeholder:text-ink-muted outline-none focus:border-accent-blue resize-none"
                    />
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={onRunAutoEdit}
                  disabled={autoEditStatus.running}
                  className="w-full py-2.5 px-3 rounded-xl apple-btn-primary disabled:opacity-45 flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="text-[12px] font-semibold flex items-center gap-1.5 tabular-nums">
                    <Scissors className="w-3.5 h-3.5" strokeWidth={1.8} />
                    {autoEditStatus.running
                      ? `${autoEditStatus.stage} · ${autoEditStatus.progress}%`
                      : 'Auto-Edit พร้อมส่ง'}
                  </span>
                  <span className="text-[10px] text-white/80 flex items-center gap-1">
                    <Cpu className="w-2.5 h-2.5" strokeWidth={1.8} />
                    {currentAsr === 'whisper-th-fast'
                      ? 'Whisper Fast · SFX · BGM · Stickers'
                      : 'OpenThai2.1 #1 VISAI · SFX · BGM · Stickers'}
                  </span>
                </button>
              </div>
            ) : null}

            <div className="space-y-2.5 pt-0.5">
              {mediaList.map((clip, idx) => (
                <MediaClipCard
                  key={clip.id}
                  clip={clip}
                  index={idx}
                  total={mediaList.length}
                  onToggleRole={handleToggleRole}
                  onMove={handleMoveClip}
                  onDelete={(id) => void handleDeleteClip(id)}
                />
              ))}
              {mediaList.length === 0 && (
                <div className="text-center py-6 px-2 text-[11px] text-ink-muted leading-relaxed">
                  เลือกคลิปพูดหลัก (A-Roll) และภาพประกอบ (B-Roll) ให้ครบก่อน แล้วกด{' '}
                  <span className="text-ink-secondary font-medium">Auto-Edit พร้อมส่ง</span>
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* STYLES TAB */}
        {leftTab === 'styles' ? (
          <div className="space-y-2.5">
            <div className="text-[11px] text-ink-secondary px-0.5">
              พรีเซ็ตพร้อมฟอนต์ CMU &amp; LINE Seed Sans TH
            </div>
            {styles.map((st) => {
              const isSelected = activeProject?.styleId === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    if (!activeProject) return;
                    const nextTl = activeProject.timeline
                      ? {
                          ...activeProject.timeline,
                          meta: {
                            ...activeProject.timeline.meta,
                            styleId: st.id,
                            captionStyle: st.captionStyle,
                          },
                          outroCard: activeProject.timeline.outroCard
                            ? { ...activeProject.timeline.outroCard, enabled: st.outroEnabled }
                            : {
                                enabled: st.outroEnabled,
                                durationFrames: 45,
                                imageSrc: '/brand/camt-logo.png',
                              },
                        }
                      : null;
                    upsertProject({
                      ...activeProject,
                      styleId: st.id,
                      timeline: nextTl,
                      updatedAt: new Date().toISOString(),
                    });
                  }}
                  className={`w-full text-left rounded-xl p-3 border transition-all ${
                    isSelected
                      ? 'bg-accent-blue/12 border-accent-blue/60 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                      : 'apple-card hover:bg-hover/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-ink-primary truncate">
                      {st.name}
                    </span>
                    <span className="text-[10px] text-ink-muted tabular-nums">
                      {st.aspectRatio}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-secondary mt-1 line-clamp-2 leading-relaxed">
                    {st.description}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1 text-[10px] text-ink-secondary">
                    <span className="px-2 py-0.5 rounded-full bg-panel border border-hairline">
                      {st.captionStyle.preset}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-panel border border-hairline">
                      {st.captionStyle.fontFamily}
                    </span>
                    {st.outroEnabled ? (
                      <span className="px-2 py-0.5 rounded-full bg-accent-amber/15 text-accent-amber">
                        CAMT Outro
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* AUDIO & FONTS VAULT TAB */}
        {leftTab === 'vault' ? (
          <>
            <div className="apple-segmented grid grid-cols-4">
              {(['all', 'sfx', 'bgm', 'font'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setVaultFilter(f)}
                  className={`py-1 text-[10px] font-medium uppercase rounded-[7px] transition-all ${
                    vaultFilter === f
                      ? 'apple-segmented-active'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['sfx', 'SFX', 'audio/*'],
                  ['bgm', 'BGM', 'audio/*'],
                  ['font', 'Font', '.ttf,.otf,.woff2'],
                ] as const
              ).map(([type, label, accept]) => (
                <label
                  key={type}
                  className="h-7 rounded-lg apple-btn-secondary text-[11px] font-medium text-ink-secondary hover:text-ink-primary flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" strokeWidth={1.6} />
                  <span>{uploadingAsset ? '...' : label}</span>
                  <input
                    type="file"
                    accept={accept}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleVaultUpload(type, e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}
            </div>

            <div className="space-y-1.5">
              {filteredAssets.map((asset) => {
                const isAudio = asset.type === 'sfx' || asset.type === 'bgm';
                const isPlayingThis = playingAudioId === asset.id;
                return (
                  <div
                    key={asset.id}
                    className="apple-card px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isAudio ? (
                        <button
                          type="button"
                          onClick={() => toggleAudioPreview(asset)}
                          className="h-7 w-7 rounded-full bg-panel border border-hairline flex items-center justify-center text-ink-primary hover:bg-hover shrink-0 transition-colors"
                          title="Preview sound"
                        >
                          {isPlayingThis ? (
                            <Pause className="w-3 h-3" strokeWidth={1.7} />
                          ) : (
                            <Play className="w-3 h-3 ml-0.5" strokeWidth={1.7} />
                          )}
                        </button>
                      ) : (
                        <div className="h-7 w-7 rounded-full bg-panel border border-hairline flex items-center justify-center text-ink-secondary shrink-0">
                          {asset.type === 'font' ? (
                            <Type className="w-3 h-3" strokeWidth={1.6} />
                          ) : (
                            <Volume2 className="w-3 h-3" strokeWidth={1.6} />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-ink-primary truncate">
                          {asset.name}
                        </div>
                        <div className="text-[10px] text-ink-muted flex items-center gap-1.5 tabular-nums">
                          <span className="uppercase">{asset.type}</span>
                          {asset.bpm ? (
                            <span className="text-accent-blue">{asset.bpm} BPM</span>
                          ) : null}
                          {asset.durationSec ? <span>{asset.durationSec.toFixed(1)}s</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => applyVaultAssetToTimeline(asset)}
                        className="px-2 py-1 rounded-md apple-btn-secondary text-[10px] font-medium"
                      >
                        {asset.type === 'sfx' ? '+ ใส่' : 'ใช้'}
                      </button>
                      {!asset.id.startsWith('builtin-') ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAsset(asset.id)}
                          className="p-1 rounded-md hover:bg-accent-red/15 text-ink-muted hover:text-accent-red"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </aside>
  );
};
