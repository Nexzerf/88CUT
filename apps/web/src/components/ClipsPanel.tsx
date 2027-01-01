'use client';

import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, Film, Plus, Scissors, Trash2 } from 'lucide-react';
import { applyAspectRatio, applyStyle, addClips, patchActive, startAutoEdit } from '@/lib/studio-actions';
import { getPoster } from '@/lib/poster';
import { resolveClipUrl } from '@/lib/web-storage';
import { getActiveProject, useStudioStore } from '@/store/studio-store';
import type { ProjectMediaItem } from '@/types/timeline';
import { RATIO_OPTIONS } from './TopBar';
import { FilePick } from './ui/FilePick';
import { Segmented } from './ui/Segmented';
import { Select, type SelectOption } from './ui/Select';
import { SwitchRow } from './ui/Switch';

type RoleChoice = 'auto' | 'a-roll' | 'b-roll';

const Poster: React.FC<{ clip: ProjectMediaItem }> = ({ clip }) => {
  const [src, setSrc] = useState<string | null>(null);
  const url = resolveClipUrl(clip);
  useEffect(() => {
    let live = true;
    if (url) void getPoster(clip.id, url).then((p) => live && setSrc(p));
    return () => {
      live = false;
    };
  }, [clip.id, url]);
  return (
    <div className="relative h-[72px] w-[56px] shrink-0 overflow-hidden rounded-[10px] bg-fill/20">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="anim-fade h-full w-full object-cover" data-state="open" />
      ) : (
        <Film className="absolute inset-0 m-auto h-4 w-4 text-ink-muted" />
      )}
      <span className="absolute bottom-1 right-1 rounded-[5px] bg-black/70 px-1 text-[11px] font-medium leading-4 tabular-nums text-white">
        {clip.durationSec < 60
          ? `${Math.round(clip.durationSec)}s`
          : `${Math.floor(clip.durationSec / 60)}:${String(Math.round(clip.durationSec % 60)).padStart(2, '0')}`}
      </span>
    </div>
  );
};

function roleOptions(clip: ProjectMediaItem): Array<SelectOption<RoleChoice>> {
  const guessed = clip.autoRole && clip.role !== 'unclassified';
  return [
    { value: 'auto', label: guessed ? (clip.role === 'a-roll' ? 'AI: คลิปพูด' : 'AI: ภาพแทรก') : 'ให้ AI เลือก' },
    { value: 'a-roll', label: 'คลิปพูดหลัก' },
    { value: 'b-roll', label: 'ภาพแทรก' },
  ];
}

const ClipRow: React.FC<{ clip: ProjectMediaItem; index: number; total: number }> = ({ clip, index, total }) => {
  const missing = !clip.mediaUrl;
  const patchClip = (patch: Partial<ProjectMediaItem>) =>
    patchActive((p) => ({ media: p.media.map((m) => (m.id === clip.id ? { ...m, ...patch } : m)) }));
  const move = (dir: -1 | 1) =>
    patchActive((p) => {
      const media = [...p.media];
      const from = media.findIndex((m) => m.id === clip.id);
      const [item] = media.splice(from, 1);
      media.splice(from + dir, 0, item);
      return { media };
    });

  return (
    <li className="card anim-rise flex items-center gap-3 p-2">
      <Poster clip={clip} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium max-lg:text-[14px]" title={clip.name}>
          {clip.name}
        </div>
        {missing ? (
          <p className="mt-1 text-[12px] leading-snug text-accent-red">ไฟล์หายไปจากเครื่อง ลบแล้วเพิ่มใหม่ครับ</p>
        ) : (
          <Select<RoleChoice>
            value={clip.autoRole || clip.role === 'unclassified' ? 'auto' : (clip.role as RoleChoice)}
            options={roleOptions(clip)}
            onChange={(v) =>
              patchClip(v === 'auto' ? { role: 'unclassified', autoRole: true } : { role: v, autoRole: false })
            }
            ariaLabel={`หน้าที่ของ ${clip.name}`}
            size="sm"
            menuWidth={170}
            className="mt-1.5 w-full max-w-[150px]"
          />
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {total > 1 ? (
          <div className="flex flex-col">
            <button type="button" disabled={index === 0} onClick={() => move(-1)} aria-label="เลื่อนขึ้น" className="btn-icon h-8 w-8 max-lg:h-9 max-lg:w-9">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" disabled={index === total - 1} onClick={() => move(1)} aria-label="เลื่อนลง" className="btn-icon h-8 w-8 max-lg:h-9 max-lg:w-9">
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => patchActive((p) => ({ media: p.media.filter((m) => m.id !== clip.id) }))}
          aria-label={`ลบ ${clip.name}`}
          className="btn-icon h-8 w-8 hover:!text-accent-red max-lg:h-11 max-lg:w-11"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
};

/** First screen: one obvious thing to do. */
export const DropHero: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const importing = useStudioStore((s) => s.importing);
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 text-center">
      <h1 className="text-[32px] font-bold leading-[1.2] tracking-[-0.02em] lg:text-[36px]">
        โยนคลิปมา
        <br />
        แล้วส่งงานได้เลย
      </h1>
      <p className="mt-3.5 max-w-[320px] text-[15px] leading-relaxed text-ink-secondary">
        ตัดช่วงเงียบ ใส่ซับไทย หัวข้อ เพลง และโลโก้ปิดท้ายในสไตล์ CAMT ให้ทั้งหมด
      </p>
      <FilePick
        accept="video/*"
        multiple
        disabled={importing > 0}
        onFiles={(f) => void addClips(f)}
        className="btn-primary mt-8 flex h-[52px] w-full max-w-[280px] items-center justify-center gap-2 text-[17px]"
      >
        {importing > 0 ? `กำลังนำเข้า เหลือ ${importing} คลิป` : 'เลือกคลิป'}
      </FilePick>
      {isMobile ? (
        <FilePick
          accept="video/*"
          capture
          disabled={importing > 0}
          onFiles={(f) => void addClips(f)}
          className="btn-secondary mt-3 flex h-[52px] w-full max-w-[280px] items-center justify-center gap-2 text-[17px]"
        >
          <Camera className="h-5 w-5" /> ถ่ายตอนนี้
        </FilePick>
      ) : (
        <p className="mt-4 text-[13px] text-ink-muted">หรือลากไฟล์มาวางตรงไหนก็ได้</p>
      )}
    </div>
  );
};

const Options: React.FC = () => {
  const project = useStudioStore(getActiveProject);
  const styles = useStudioStore((s) => s.styles);
  const script = useStudioStore((s) => s.scriptDraft);
  const setScript = useStudioStore((s) => s.setScriptDraft);
  const autoRender = useStudioStore((s) => s.autoRender);
  const setAutoRender = useStudioStore((s) => s.setAutoRender);
  const [showScript, setShowScript] = useState(script !== '');
  if (!project) return null;

  return (
    <div className="card divide-y divide-hairline">
      <label className="block px-3.5 py-3">
        <span className="text-[12px] text-ink-secondary max-lg:text-[13px]">หัวข้อคลิป (เว้นว่างให้ AI ตั้งให้)</span>
        <input
          value={project.headline ?? ''}
          onChange={(e) => patchActive(() => ({ headline: e.target.value }))}
          placeholder="เช่น อยากเข้า CAMT ต้องเตรียมอะไรบ้าง"
          maxLength={80}
          enterKeyHint="done"
          className="field mt-1.5"
        />
      </label>
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 lg:hidden">
        <span className="text-[15px]">สไตล์</span>
        <Select
          value={project.styleId}
          options={styles.map((s) => ({ value: s.id, label: s.name }))}
          onChange={applyStyle}
          ariaLabel="สไตล์การตัด"
          size="sm"
          align="end"
          className="w-[180px]"
        />
      </div>
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 lg:hidden">
        <span className="text-[15px]">สัดส่วนภาพ</span>
        <Segmented
          value={project.aspectRatio}
          options={RATIO_OPTIONS}
          onChange={applyAspectRatio}
          ariaLabel="สัดส่วนภาพ"
          className="w-[180px]"
        />
      </div>
      <SwitchRow
        label="ตัดเสร็จแล้วเรนเดอร์ต่อเลย"
        checked={autoRender}
        onChange={setAutoRender}
        ariaLabel="ตัดเสร็จแล้วเรนเดอร์ต่อเลย"
      />
      <div>
        <SwitchRow
          label="ใช้สคริปต์ของฉันเป็นซับ"
          checked={showScript}
          onChange={(v) => {
            setShowScript(v);
            if (!v) setScript('');
          }}
          ariaLabel="ใช้สคริปต์ของฉันเป็นซับ"
        />
        {showScript ? (
          <div className="anim-rise px-3.5 pb-3.5">
            <textarea
              value={script}
              onChange={(e) => setScript(e.target.value)}
              rows={5}
              aria-label="สคริปต์"
              placeholder="วางบทพูดที่นี่ หนึ่งบรรทัดต่อหนึ่งประโยค"
              className="field resize-none leading-relaxed"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const ClipsPanel: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const media = useStudioStore((s) => getActiveProject(s)?.media);
  const hasTimeline = useStudioStore((s) => !!getActiveProject(s)?.timeline);
  const importing = useStudioStore((s) => s.importing);
  const autoRender = useStudioStore((s) => s.autoRender);
  const projectId = useStudioStore((s) => s.activeProjectId);
  const clips = media ?? [];

  if (isMobile && clips.length === 0) return <DropHero isMobile />;

  const seconds = Math.round(clips.reduce((a, c) => a + c.durationSec, 0));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="pane-scroll min-h-0 flex-1 space-y-3 p-3.5">
        {clips.length > 0 ? (
          <ul className="space-y-2">
            {clips.map((c, i) => (
              <ClipRow key={c.id} clip={c} index={i} total={clips.length} />
            ))}
          </ul>
        ) : null}
        <FilePick
          accept="video/*"
          multiple
          disabled={importing > 0}
          onFiles={(f) => void addClips(f)}
          className="press flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-fill/12 text-[13px] font-medium text-accent-blue hover:bg-fill/20 max-lg:text-[15px]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.4} />
          {importing > 0 ? `กำลังนำเข้า เหลือ ${importing} คลิป` : 'เพิ่มคลิป'}
        </FilePick>
        <Options key={projectId} />
      </div>
      <div className="shrink-0 border-t border-hairline p-3.5">
        <button
          type="button"
          onClick={() => void startAutoEdit()}
          disabled={clips.length === 0 || importing > 0}
          className={`${hasTimeline ? 'btn-secondary' : 'btn-primary'} flex h-12 w-full items-center justify-center gap-2 text-[16px]`}
        >
          <Scissors className="h-[18px] w-[18px]" strokeWidth={2.2} />
          {hasTimeline ? 'ตัดใหม่' : 'ตัดให้เลย'}
        </button>
        <p className="mt-2 h-4 truncate text-center text-[12px] leading-4 tabular-nums text-ink-muted">
          {clips.length === 0
            ? 'เพิ่มคลิปก่อน แล้วกดปุ่มนี้'
            : `${clips.length} คลิป · ฟุตเทจ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${autoRender ? ' · เรนเดอร์ต่อให้เลย' : ''}`}
        </p>
      </div>
    </div>
  );
};
