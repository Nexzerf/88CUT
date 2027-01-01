'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Music,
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
    <div className="group rounded-lg bg-elevated border border-hairline overflow-hidden">
      <div
        onMouseMove={handleMouseMove}
        className="relative h-24 bg-black/80 cursor-ew-resize overflow-hidden"
      >
        {src ? (
          <video
            ref={videoRef}
            src={src}
            muted
            preload="metadata"
            playsInline
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[10px] text-ink-muted">
            Re-add file
          </div>
        )}
        <button
          type="button"
          onClick={() => onToggleRole(clip.id)}
          title="คลิกเพื่อสลับ A-Roll (คลิปพูดหลัก) / B-Roll (ภาพประกอบ)"
          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide border transition-colors ${
            clip.role === 'a-roll'
              ? 'bg-accent-blue text-white border-accent-blue'
              : 'bg-accent-green text-black border-accent-green'
          }`}
        >
          {clip.role === 'a-roll' ? 'A-Roll · หลัก' : 'B-Roll · ซ้อน'}
        </button>
        <span className="absolute bottom-1 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-white tabular-nums">
          {clip.durationSec.toFixed(1)}s
        </span>
      </div>
      <div className="px-2 py-1.5 flex items-center justify-between gap-1">
        <div className="min-w-0">
          <div className="text-[11px] text-ink-primary truncate" title={clip.name}>
            {index + 1}. {clip.name}
          </div>
          <div className="text-[10px] text-ink-muted tabular-nums">
            {clip.width}×{clip.height} · {(clip.sizeBytes / (1024 * 1024)).toFixed(1)} MB
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(clip.id, -1)}
            className="p-1 rounded hover:bg-hover text-ink-muted hover:text-ink-primary disabled:opacity-25"
            title="Move Up"
          >
            <ArrowUp className="w-3 h-3" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(clip.id, 1)}
            className="p-1 rounded hover:bg-hover text-ink-muted hover:text-ink-primary disabled:opacity-25"
            title="Move Down"
          >
            <ArrowDown className="w-3 h-3" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(clip.id)}
            className="p-1 rounded hover:bg-hover text-ink-muted hover:text-accent-red"
            title="Remove clip"
          >
            <Trash2 className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </div>
  );
};

export const LeftPanel: React.FC<LeftPanelProps> = ({ onRunAutoEdit }) => {
  const leftTab = useStudioStore((s) => s.leftTab);
  const leftCollapsed = useStudioStore((s) => s.leftCollapsed);
  const activeProject = useStudioStore(getActiveProject);
  const styles = useStudioStore((s) => s.styles);
  const assets = useStudioStore((s) => s.assets);
  const autoEditStatus = useStudioStore((s) => s.autoEditStatus);
  const scriptDraft = useStudioStore((s) => s.scriptDraft);

  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const setLeftCollapsed = useStudioStore((s) => s.setLeftCollapsed);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setAssets = useStudioStore((s) => s.setAssets);
  const mutateTimeline = useStudioStore((s) => s.mutateTimeline);
  const setScriptDraft = useStudioStore((s) => s.setScriptDraft);

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [vaultFilter, setVaultFilter] = useState<'all' | AssetType>('all');
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  if (leftCollapsed) {
    return (
      <aside className="w-9 shrink-0 bg-panel border-r border-hairline flex flex-col items-center py-2">
        <button
          type="button"
          onClick={() => setLeftCollapsed(false)}
          title="Expand Media Panel"
          className="p-1.5 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </aside>
    );
  }

  /**
   * Multi-clip local browser ingestion (IndexedDB + ObjectURL).
   * Never auto-starts editing before the user finishes adding all A-Roll + B-Roll clips!
   */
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

        // Smart default: first clip in project = A-Roll, additional clips = B-Roll (user can toggle anytime!)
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
      // CRITICAL: always reset file input so user can add more clips repeatedly!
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
    <aside className="w-[278px] shrink-0 bg-panel border-r border-hairline flex flex-col min-h-0 select-none">
      {/* Segmented Control + Collapse */}
      <div className="h-10 px-2 border-b border-hairline flex items-center justify-between gap-1.5">
        <div className="flex-1 grid grid-cols-3 rounded-md bg-elevated border border-hairline p-0.5">
          {(
            [
              ['media', 'Media'],
              ['styles', 'Styles'],
              ['vault', 'SFX/BGM'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLeftTab(key)}
              className={`py-0.5 text-[11px] font-medium rounded transition-colors ${
                leftTab === key
                  ? 'bg-hover text-ink-primary'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setLeftCollapsed(true)}
          title="Collapse Panel"
          className="p-1 rounded hover:bg-hover text-ink-muted hover:text-ink-primary"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
        {/* MEDIA TAB */}
        {leftTab === 'media' ? (
          <>
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleMediaUpload(e.dataTransfer.files);
              }}
              className="block rounded-lg border border-dashed border-hairline bg-elevated/60 hover:bg-elevated px-3 py-3.5 text-center cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 mx-auto text-ink-secondary mb-1" strokeWidth={1.5} />
              <div className="text-[12px] font-medium text-ink-primary">
                {uploadingMedia
                  ? 'กำลังเพิ่มคลิป...'
                  : mediaList.length > 0
                    ? '+ เพิ่มคลิป A-Roll / B-Roll อีก'
                    : 'ลากหรือเลือกหลายคลิปได้เลย'}
              </div>
              <div className="text-[10px] text-ink-muted mt-0.5">
                ใส่ได้ไม่จำกัดไฟล์ · MP4, MOV, WebM (ไม่ตัดเองจนกว่าจะกด)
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
              <div className="px-2.5 py-1.5 rounded-md bg-accent-red/10 border border-accent-red/30 text-[11px] text-accent-red">
                {uploadError}
              </div>
            ) : null}

            {mediaList.length > 0 ? (
              <>
                <div className="flex items-center justify-between text-[11px] text-ink-secondary px-0.5 tabular-nums">
                  <span>
                    ทั้งหมด <strong className="text-ink-primary">{mediaList.length}</strong> คลิป
                  </span>
                  <span>
                    A-Roll: {aRollCount} · B-Roll: {bRollCount}
                  </span>
                </div>

                {/* Optional Script Box for Instant Accurate Thai Subtitles */}
                <div className="rounded-lg bg-elevated border border-hairline p-2 space-y-1">
                  <div className="text-[10px] font-medium text-ink-secondary">
                    สคริปต์ซับไทย (ไม่บังคับ · 1 บรรทัด = 1 ซับ)
                  </div>
                  <textarea
                    value={scriptDraft}
                    onChange={(e) => setScriptDraft(e.target.value)}
                    rows={2}
                    placeholder="วางบทพูดไทยที่นี่ หรือใส่ Gemini Key ใน Settings เพื่อถอดเสียงอัตโนมัติ..."
                    className="w-full rounded bg-panel border border-hairline px-2 py-1 text-[11px] text-ink-primary placeholder:text-ink-muted outline-none focus:border-accent-blue resize-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={onRunAutoEdit}
                  disabled={autoEditStatus.running}
                  className="w-full h-9 rounded-md bg-accent-blue hover:bg-accent-blue/90 text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="tabular-nums">
                    {autoEditStatus.running
                      ? `${autoEditStatus.stage} · ${autoEditStatus.progress}%`
                      : 'Auto-Edit พร้อมส่ง (SFX + BGM)'}
                  </span>
                </button>
              </>
            ) : null}

            <div className="space-y-2">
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
                <div className="text-center py-5 text-[11px] text-ink-muted leading-relaxed">
                  เลือกคลิปพูดหลัก (A-Roll) + คลิปภาพประกอบ (B-Roll)
                  <br />
                  ให้ครบก่อน แล้วค่อยกด <strong className="text-ink-secondary">Auto-Edit พร้อมส่ง</strong>
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* STYLES TAB */}
        {leftTab === 'styles' ? (
          <div className="space-y-2">
            <div className="text-[11px] text-ink-secondary px-0.5">
              สไตล์สำเร็จรูปพร้อมฟอนต์ CMU &amp; LINE Seed Sans TH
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
                  className={`w-full text-left rounded-lg p-2.5 border transition-colors ${
                    isSelected
                      ? 'bg-accent-blue/10 border-accent-blue/50'
                      : 'bg-elevated border-hairline hover:bg-hover'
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
                  <p className="text-[11px] text-ink-secondary mt-1 line-clamp-2">
                    {st.description}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-ink-muted">
                    <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline">
                      {st.captionStyle.preset}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline">
                      {st.captionStyle.fontFamily}
                    </span>
                    {st.outroEnabled ? (
                      <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline text-accent-amber">
                        CAMT Outro
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* VAULT TAB (Built-in SFX + BGM + Custom Uploads) */}
        {leftTab === 'vault' ? (
          <>
            <div className="grid grid-cols-4 gap-1 rounded-md bg-elevated border border-hairline p-0.5">
              {(['all', 'sfx', 'bgm', 'font'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setVaultFilter(f)}
                  className={`py-0.5 text-[10px] font-medium uppercase rounded ${
                    vaultFilter === f
                      ? 'bg-hover text-ink-primary'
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
                  ['sfx', 'Add SFX', 'audio/*'],
                  ['bgm', 'Add BGM', 'audio/*'],
                  ['font', 'Add Font', '.ttf,.otf,.woff2'],
                ] as const
              ).map(([type, label, accept]) => (
                <label
                  key={type}
                  className="h-7 rounded-md bg-elevated hover:bg-hover border border-hairline text-[10px] font-medium text-ink-secondary hover:text-ink-primary flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" strokeWidth={1.5} />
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
                    className="rounded-md bg-elevated border border-hairline px-2 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isAudio ? (
                        <button
                          type="button"
                          onClick={() => toggleAudioPreview(asset)}
                          className="h-6 w-6 rounded bg-panel border border-hairline flex items-center justify-center text-ink-primary hover:bg-hover shrink-0"
                          title="Preview sound"
                        >
                          {isPlayingThis ? (
                            <Pause className="w-3 h-3" strokeWidth={1.5} />
                          ) : (
                            <Play className="w-3 h-3" strokeWidth={1.5} />
                          )}
                        </button>
                      ) : (
                        <div className="h-6 w-6 rounded bg-panel border border-hairline flex items-center justify-center text-ink-secondary shrink-0">
                          {asset.type === 'font' ? (
                            <Type className="w-3 h-3" strokeWidth={1.5} />
                          ) : (
                            <Volume2 className="w-3 h-3" strokeWidth={1.5} />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] text-ink-primary truncate">{asset.name}</div>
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
                        className="px-1.5 py-0.5 rounded bg-panel border border-hairline text-[10px] text-ink-primary hover:bg-hover"
                        title="ใส่ลงไทม์ไลน์"
                      >
                        {asset.type === 'sfx' ? '+ ใส่' : 'ใช้'}
                      </button>
                      {!asset.id.startsWith('builtin-') ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAsset(asset.id)}
                          className="p-1 rounded hover:bg-hover text-ink-muted hover:text-accent-red"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.5} />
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
