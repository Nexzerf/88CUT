'use client';

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Music, Pause, Play, Plus, Search, Trash2 } from 'lucide-react';
import { SFX_CATEGORIES, handVolume } from '@/lib/builtin-assets';
import { getTimelineSpan } from '@/lib/timeline-math';
import { clientGenerateId } from '@/lib/web-storage';
import { getActiveProject, useStudioStore, type VaultAssetWithUrl } from '@/store/studio-store';

const MINE = 'mine';

/** Every sound effect, by category or by name. Tap + to drop one at the playhead. */
export const SoundLibrary: React.FC = () => {
  const assets = useStudioStore((s) => s.assets);
  const hasTimeline = useStudioStore((s) => !!getActiveProject(s)?.timeline);
  const { setAssets, mutateTimeline, setSelectedItem, notify } = useStudioStore.getState();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('numdays');
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const sounds = useMemo(() => assets.filter((a) => a.type === 'sfx'), [assets]);
  const mine = sounds.filter((a) => !a.builtin);
  const chips = [...(mine.length > 0 ? [[MINE, 'ของฉัน']] : []), ...Object.entries(SFX_CATEGORIES)];
  const current = cat === MINE && mine.length === 0 ? 'numdays' : cat;
  const wanted = useDeferredValue(query.trim().toLowerCase());
  const shown = wanted
    ? sounds.filter((a) => a.name.toLowerCase().includes(wanted))
    : current === MINE
      ? mine
      : sounds.filter((a) => a.builtin && a.tags.includes(current));

  const listen = (a: VaultAssetWithUrl) => {
    audio.current ??= new Audio();
    const el = audio.current;
    if (playing === a.id) {
      el.pause();
      setPlaying(null);
      return;
    }
    el.onended = () => setPlaying(null);
    el.src = a.url;
    el.volume = handVolume(a.id);
    setPlaying(a.id);
    el.play().catch(() => setPlaying(null));
  };

  const insert = (a: VaultAssetWithUrl) => {
    const id = clientGenerateId('sfx');
    mutateTimeline((tl) => ({
      ...tl,
      sfxEvents: [
        ...tl.sfxEvents,
        {
          id,
          assetId: a.id,
          src: a.url,
          // Events are stored relative to the body, which starts after the hook.
          startFrame: Math.max(0, useStudioStore.getState().currentFrame - getTimelineSpan(tl).hookFrames),
          volume: handVolume(a.id),
        },
      ],
    }));
    setSelectedItem({ kind: 'sfx', id });
    notify('success', `ใส่ ${a.name} ตรงเส้นเวลาแล้ว`);
  };

  return (
    <div>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`ค้นหาใน ${sounds.length} เสียง`}
          aria-label="ค้นหาเสียงเอฟเฟกต์"
          className="field !pl-9"
        />
      </label>
      <div
        className={`no-scrollbar -mx-3.5 mt-2.5 flex gap-1.5 overflow-x-auto px-3.5 transition-opacity ${wanted ? 'opacity-40' : ''}`}
        role="group"
        aria-label="หมวดเสียง"
      >
        {chips.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={!wanted && current === id}
            onClick={() => {
              setQuery('');
              setCat(id);
            }}
            className={`press h-8 shrink-0 rounded-full px-3.5 text-[12px] font-medium max-lg:h-10 max-lg:text-[14px] ${
              !wanted && current === id ? 'bg-accent-fill text-white' : 'bg-fill/15 text-ink-secondary hover:bg-fill/25'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <ul className="card mt-2.5 divide-y divide-hairline">
        {shown.map((a) => (
          <li key={a.id} className="flex h-12 items-center gap-2.5 pl-2 pr-1.5">
            <button
              type="button"
              onClick={() => listen(a)}
              aria-label={`${playing === a.id ? 'หยุด' : 'ฟัง'} ${a.name}`}
              className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill/20 hover:bg-fill/30"
            >
              {playing === a.id ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}
            </button>
            <span className="min-w-0 flex-1 truncate text-[13px] max-lg:text-[15px]">{a.name}</span>
            {a.durationSec ? <span className="text-[11px] tabular-nums text-ink-muted">{a.durationSec.toFixed(1)} วิ</span> : null}
            {!a.builtin ? (
              <button
                type="button"
                aria-label={`ลบ ${a.name}`}
                onClick={() => setAssets(assets.filter((x) => x.id !== a.id))}
                className="btn-icon h-9 w-9"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              disabled={!hasTimeline}
              aria-label={`ใส่ ${a.name} ตรงเส้นเวลา`}
              onClick={() => insert(a)}
              className="btn-icon h-9 w-9 !text-accent-blue disabled:opacity-30"
            >
              <Plus className="h-4 w-4" strokeWidth={2.4} />
            </button>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="flex flex-col items-center gap-2 py-8 text-center text-[13px] text-ink-muted">
            <Music className="h-5 w-5" /> ไม่เจอเสียงชื่อนี้
          </li>
        ) : null}
      </ul>
    </div>
  );
};
