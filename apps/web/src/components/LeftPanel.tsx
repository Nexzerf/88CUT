'use client';

import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  FolderPlus,
  Music,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Trash2,
  Type,
  Upload,
  Volume2,
} from 'lucide-react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import { getActiveProject, useStudioStore, type VaultAssetWithUrl } from '@/store/studio-store';
import type { AssetType, ProjectMediaItem } from '@/types/timeline';

interface LeftPanelProps {
  onRunAutoEdit: () => void;
}

const MediaClipCard: React.FC<{
  clip: ProjectMediaItem;
  onToggleRole: (id: string) => void;
  onDelete: (id: string) => void;
}> = ({ clip, onToggleRole, onDelete }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const src = `/api/media/${clip.filePath.split('/').map(encodeURIComponent).join('/')}`;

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
        <video
          ref={videoRef}
          src={src}
          muted
          preload="metadata"
          playsInline
          className="w-full h-full object-cover"
        />
        <button
          type="button"
          onClick={() => onToggleRole(clip.id)}
          title="Click to switch A-Roll / B-Roll"
          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide border ${
            clip.role === 'a-roll'
              ? 'bg-accent-blue/90 text-white border-accent-blue'
              : clip.role === 'b-roll'
                ? 'bg-accent-green/90 text-black border-accent-green'
                : 'bg-panel/85 text-ink-secondary border-hairline'
          }`}
        >
          {clip.role === 'a-roll' ? 'A-Roll' : clip.role === 'b-roll' ? 'B-Roll' : 'Auto'}
        </button>
        <span className="absolute bottom-1 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-white tabular-nums">
          {clip.durationSec.toFixed(1)}s
        </span>
      </div>
      <div className="px-2 py-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] text-ink-primary truncate" title={clip.name}>
            {clip.name}
          </div>
          <div className="text-[10px] text-ink-muted tabular-nums">
            {clip.width}×{clip.height} · {clip.fps}fps
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDelete(clip.id)}
          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-hover text-ink-muted hover:text-accent-red transition-opacity"
          title="Remove clip"
        >
          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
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

  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const setLeftCollapsed = useStudioStore((s) => s.setLeftCollapsed);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setStyles = useStudioStore((s) => s.setStyles);
  const setAssets = useStudioStore((s) => s.setAssets);
  const mutateTimeline = useStudioStore((s) => s.mutateTimeline);

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [vaultFilter, setVaultFilter] = useState<'all' | AssetType>('all');
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Reference Style Extractor state
  const [extractOpen, setExtractOpen] = useState(false);
  const [extractName, setExtractName] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractMessage, setExtractMessage] = useState<string | null>(null);
  const refFilesRef = useRef<HTMLInputElement>(null);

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

  async function handleMediaUpload(files: FileList | null) {
    if (!files || files.length === 0 || !activeProject) return;
    setUploadingMedia(true);
    try {
      const form = new FormData();
      Array.from(files).forEach((f) => form.append('files', f));
      const res = await fetch(`/api/projects/${activeProject.id}/media`, {
        method: 'POST',
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { project: typeof activeProject };
        upsertProject(data.project);
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleToggleRole(clipId: string) {
    if (!activeProject) return;
    const nextMedia = activeProject.media.map((m) =>
      m.id === clipId
        ? { ...m, role: (m.role === 'a-roll' ? 'b-roll' : 'a-roll') as ProjectMediaItem['role'] }
        : m,
    );
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media: nextMedia }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: typeof activeProject };
      upsertProject(data.project);
    }
  }

  async function handleDeleteClip(clipId: string) {
    if (!activeProject) return;
    const nextMedia = activeProject.media.filter((m) => m.id !== clipId);
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media: nextMedia }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: typeof activeProject };
      upsertProject(data.project);
    }
  }

  async function handleExtractStyle(e: React.FormEvent) {
    e.preventDefault();
    const files = refFilesRef.current?.files;
    if (!files || files.length === 0) return;
    setExtracting(true);
    setExtractMessage(null);
    try {
      const form = new FormData();
      if (extractName.trim()) form.append('name', extractName.trim());
      Array.from(files)
        .slice(0, 2)
        .forEach((f) => form.append('files', f));
      const res = await fetch('/api/styles/extract', { method: 'POST', body: form });
      const data = (await res.json()) as {
        style?: { id: string; name: string; slug: string };
        provider?: string;
        error?: string;
      };
      if (!res.ok || !data.style) {
        setExtractMessage(data.error || 'Extraction failed');
        return;
      }
      const listRes = await fetch('/api/styles');
      if (listRes.ok) {
        const listData = (await listRes.json()) as { styles: typeof styles };
        setStyles(listData.styles);
      }
      setExtractMessage(
        `Saved "${data.style.name}" (${data.provider}) · Inbox: storage/inbox/${data.style.slug}/`,
      );
      setExtractName('');
      if (refFilesRef.current) refFilesRef.current.value = '';
    } finally {
      setExtracting(false);
    }
  }

  async function handleVaultUpload(type: AssetType, files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadingAsset(true);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append('type', type);
        form.append('file', file);
        await fetch('/api/assets', { method: 'POST', body: form });
      }
      const res = await fetch('/api/assets');
      if (res.ok) {
        const data = (await res.json()) as { assets: VaultAssetWithUrl[] };
        setAssets(data.assets);
        await ensureVaultFontsLoaded(data.assets);
      }
    } finally {
      setUploadingAsset(false);
    }
  }

  async function handleDeleteAsset(id: string) {
    await fetch(`/api/assets/${id}`, { method: 'DELETE' });
    setAssets(assets.filter((a) => a.id !== id));
  }

  async function handleRescanBpm(id: string) {
    const res = await fetch(`/api/assets/${id}`, { method: 'POST' });
    if (res.ok) {
      const listRes = await fetch('/api/assets');
      if (listRes.ok) {
        const data = (await listRes.json()) as { assets: VaultAssetWithUrl[] };
        setAssets(data.assets);
      }
    }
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
    if (asset.type === 'lut') {
      mutateTimeline((tl) => ({
        ...tl,
        meta: { ...tl.meta, lutPath: asset.filePath },
      }));
    } else if (asset.type === 'font') {
      mutateTimeline((tl) => ({
        ...tl,
        meta: {
          ...tl.meta,
          captionStyle: {
            preset: tl.meta.captionStyle?.preset ?? 'pop-highlight',
            fontFamily: asset.name,
            headlineFontFamily: tl.meta.captionStyle?.headlineFontFamily ?? 'CMU',
            fontSize: tl.meta.captionStyle?.fontSize ?? 56,
            primaryColor: tl.meta.captionStyle?.primaryColor ?? '#FFFFFF',
            highlightColor: tl.meta.captionStyle?.highlightColor ?? '#FFD60A',
            strokeColor: tl.meta.captionStyle?.strokeColor ?? '#0A0A0C',
            positionYPercent: tl.meta.captionStyle?.positionYPercent ?? 74,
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
          volume: tl.bgmTrack?.volume ?? 0.14,
          duckedVolume: tl.bgmTrack?.duckedVolume ?? 0.05,
          bpm: asset.bpm,
          beatFrames: (asset.beatTimesSec ?? []).map((t) => Math.round(t * (tl.meta.fps || 30))),
          duckingWindows: tl.bgmTrack?.duckingWindows ?? [],
        },
      }));
    }
  }

  const filteredAssets =
    vaultFilter === 'all' ? assets : assets.filter((a) => a.type === vaultFilter);

  return (
    <aside className="w-[270px] shrink-0 bg-panel border-r border-hairline flex flex-col min-h-0 select-none">
      {/* Segmented Control + Collapse */}
      <div className="h-10 px-2 border-b border-hairline flex items-center justify-between gap-1.5">
        <div className="flex-1 grid grid-cols-3 rounded-md bg-elevated border border-hairline p-0.5">
          {(
            [
              ['media', 'Media'],
              ['styles', 'Styles'],
              ['vault', 'Vault'],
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
              className="block rounded-lg border border-dashed border-hairline bg-elevated/60 hover:bg-elevated px-3 py-4 text-center cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 mx-auto text-ink-secondary mb-1.5" strokeWidth={1.5} />
              <div className="text-[12px] font-medium text-ink-primary">
                {uploadingMedia ? 'Uploading footage…' : 'Drop A-Roll & B-Roll'}
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">MP4, MOV, WebM, MKV</div>
              <input
                type="file"
                multiple
                accept="video/*"
                className="hidden"
                onChange={(e) => void handleMediaUpload(e.target.files)}
              />
            </label>

            {activeProject && activeProject.media.length > 0 ? (
              <button
                type="button"
                onClick={onRunAutoEdit}
                disabled={autoEditStatus.running}
                className="w-full h-8 rounded-md bg-elevated hover:bg-hover border border-accent-blue/40 text-accent-blue text-[12px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <Scissors className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="tabular-nums">
                  {autoEditStatus.running
                    ? `${autoEditStatus.stage} · ${autoEditStatus.progress}%`
                    : 'Run Auto-Edit Director'}
                </span>
              </button>
            ) : null}

            <div className="space-y-2">
              {(activeProject?.media ?? []).map((clip) => (
                <MediaClipCard
                  key={clip.id}
                  clip={clip}
                  onToggleRole={(id) => void handleToggleRole(id)}
                  onDelete={(id) => void handleDeleteClip(id)}
                />
              ))}
              {(!activeProject || activeProject.media.length === 0) && (
                <div className="text-center py-6 text-[11px] text-ink-muted">
                  No clips in this project yet.
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* STYLES TAB */}
        {leftTab === 'styles' ? (
          <>
            <button
              type="button"
              onClick={() => setExtractOpen((o) => !o)}
              className="w-full h-8 rounded-md bg-elevated hover:bg-hover border border-hairline text-[12px] font-medium text-ink-primary flex items-center justify-center gap-1.5 transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              <span>Extract from Ref Video</span>
            </button>

            {extractOpen ? (
              <form
                onSubmit={(e) => void handleExtractStyle(e)}
                className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-2"
              >
                <div className="text-[11px] font-medium text-ink-secondary">
                  Upload 1–2 previously edited reference videos
                </div>
                <input
                  type="text"
                  placeholder="Style profile name (e.g. Fast Tech Thai)"
                  value={extractName}
                  onChange={(e) => setExtractName(e.target.value)}
                  className="w-full h-7 px-2 rounded bg-panel border border-hairline text-[12px] text-ink-primary outline-none focus:border-accent-blue"
                />
                <input
                  ref={refFilesRef}
                  type="file"
                  multiple
                  accept="video/*"
                  className="w-full text-[11px] text-ink-secondary file:mr-2 file:px-2 file:py-1 file:rounded file:border-0 file:bg-hover file:text-ink-primary"
                />
                <button
                  type="submit"
                  disabled={extracting}
                  className="w-full h-7 rounded bg-accent-blue text-white text-[12px] font-medium disabled:opacity-50"
                >
                  {extracting ? 'Extracting Blueprint…' : 'Analyze & Save Style'}
                </button>
                {extractMessage ? (
                  <div className="text-[11px] text-accent-green leading-snug">{extractMessage}</div>
                ) : null}
              </form>
            ) : null}

            <div className="space-y-2">
              {styles.map((style) => {
                const isSelected = activeProject?.styleId === style.id;
                return (
                  <div
                    key={style.id}
                    onClick={async () => {
                      if (!activeProject) return;
                      const res = await fetch(`/api/projects/${activeProject.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ styleId: style.id }),
                      });
                      if (res.ok) {
                        const d = (await res.json()) as { project: typeof activeProject };
                        upsertProject(d.project);
                      }
                    }}
                    className={`rounded-lg p-2.5 border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-accent-blue/10 border-accent-blue/50'
                        : 'bg-elevated border-hairline hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-ink-primary truncate">
                        {style.name}
                      </span>
                      <span className="text-[10px] tabular-nums text-ink-muted">
                        {style.aspectRatio}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-secondary mt-1 line-clamp-2 leading-relaxed">
                      {style.description}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-ink-muted">
                      <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline">
                        {style.pacing.jumpCutTightness}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline">
                        {style.captionStyle.preset}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-panel border border-hairline font-mono truncate max-w-full">
                        inbox/{style.slug}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : null}

        {/* VAULT TAB */}
        {leftTab === 'vault' ? (
          <>
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  ['all', 'All'],
                  ['bgm', 'BGM'],
                  ['sfx', 'SFX'],
                  ['font', 'Font'],
                  ['lut', 'LUT'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setVaultFilter(k)}
                  className={`py-1 rounded text-[10px] font-medium border transition-colors ${
                    vaultFilter === k
                      ? 'bg-hover border-hairline text-ink-primary'
                      : 'border-transparent text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['bgm', 'Add BGM', '.mp3,.wav,.m4a,.aac,.ogg'],
                  ['sfx', 'Add SFX', '.mp3,.wav,.m4a,.aac,.ogg'],
                  ['font', 'Add Font', '.ttf,.otf,.woff,.woff2'],
                  ['lut', 'Add LUT', '.cube'],
                ] as const
              ).map(([type, label, accept]) => (
                <label
                  key={type}
                  className="h-7 px-2 rounded bg-elevated hover:bg-hover border border-hairline text-[11px] text-ink-primary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Upload className="w-3 h-3 text-ink-secondary" strokeWidth={1.5} />
                  <span>{uploadingAsset ? '…' : label}</span>
                  <input
                    type="file"
                    multiple
                    accept={accept}
                    className="hidden"
                    onChange={(e) => void handleVaultUpload(type, e.target.files)}
                  />
                </label>
              ))}
            </div>

            <div className="space-y-1.5">
              {filteredAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="rounded-md bg-elevated border border-hairline p-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {asset.type === 'bgm' ? (
                      <Music className="w-3.5 h-3.5 text-accent-blue shrink-0" strokeWidth={1.5} />
                    ) : asset.type === 'sfx' ? (
                      <Volume2 className="w-3.5 h-3.5 text-accent-amber shrink-0" strokeWidth={1.5} />
                    ) : asset.type === 'font' ? (
                      <Type className="w-3.5 h-3.5 text-ink-secondary shrink-0" strokeWidth={1.5} />
                    ) : (
                      <Palette className="w-3.5 h-3.5 text-accent-green shrink-0" strokeWidth={1.5} />
                    )}
                    <div className="min-w-0">
                      <div
                        className="text-[12px] text-ink-primary truncate"
                        style={asset.type === 'font' ? { fontFamily: `"${asset.name}", sans-serif` } : undefined}
                      >
                        {asset.name}
                      </div>
                      <div className="text-[10px] text-ink-muted tabular-nums flex items-center gap-1.5">
                        <span className="uppercase">{asset.type}</span>
                        {asset.durationSec ? <span>{asset.durationSec.toFixed(1)}s</span> : null}
                        {asset.bpm ? (
                          <span className="text-accent-blue font-medium">{asset.bpm} BPM</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(asset.type === 'bgm' || asset.type === 'sfx') && (
                      <button
                        type="button"
                        onClick={() => toggleAudioPreview(asset)}
                        className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
                        title="Preview audio"
                      >
                        {playingAudioId === asset.id ? (
                          <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                      </button>
                    )}
                    {asset.type === 'bgm' && (
                      <button
                        type="button"
                        onClick={() => void handleRescanBpm(asset.id)}
                        className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
                        title="Scan BPM & Beat Grid"
                      >
                        <RefreshCw className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    )}
                    {(asset.type === 'bgm' || asset.type === 'font' || asset.type === 'lut') && (
                      <button
                        type="button"
                        onClick={() => applyVaultAssetToTimeline(asset)}
                        className="px-1.5 py-0.5 rounded bg-hover text-[10px] text-ink-primary hover:bg-accent-blue hover:text-white transition-colors"
                        title="Apply to current timeline"
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteAsset(asset.id)}
                      className="p-1 rounded hover:bg-hover text-ink-muted hover:text-accent-red"
                      title="Delete asset"
                    >
                      <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
              {filteredAssets.length === 0 ? (
                <div className="text-center py-6 text-[11px] text-ink-muted">
                  <Film className="w-4 h-4 mx-auto mb-1 opacity-50" strokeWidth={1.5} />
                  Upload your own BGM, SFX, Fonts, or .cube LUTs.
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </aside>
  );
};
