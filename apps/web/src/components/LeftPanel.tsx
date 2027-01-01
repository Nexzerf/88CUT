'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Music, PanelLeftClose, PanelLeftOpen, Pause, Play, Plus, Trash2, Type } from 'lucide-react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import { getTimelineSpan } from '@/lib/timeline-math';
import { applyStyle } from '@/lib/studio-actions';
import { clientGenerateId, saveMediaBlob } from '@/lib/web-storage';
import { getActiveProject, useStudioStore, type LeftTab, type VaultAssetWithUrl } from '@/store/studio-store';
import type { AssetType } from '@/types/timeline';
import { ClipsPanel } from './ClipsPanel';
import { FilePick } from './ui/FilePick';
import { Segmented } from './ui/Segmented';

const TABS: Array<{ value: LeftTab; label: string }> = [
  { value: 'media', label: 'คลิป' },
  { value: 'styles', label: 'สไตล์' },
  { value: 'vault', label: 'คลังเสียง' },
];

export const StylesPane: React.FC = () => {
  const styles = useStudioStore((s) => s.styles);
  const activeId = useStudioStore((s) => getActiveProject(s)?.styleId);
  return (
    <div className="pane-scroll min-h-0 flex-1 space-y-2 p-3.5" role="radiogroup" aria-label="สไตล์การตัด">
      {styles.map((st) => {
        const on = st.id === activeId;
        return (
          <button
            key={st.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => applyStyle(st.id)}
            className={`card press flex w-full items-start gap-3 p-3.5 text-left ${on ? 'ring-2 ring-accent-blue' : 'hover:bg-hover'}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{st.name}</span>
              <span className="mt-1 block text-[12px] leading-relaxed text-ink-secondary">{st.description}</span>
              <span className="mt-2.5 flex items-center gap-1.5" aria-hidden>
                {[st.captionStyle.primaryColor, st.captionStyle.strokeColor, st.captionStyle.highlightColor].map((c) => (
                  <span key={c} className="h-4 w-4 rounded-full border border-hairline" style={{ backgroundColor: c }} />
                ))}
                <span className="ml-1 text-[12px] text-ink-muted">{st.captionStyle.fontFamily}</span>
              </span>
            </span>
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${on ? 'bg-accent-fill' : 'border border-hairline'}`}>
              {on ? <Check className="h-3 w-3 text-white" strokeWidth={3.4} /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
};

const UPLOADS: Record<'sfx' | 'bgm' | 'font', { label: string; accept: string }> = {
  bgm: { label: 'เพลง', accept: 'audio/*' },
  sfx: { label: 'เสียงเอฟเฟกต์', accept: 'audio/*' },
  font: { label: 'ฟอนต์', accept: '.ttf,.otf,.woff,.woff2' },
};

export const VaultPane: React.FC = () => {
  const assets = useStudioStore((s) => s.assets);
  const setAssets = useStudioStore((s) => s.setAssets);
  const mutate = useStudioStore((s) => s.mutateTimeline);
  const notify = useStudioStore((s) => s.notify);
  const hasTimeline = useStudioStore((s) => !!getActiveProject(s)?.timeline);
  const [kind, setKind] = useState<'sfx' | 'bgm' | 'font'>('bgm');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const upload = async (type: AssetType, files: File[]) => {
    setBusy(true);
    try {
      const added: VaultAssetWithUrl[] = [];
      for (const file of files) {
        const id = clientGenerateId(type);
        const { url } = await saveMediaBlob(id, file);
        added.push({
          id,
          type,
          name: file.name.replace(/\.[^.]+$/, ''),
          filePath: `idb://${id}`,
          url,
          tags: [type, 'custom'],
          createdAt: new Date().toISOString(),
        });
      }
      const next = [...useStudioStore.getState().assets, ...added];
      setAssets(next);
      await ensureVaultFontsLoaded(next);
    } finally {
      setBusy(false);
    }
  };

  const preview = (a: VaultAssetWithUrl) => {
    audio.current ??= new Audio();
    const el = audio.current;
    if (playing === a.id) {
      el.pause();
      setPlaying(null);
      return;
    }
    el.onended = () => setPlaying(null);
    el.src = a.url;
    setPlaying(a.id);
    el.play().catch(() => setPlaying(null));
  };

  const use = (a: VaultAssetWithUrl) => {
    mutate((tl) => {
      if (a.type === 'font') {
        if (!tl.meta.captionStyle) return tl;
        return { ...tl, meta: { ...tl.meta, captionStyle: { ...tl.meta.captionStyle, fontFamily: a.name } } };
      }
      if (a.type === 'bgm') {
        return {
          ...tl,
          bgmTrack: {
            assetId: a.id,
            src: a.url,
            volume: tl.bgmTrack?.volume ?? 0.14,
            duckedVolume: tl.bgmTrack?.duckedVolume ?? 0.056,
            bpm: a.bpm,
            beatFrames: (a.beatTimesSec ?? []).map((t) => Math.round(t * tl.meta.fps)),
            duckingWindows:
              tl.bgmTrack?.duckingWindows ?? tl.captions.map((c) => ({ startFrame: c.startFrame, endFrame: c.endFrame })),
          },
        };
      }
      // Events are stored relative to the body, which starts after the hook.
      const at = useStudioStore.getState().currentFrame - getTimelineSpan(tl).hookFrames;
      return {
        ...tl,
        sfxEvents: [
          ...tl.sfxEvents,
          { id: clientGenerateId('sfx'), assetId: a.id, src: a.url, startFrame: Math.max(0, at), volume: 0.5 },
        ],
      };
    });
    notify('success', a.type === 'sfx' ? `ใส่ ${a.name} ตรงเส้นเวลาแล้ว` : `ใช้ ${a.name} แล้ว`);
  };

  const shown = assets.filter((a) => a.type === kind);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2.5 px-3.5 pt-3.5">
        <Segmented
          value={kind}
          options={[
            { value: 'bgm', label: 'เพลง' },
            { value: 'sfx', label: 'เอฟเฟกต์' },
            { value: 'font', label: 'ฟอนต์' },
          ]}
          onChange={setKind}
          ariaLabel="ประเภทไฟล์ในคลัง"
        />
        <FilePick
          accept={UPLOADS[kind].accept}
          multiple
          disabled={busy}
          onFiles={(f) => void upload(kind, f)}
          className="press flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-fill/12 text-[13px] font-medium text-accent-blue hover:bg-fill/20 max-lg:text-[15px]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.4} /> {busy ? 'กำลังเพิ่ม' : `เพิ่ม${UPLOADS[kind].label}ของฉัน`}
        </FilePick>
      </div>
      <ul className="pane-scroll min-h-0 flex-1 space-y-1.5 p-3.5">
        {shown.map((a) => (
          <li key={a.id} className="card flex h-14 items-center gap-2.5 pl-2.5 pr-2">
            {a.type === 'font' ? (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill/20 text-ink-secondary">
                <Type className="h-4 w-4" />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => preview(a)}
                aria-label={`${playing === a.id ? 'หยุด' : 'ฟัง'} ${a.name}`}
                className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill/20 hover:bg-fill/30"
              >
                {playing === a.id ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}
              </button>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium" style={a.type === 'font' ? { fontFamily: `"${a.name}"` } : undefined}>
                {a.name}
              </div>
              {a.durationSec ? (
                <div className="text-[11px] tabular-nums text-ink-muted">
                  {a.durationSec.toFixed(1)} วินาที{a.bpm ? ` · ${a.bpm} BPM` : ''}
                </div>
              ) : null}
            </div>
            {!a.builtin && !a.id.startsWith('builtin-') ? (
              <button
                type="button"
                aria-label={`ลบ ${a.name}`}
                onClick={() => setAssets(assets.filter((x) => x.id !== a.id))}
                className="btn-icon h-8 w-8"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <button type="button" disabled={!hasTimeline} onClick={() => use(a)} className="btn-secondary h-8 shrink-0 px-3.5 text-[12px]">
              {a.type === 'sfx' ? 'ใส่' : 'ใช้'}
            </button>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-ink-muted">
            <Music className="h-5 w-5" /> ยังไม่มีไฟล์ในหมวดนี้
          </li>
        ) : null}
      </ul>
    </div>
  );
};

/** Desktop sidebar. On phones the same panes live in the bottom tabs. */
export const LeftPanel: React.FC = () => {
  const tab = useStudioStore((s) => s.leftTab);
  const setTab = useStudioStore((s) => s.setLeftTab);
  const collapsed = useStudioStore((s) => s.leftCollapsed);
  const setCollapsed = useStudioStore((s) => s.setLeftCollapsed);

  if (collapsed) {
    return (
      <aside className="flex w-12 shrink-0 justify-center border-r border-hairline bg-panel pt-2">
        <button type="button" onClick={() => setCollapsed(false)} aria-label="เปิดแถบคลิป" className="btn-icon h-8 w-8">
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </aside>
    );
  }
  return (
    <aside className="flex min-h-0 w-[304px] shrink-0 flex-col border-r border-hairline bg-panel">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline pl-3.5 pr-2">
        <Segmented value={tab} options={TABS} onChange={setTab} ariaLabel="แถบซ้าย" className="flex-1" />
        <button type="button" onClick={() => setCollapsed(true)} aria-label="ซ่อนแถบคลิป" className="btn-icon h-8 w-8">
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>
      {tab === 'media' ? <ClipsPanel isMobile={false} /> : tab === 'styles' ? <StylesPane /> : <VaultPane />}
    </aside>
  );
};
