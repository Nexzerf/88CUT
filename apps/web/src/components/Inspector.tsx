'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Play, Trash2 } from 'lucide-react';
import { handVolume, soundForCue } from '@/lib/builtin-assets';
import { BADGE_STICKER_PRESETS, EMOJI_STICKER_PRESETS, type StickerPreset } from '@/lib/stickers';
import { joinThaiWords, segmentThaiWords, visibleLength } from '@/lib/thai-text';
import { getTimelineSpan } from '@/lib/timeline-math';
import { TONES } from '@/lib/overlay-renderer';
import { clientGenerateId, saveMediaBlob } from '@/lib/web-storage';
import { formatTimecode, getActiveProject, useStudioStore, type RightTab } from '@/store/studio-store';
import type {
  BackgroundRemovalConfig,
  BackgroundRemovalMode,
  CaptionPreset,
  CaptionSegment,
  ColorLook,
  StickerAnimation,
  StickerEvent,
  TimelineJSON,
  TransitionIn,
  TransitionType,
} from '@/types/timeline';
import { FilePick } from './ui/FilePick';
import { Segmented } from './ui/Segmented';
import { Select, type SelectOption } from './ui/Select';
import { Slider } from './ui/Slider';
import { SwitchRow } from './ui/Switch';
import { SoundLibrary } from './SoundLibrary';

const TRANSITIONS: Array<SelectOption<TransitionType>> = [
  { value: 'cut', label: 'ตัดตรง' },
  { value: 'flash', label: 'แฟลช' },
  { value: 'zoom-blur', label: 'ซูมเบลอ' },
  { value: 'whip-pan', label: 'แพนเร็ว' },
  { value: 'slide-up', label: 'เลื่อนขึ้น' },
  { value: 'wipe-left', label: 'กวาดซ้าย' },
  { value: 'cross-dissolve', label: 'จางซ้อน' },
  { value: 'glitch', label: 'กลิตช์' },
];

const BG_MODES: Array<SelectOption<BackgroundRemovalMode>> = [
  { value: 'gradient-camt', label: 'สตูดิโอ CAMT' },
  { value: 'gradient-studio', label: 'สตูดิโอมืด' },
  { value: 'blur', label: 'เบลอฉากหลัง' },
  { value: 'solid', label: 'สีพื้น' },
  { value: 'green-screen', label: 'กรีนสกรีน' },
  { value: 'custom-image', label: 'รูปของฉัน' },
];

const TONE_ORDER = ['orange', 'purple', 'red'] as const;

const COLOR_LOOKS: Array<{ value: ColorLook; label: string }> = [
  { value: 'clean', label: 'ใสสะอาด' },
  { value: 'warm', label: 'อบอุ่น' },
  { value: 'cinema', label: 'ซีเนม่า' },
];

const CAPTION_PRESETS: Array<SelectOption<CaptionPreset>> = [
  { value: 'camt-brand', label: 'CAMT' },
  { value: 'pop-highlight', label: 'ไฮไลต์เด้ง' },
  { value: 'bold-stroke', label: 'ขอบหนา' },
  { value: 'minimal-box', label: 'กล่องเรียบ' },
  { value: 'kinetic-word', label: 'ทีละคำ' },
];

const STICKER_ANIMS: Array<{ value: StickerAnimation; label: string }> = [
  { value: 'pop-bounce', label: 'เด้ง' },
  { value: 'wiggle', label: 'ส่าย' },
  { value: 'float', label: 'ลอย' },
  { value: 'spin-in', label: 'หมุน' },
  { value: 'stamp', label: 'ปั๊ม' },
];

const transition = (type: TransitionType): TransitionIn => ({
  type,
  durationFrames: type === 'cut' ? 0 : type === 'flash' ? 7 : 9,
});

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className="mb-1.5 px-3.5 text-[12px] font-medium text-ink-secondary max-lg:text-[13px]">{title}</h3>
    <div className="card divide-y divide-hairline">{children}</div>
  </section>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-[48px] items-center justify-between gap-3 px-3.5 py-1.5">
    <span className="shrink-0 text-[13px] max-lg:text-[15px]">{label}</span>
    {children}
  </div>
);

const Pane: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="pane-scroll min-h-0 flex-1 space-y-4 p-3.5">{children}</div>
);

function useTimeline(): TimelineJSON | null {
  return useStudioStore((s) => getActiveProject(s)?.timeline ?? null);
}

/** One-shot sound preview that stops when the panel goes away. */
function useSoundPreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  return (url: string) => {
    audio.current ??= new Audio();
    audio.current.src = url;
    audio.current.play().catch(() => undefined);
  };
}

// ── Captions ─────────────────────────────────────────────────────────────────

/** Re-times new text over the original span, keeping the emphasis of unchanged words. */
function retext(seg: CaptionSegment, text: string): CaptionSegment {
  const words = segmentThaiWords(text);
  const strong = new Set(seg.words.filter((w) => w.isHighlight).map((w) => w.word.trim()));
  const total = Math.max(1, words.reduce((a, w) => a + Math.max(1, visibleLength(w)), 0));
  const span = seg.endFrame - seg.startFrame;
  let used = 0;
  return {
    ...seg,
    unsure: undefined,
    text: joinThaiWords(words),
    words: words.map((word) => {
      const startFrame = seg.startFrame + Math.round((used / total) * span);
      used += Math.max(1, visibleLength(word));
      return {
        word,
        startFrame,
        endFrame: seg.startFrame + Math.round((used / total) * span),
        isHighlight: strong.has(word.trim()),
        isFiller: false,
      };
    }),
  };
}

const CaptionRow = React.memo<{ seg: CaptionSegment; active: boolean; offset: number; fps: number }>(
  ({ seg, active, offset, fps }) => {
    const [editing, setEditing] = useState(false);
    const ref = useRef<HTMLLIElement>(null);
    const { mutateTimeline, setCurrentFrame, setIsPlaying } = useStudioStore.getState();

    useEffect(() => {
      if (active && useStudioStore.getState().isPlaying) {
        ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, [active]);

    const save = (text: string) => {
      setEditing(false);
      const clean = text.trim();
      if (clean === seg.text) return;
      mutateTimeline((tl) => ({
        ...tl,
        captions: clean
          ? tl.captions.map((c) => (c.id === seg.id ? retext(c, clean) : c))
          : tl.captions.filter((c) => c.id !== seg.id),
      }));
    };
    const toggleWord = (i: number) =>
      mutateTimeline((tl) => ({
        ...tl,
        captions: tl.captions.map((c) =>
          c.id === seg.id
            ? { ...c, words: c.words.map((w, j) => (j === i ? { ...w, isHighlight: !w.isHighlight } : w)) }
            : c,
        ),
      }));

    return (
      <li
        ref={ref}
        className={`card px-3 py-2 transition-shadow duration-200 ${active ? 'shadow-[inset_0_0_0_2px_rgb(var(--blue))]' : ''}`}
      >
        <div className="flex h-7 items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentFrame(seg.startFrame + offset);
            }}
            className="press -ml-1 flex h-7 items-center gap-1 rounded-full px-1.5 font-mono text-[11px] tabular-nums text-ink-secondary hover:bg-fill/20"
          >
            <Play className="h-2.5 w-2.5 fill-current" aria-hidden /> {formatTimecode(seg.startFrame + offset, fps)}
            {seg.unsure ? (
              <span className="ml-1 rounded-full bg-accent-amber/18 px-1.5 font-sans text-[11px] font-medium text-accent-amber">
                เช็คคำ
              </span>
            ) : null}
          </button>
          <div className="flex">
            <button
              type="button"
              // The field saves itself on blur, which happens before this click.
              onMouseDown={(e) => editing && e.preventDefault()}
              onClick={() => (editing ? (document.activeElement as HTMLElement | null)?.blur() : setEditing(true))}
              aria-label={editing ? 'บันทึกซับ' : `แก้ซับ ${seg.text}`}
              className="btn-icon h-7 w-7 max-lg:h-9 max-lg:w-9"
            >
              {editing ? <Check className="h-4 w-4 text-accent-blue" strokeWidth={2.6} /> : <Pencil className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => mutateTimeline((tl) => ({ ...tl, captions: tl.captions.filter((c) => c.id !== seg.id) }))}
              aria-label={`ลบซับ ${seg.text}`}
              className="btn-icon h-7 w-7 max-lg:h-9 max-lg:w-9"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {editing ? (
          <input
            autoFocus
            defaultValue={seg.text}
            aria-label="ข้อความซับ"
            enterKeyHint="done"
            onBlur={(e) => save(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.currentTarget.value = seg.text;
                e.currentTarget.blur();
              }
            }}
            className="field mt-1"
          />
        ) : (
          <p className="mt-0.5 text-[14px] leading-[1.9] max-lg:text-[16px]">
            {seg.words.map((w, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={w.isHighlight}
                onClick={() => toggleWord(i)}
                className={`whitespace-pre rounded-[5px] transition-colors duration-150 ${
                  w.isHighlight ? 'bg-accent-blue/18 font-semibold text-accent-blue' : 'hover:bg-fill/24'
                }`}
              >
                {w.word}
              </button>
            ))}
          </p>
        )}
      </li>
    );
  },
);
CaptionRow.displayName = 'CaptionRow';

export const CaptionsPane: React.FC = () => {
  const timeline = useTimeline();
  const assets = useStudioStore((s) => s.assets);
  const mutate = useStudioStore((s) => s.mutateTimeline);
  const activeId = useStudioStore((s) => {
    const tl = getActiveProject(s)?.timeline;
    if (!tl) return null;
    const f = s.currentFrame - getTimelineSpan(tl).hookFrames;
    return tl.captions.find((c) => f >= c.startFrame && f < c.endFrame)?.id ?? null;
  });
  if (!timeline) return null;
  const { fps, hookFrames } = getTimelineSpan(timeline);
  const style = timeline.meta.captionStyle;
  const setStyle = (patch: Partial<NonNullable<typeof style>>, key?: string) =>
    mutate(
      (tl) =>
        tl.meta.captionStyle ? { ...tl, meta: { ...tl.meta, captionStyle: { ...tl.meta.captionStyle, ...patch } } } : tl,
      key,
    );
  const fonts = [
    { value: 'CMU', label: 'CMU', style: { fontFamily: 'CMU' } },
    { value: 'LINE Seed Sans TH', label: 'LINE Seed Sans TH', style: { fontFamily: '"LINE Seed Sans TH"' } },
    ...assets
      .filter((a) => a.type === 'font')
      .map((a) => ({ value: a.name, label: a.name, style: { fontFamily: `"${a.name}"` } })),
  ];

  return (
    <Pane>
      {timeline.popTexts.length > 0 ? (
        <Group title="หัวข้อและป้าย">
          {timeline.popTexts.map((p) => (
            <div key={p.id} className="flex items-center gap-1 py-1.5 pl-2 pr-1.5">
              <input
                defaultValue={p.text}
                key={p.text}
                aria-label="ข้อความหัวข้อ"
                enterKeyHint="done"
                onBlur={(e) => {
                  const text = e.target.value.trim();
                  if (text && text !== p.text) {
                    mutate((tl) => ({ ...tl, popTexts: tl.popTexts.map((x) => (x.id === p.id ? { ...x, text } : x)) }));
                  }
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="field !bg-transparent"
              />
              {p.animation === 'camt-note' || p.animation === 'camt-pill' ? (
                <button
                  type="button"
                  aria-label={`เปลี่ยนสี ${p.text}`}
                  onClick={() => {
                    const tone = TONE_ORDER[(TONE_ORDER.indexOf(p.tone ?? 'orange') + 1) % TONE_ORDER.length];
                    mutate((tl) => ({ ...tl, popTexts: tl.popTexts.map((x) => (x.id === p.id ? { ...x, tone } : x)) }));
                  }}
                  className="btn-icon h-9 w-9"
                >
                  <span className="h-4 w-4 rounded-full" style={{ backgroundColor: TONES[p.tone ?? 'orange'] }} />
                </button>
              ) : null}
              <button
                type="button"
                aria-label={`ลบ ${p.text}`}
                onClick={() => mutate((tl) => ({ ...tl, popTexts: tl.popTexts.filter((x) => x.id !== p.id) }))}
                className="btn-icon h-9 w-9"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </Group>
      ) : null}

      {style ? (
        <Group title="หน้าตาซับ">
          <Row label="แบบ">
            <Select value={style.preset} options={CAPTION_PRESETS} onChange={(preset) => setStyle({ preset })} ariaLabel="แบบซับ" size="sm" align="end" className="w-[160px]" />
          </Row>
          <Row label="ฟอนต์">
            <Select value={style.fontFamily} options={fonts} onChange={(fontFamily) => setStyle({ fontFamily })} ariaLabel="ฟอนต์ซับ" size="sm" align="end" menuWidth={220} className="w-[160px]" />
          </Row>
          <Slider label="ขนาด" value={style.fontSize} min={36} max={90} onChange={(fontSize) => setStyle({ fontSize }, 'cap-size')} />
          <Slider label="ความสูงจากบน" value={style.positionYPercent} min={30} max={90} format={(v) => `${v}%`} onChange={(positionYPercent) => setStyle({ positionYPercent }, 'cap-y')} />
        </Group>
      ) : null}

      <section>
        <h3 className="mb-1.5 px-3.5 text-[12px] font-medium text-ink-secondary max-lg:text-[13px]">
          ซับ {timeline.captions.length} บรรทัด · แตะคำเพื่อเน้นสี
        </h3>
        {timeline.captions.length > 0 ? (
          <ul className="space-y-1.5">
            {timeline.captions.map((seg) => (
              <CaptionRow key={seg.id} seg={seg} active={seg.id === activeId} offset={hookFrames} fps={fps} />
            ))}
          </ul>
        ) : (
          <p className="card px-4 py-5 text-center text-[13px] leading-relaxed text-ink-secondary">
            คลิปนี้ยังไม่มีซับ เปิด “ใช้สคริปต์ของฉันเป็นซับ” ในแถบคลิป แล้วกดตัดใหม่ได้ครับ
          </p>
        )}
      </section>
    </Pane>
  );
};

// ── Look ─────────────────────────────────────────────────────────────────────

const NO_BG: BackgroundRemovalConfig = {
  enabled: false,
  mode: 'gradient-camt',
  blurAmount: 14,
  solidColor: '#141418',
  customBgUrl: null,
  edgeSoftness: 2,
};

const DirectorPane: React.FC = () => {
  const timeline = useTimeline();
  const mutate = useStudioStore((s) => s.mutateTimeline);
  if (!timeline) return null;
  const bg = timeline.meta.bgRemoval ?? NO_BG;
  const setBg = (patch: Partial<BackgroundRemovalConfig>, key?: string) =>
    mutate((tl) => ({ ...tl, meta: { ...tl.meta, bgRemoval: { ...NO_BG, ...tl.meta.bgRemoval, ...patch } } }), key);

  const used = timeline.aRollClips.slice(1).map((c) => c.transitionIn?.type ?? 'cut');
  const same = used.length > 0 && used.every((t) => t === used[0]) ? used[0] : 'mix';
  const setAll = (v: TransitionType | 'mix') => {
    if (v === 'mix') return;
    mutate((tl) => ({
      ...tl,
      aRollClips: tl.aRollClips.map((c, i) => (i === 0 ? c : { ...c, transitionIn: transition(v) })),
    }));
  };

  const grading = { enabled: false, look: 'clean' as ColorLook, intensity: 1, ...timeline.meta.grading };
  const graded = timeline.aRollClips.some((c) => c.grade);
  const setGrading = (patch: Partial<typeof grading>, key?: string) =>
    mutate((tl) => ({ ...tl, meta: { ...tl.meta, grading: { ...grading, ...tl.meta.grading, ...patch } } }), key);

  return (
    <Pane>
      <Group title="สี">
        <SwitchRow
          label="เกรดสีอัตโนมัติ"
          hint={graded ? undefined : 'ปรับได้ละเอียดขึ้นเมื่อกดตัดใหม่'}
          checked={grading.enabled}
          onChange={(enabled) => setGrading({ enabled })}
          ariaLabel="เกรดสีอัตโนมัติ"
        />
        {grading.enabled ? (
          <>
            <div className="p-2.5">
              <Segmented value={grading.look} options={COLOR_LOOKS} onChange={(look) => setGrading({ look })} ariaLabel="โทนสี" />
            </div>
            <Slider
              label="ความเข้ม"
              value={Math.round(grading.intensity * 100)}
              min={10}
              max={100}
              format={(v) => `${v}%`}
              onChange={(v) => setGrading({ intensity: v / 100 }, 'grade-amount')}
            />
          </>
        ) : null}
      </Group>

      <Group title="ฉากหลัง">
        <SwitchRow
          label="ตัดพื้นหลังด้วย AI"
          hint="คลิปจะเรนเดอร์ช้าลง"
          checked={bg.enabled}
          onChange={(enabled) => setBg({ enabled })}
          ariaLabel="ตัดพื้นหลังด้วย AI"
        />
        {bg.enabled ? (
          <>
            <Row label="พื้นหลังใหม่">
              <Select value={bg.mode} options={BG_MODES} onChange={(mode) => setBg({ mode })} ariaLabel="พื้นหลังใหม่" size="sm" align="end" className="w-[160px]" />
            </Row>
            {bg.mode === 'blur' ? (
              <Slider label="ความเบลอ" value={bg.blurAmount} min={4} max={36} onChange={(blurAmount) => setBg({ blurAmount }, 'bg-blur')} />
            ) : null}
            {bg.mode === 'solid' ? (
              <Row label="สี">
                <input
                  type="color"
                  value={bg.solidColor}
                  onChange={(e) => setBg({ solidColor: e.target.value }, 'bg-color')}
                  aria-label="สีพื้นหลัง"
                  className="h-8 w-14 cursor-pointer rounded-lg bg-transparent"
                />
              </Row>
            ) : null}
            {bg.mode === 'custom-image' ? (
              <Row label={bg.customBgUrl ? 'ใช้รูปแล้ว' : 'ยังไม่ได้เลือกรูป'}>
                <FilePick
                  accept="image/*"
                  onFiles={async ([file]) => {
                    const { url } = await saveMediaBlob(clientGenerateId('bgimg'), file);
                    setBg({ customBgUrl: url });
                  }}
                  className="btn-secondary h-9 px-4 text-[13px]"
                >
                  เลือกรูป
                </FilePick>
              </Row>
            ) : null}
            <Slider label="ความนุ่มของขอบ" value={bg.edgeSoftness} min={0} max={8} step={0.5} onChange={(edgeSoftness) => setBg({ edgeSoftness }, 'bg-edge')} />
          </>
        ) : null}
      </Group>

      <Group title="จังหวะตัด">
        <Row label="เอฟเฟกต์เปลี่ยนซีน">
          <Select<TransitionType | 'mix'>
            value={same}
            options={same === 'mix' ? [{ value: 'mix', label: 'ผสมตามสไตล์' }, ...TRANSITIONS] : TRANSITIONS}
            onChange={setAll}
            ariaLabel="เอฟเฟกต์เปลี่ยนซีนทั้งคลิป"
            size="sm"
            align="end"
            className="w-[150px]"
          />
        </Row>
        <SwitchRow
          label="โลโก้ CAMT ปิดท้าย"
          checked={timeline.outroCard?.enabled ?? false}
          onChange={(enabled) =>
            mutate((tl) => ({
              ...tl,
              outroCard: {
                durationFrames: tl.outroCard?.durationFrames ?? 54,
                imageSrc: tl.outroCard?.imageSrc ?? '/brand/camt-logo.png',
                enabled,
              },
            }))
          }
          ariaLabel="โลโก้ CAMT ปิดท้าย"
        />
      </Group>
    </Pane>
  );
};

// ── Stickers ─────────────────────────────────────────────────────────────────

const StickersPane: React.FC = () => {
  const timeline = useTimeline();
  const { mutateTimeline, setSelectedItem } = useStudioStore.getState();
  const play = useSoundPreview();
  if (!timeline) return null;

  const insert = (preset: StickerPreset) => {
    const { asset: pop, volume } = soundForCue('text');
    const id = clientGenerateId('stk');
    const { hookFrames, bodyFrames } = getTimelineSpan(timeline);
    const start = Math.max(0, Math.min(bodyFrames - 20, useStudioStore.getState().currentFrame - hookFrames));
    const badge = preset.kind === 'badge';
    mutateTimeline((tl) => ({
      ...tl,
      stickers: [
        ...(tl.stickers ?? []),
        {
          id,
          kind: preset.kind,
          content: preset.content,
          startFrame: start,
          endFrame: Math.max(start + 18, Math.min(bodyFrames, start + 54)),
          xPercent: badge ? 50 : 78,
          yPercent: badge ? 22 : 28,
          scale: 1,
          rotation: badge ? -3 : 8,
          animation: preset.defaultAnimation,
          color: preset.color,
        },
      ],
      sfxEvents: [
        ...tl.sfxEvents,
        { id: clientGenerateId('sfx'), assetId: pop.id, src: pop.url, startFrame: start, volume },
      ],
    }));
    setSelectedItem({ kind: 'sticker', id });
    play(pop.url);
  };

  return (
    <Pane>
      <section>
        <h3 className="mb-1.5 px-3.5 text-[12px] font-medium text-ink-secondary max-lg:text-[13px]">แตะเพื่อใส่ตรงเส้นเวลา</h3>
        <div className="card grid grid-cols-6 p-1.5">
          {EMOJI_STICKER_PRESETS.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-label={`ใส่สติกเกอร์ ${e.label}`}
              onClick={() => insert(e)}
              className="press flex aspect-square items-center justify-center rounded-xl text-[24px] hover:bg-fill/20"
            >
              {e.content}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-1.5 px-3.5 text-[12px] font-medium text-ink-secondary max-lg:text-[13px]">ป้ายข้อความ</h3>
        <div className="flex flex-wrap gap-2">
          {BADGE_STICKER_PRESETS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => insert(b)}
              style={{ backgroundColor: b.color ?? '#EA580C' }}
              className="press h-9 rounded-full px-4 text-[13px] font-semibold text-white"
            >
              {b.content}
            </button>
          ))}
        </div>
      </section>
      {(timeline.stickers?.length ?? 0) > 0 ? <StickerList stickers={timeline.stickers ?? []} timeline={timeline} /> : null}
    </Pane>
  );
};

const StickerList: React.FC<{ stickers: StickerEvent[]; timeline: TimelineJSON }> = ({ stickers, timeline }) => {
  const { mutateTimeline, setSelectedItem, setCurrentFrame } = useStudioStore.getState();
  const { hookFrames, fps } = getTimelineSpan(timeline);
  return (
    <Group title={`ในคลิปนี้ ${stickers.length} ชิ้น`}>
      {stickers.map((st) => (
        <div key={st.id} className="flex h-12 items-center gap-1 pl-3 pr-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedItem({ kind: 'sticker', id: st.id });
              setCurrentFrame(st.startFrame + hookFrames + 8);
            }}
            className="flex h-full min-w-0 flex-1 items-center gap-3 text-left"
          >
            <span className="truncate text-[14px]">{st.content}</span>
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">{formatTimecode(st.startFrame + hookFrames, fps)}</span>
          </button>
          <button
            type="button"
            aria-label={`ลบ ${st.content}`}
            onClick={() => mutateTimeline((tl) => ({ ...tl, stickers: (tl.stickers ?? []).filter((x) => x.id !== st.id) }))}
            className="btn-icon h-9 w-9"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </Group>
  );
};

// ── Sound ────────────────────────────────────────────────────────────────────

const AudioPane: React.FC = () => {
  const timeline = useTimeline();
  const assets = useStudioStore((s) => s.assets);
  const mutate = useStudioStore((s) => s.mutateTimeline);
  if (!timeline) return null;
  const cleaned = timeline.aRollClips.some((c) => c.audioSrc);
  const bgm = timeline.bgmTrack;
  const tracks = assets.filter((a) => a.type === 'bgm');

  const setTrack = (id: string) =>
    mutate((tl) => {
      const a = tracks.find((t) => t.id === id);
      if (!a) return { ...tl, bgmTrack: null };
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
    });

  return (
    <Pane>
      <Group title="เพลงประกอบ">
        <Row label="เพลง">
          <Select
            value={bgm?.assetId ?? ''}
            options={[
              { value: '', label: 'ไม่ใส่เพลง' },
              ...tracks.map((t) => ({ value: t.id, label: t.name.replace(/\s*\(.*\)$/, ''), hint: t.bpm ? `${t.bpm} BPM` : undefined })),
            ]}
            onChange={setTrack}
            ariaLabel="เพลงประกอบ"
            size="sm"
            align="end"
            menuWidth={260}
            className="w-[180px]"
          />
        </Row>
        {bgm ? (
          <>
            <Slider
              label="ระดับเพลง"
              value={Math.round(bgm.volume * 100)}
              min={2}
              max={60}
              format={(v) => `${v}%`}
              onChange={(v) =>
                mutate((tl) => {
                  if (!tl.bgmTrack) return tl;
                  const ratio = (tl.bgmTrack.duckedVolume ?? tl.bgmTrack.volume * 0.4) / tl.bgmTrack.volume;
                  return { ...tl, bgmTrack: { ...tl.bgmTrack, volume: v / 100, duckedVolume: (v / 100) * ratio } };
                }, 'bgm-vol')
              }
            />
            <p className="px-3.5 py-2.5 text-[12px] leading-snug text-ink-muted">เพลงจะเบาลงเองตอนมีคนพูด</p>
          </>
        ) : null}
      </Group>
      <Group title="เสียงพูด">
        {cleaned ? (
          <SwitchRow
            label="ตัดเสียงรบกวน"
            checked={timeline.meta.cleanVoice !== false}
            onChange={(cleanVoice) => mutate((tl) => ({ ...tl, meta: { ...tl.meta, cleanVoice } }))}
            ariaLabel="ตัดเสียงรบกวน"
          />
        ) : null}
        <SwitchRow
          label="ปรับเสียงพูดให้ใส"
          checked={timeline.meta.vocalPolish}
          onChange={(vocalPolish) => mutate((tl) => ({ ...tl, meta: { ...tl.meta, vocalPolish } }))}
          ariaLabel="ปรับเสียงพูดให้ใส"
        />
      </Group>
      <section>
        <h3 className="mb-1.5 px-3.5 text-[12px] font-medium text-ink-secondary max-lg:text-[13px]">เสียงเอฟเฟกต์</h3>
        <SoundLibrary />
      </section>
    </Pane>
  );
};

// ── Selected timeline item ───────────────────────────────────────────────────

export const SelectionCard: React.FC = () => {
  const timeline = useTimeline();
  const sel = useStudioStore((s) => s.selectedItem);
  const assets = useStudioStore((s) => s.assets);
  const { mutateTimeline: mutate, setSelectedItem } = useStudioStore.getState();
  if (!timeline || !sel) return null;

  const done = () => setSelectedItem(null);
  const shell = (title: string, onDelete: (() => void) | null, body: React.ReactNode) => (
    <div className="anim-rise shrink-0 border-b border-hairline bg-panel p-3.5" key={sel.id}>
      <div className="mb-2 flex h-8 items-center justify-between gap-2">
        <span className="truncate text-[13px] font-semibold max-lg:text-[15px]">{title}</span>
        <div className="flex items-center gap-1">
          {onDelete ? (
            <button
              type="button"
              aria-label="ลบ"
              onClick={() => {
                onDelete();
                done();
              }}
              className="btn-icon h-8 w-8 hover:!text-accent-red max-lg:h-10 max-lg:w-10"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
          <button type="button" onClick={done} className="press h-8 rounded-full px-3 text-[13px] font-semibold text-accent-blue hover:bg-fill/20">
            เสร็จ
          </button>
        </div>
      </div>
      {body}
    </div>
  );

  if (sel.kind === 'aroll') {
    const i = timeline.aRollClips.findIndex((c) => c.id === sel.id);
    const clip = timeline.aRollClips[i];
    if (!clip) return null;
    return shell(
      `ช่วงพูดที่ ${i + 1}`,
      null,
      <Select
        value={clip.transitionIn?.type ?? 'cut'}
        options={TRANSITIONS}
        onChange={(v) =>
          mutate((tl) => ({
            ...tl,
            aRollClips: tl.aRollClips.map((c) => (c.id === clip.id ? { ...c, transitionIn: transition(v) } : c)),
          }))
        }
        ariaLabel="เอฟเฟกต์เข้าซีนนี้"
        className="w-full"
      />,
    );
  }
  if (sel.kind === 'broll') {
    const b = timeline.bRollOverlays.find((x) => x.id === sel.id);
    if (!b) return null;
    const patch = (p: Partial<typeof b>) =>
      mutate((tl) => ({ ...tl, bRollOverlays: tl.bRollOverlays.map((x) => (x.id === b.id ? { ...x, ...p } : x)) }));
    return shell(
      'ภาพแทรก',
      () => mutate((tl) => ({ ...tl, bRollOverlays: tl.bRollOverlays.filter((x) => x.id !== b.id) })),
      <div className="grid grid-cols-2 gap-2.5">
        <Segmented
          value={b.layout}
          options={[
            { value: 'fullscreen', label: 'เต็มจอ' },
            { value: 'split-top', label: 'ครึ่งบน' },
          ]}
          onChange={(layout) => patch({ layout })}
          ariaLabel="การวางภาพแทรก"
        />
        <Select
          value={b.transitionIn?.type ?? 'cut'}
          options={TRANSITIONS}
          onChange={(v) => patch({ transitionIn: transition(v) })}
          ariaLabel="เอฟเฟกต์ภาพแทรก"
          size="sm"
          align="end"
        />
      </div>,
    );
  }
  if (sel.kind === 'sfx') {
    const ev = timeline.sfxEvents.find((x) => x.id === sel.id);
    if (!ev) return null;
    const now = assets.find((a) => a.id === ev.assetId);
    const sounds = assets.filter(
      (a) => a.type === 'sfx' && (a.id === ev.assetId || !a.builtin || a.tags.some((t) => now?.tags.includes(t))),
    );
    return shell(
      'เสียงเอฟเฟกต์',
      () => mutate((tl) => ({ ...tl, sfxEvents: tl.sfxEvents.filter((x) => x.id !== ev.id) })),
      <div>
        <Select
          value={ev.assetId}
          options={sounds.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(id) => {
            const a = sounds.find((x) => x.id === id)!;
            mutate((tl) => ({
              ...tl,
              sfxEvents: tl.sfxEvents.map((x) => (x.id === ev.id ? { ...x, assetId: a.id, src: a.url, volume: handVolume(a.id) } : x)),
            }));
          }}
          ariaLabel="เลือกเสียง"
          className="w-full"
        />
        <div className="-mx-3.5 mt-1">
          <Slider
            label="ความดัง"
            value={Math.round(ev.volume * 100)}
            min={5}
            max={100}
            format={(v) => `${v}%`}
            onChange={(v) =>
              mutate(
                (tl) => ({ ...tl, sfxEvents: tl.sfxEvents.map((x) => (x.id === ev.id ? { ...x, volume: v / 100 } : x)) }),
                `sfx-${ev.id}`,
              )
            }
          />
        </div>
      </div>,
    );
  }
  if (sel.kind === 'sticker') {
    const st = timeline.stickers?.find((x) => x.id === sel.id);
    if (!st) return null;
    const patch = (p: Partial<StickerEvent>, key?: string) =>
      mutate((tl) => ({ ...tl, stickers: (tl.stickers ?? []).map((x) => (x.id === st.id ? { ...x, ...p } : x)) }), key);
    return shell(
      `สติกเกอร์ ${st.content}`,
      () => mutate((tl) => ({ ...tl, stickers: (tl.stickers ?? []).filter((x) => x.id !== st.id) })),
      <div>
        <Segmented value={st.animation} options={STICKER_ANIMS} onChange={(animation) => patch({ animation })} ariaLabel="แอนิเมชัน" />
        <div className="-mx-3.5 mt-1 grid grid-cols-3">
          <Slider label="ซ้ายขวา" value={Math.round(st.xPercent)} min={10} max={90} onChange={(xPercent) => patch({ xPercent }, `x-${st.id}`)} />
          <Slider label="บนล่าง" value={Math.round(st.yPercent)} min={12} max={86} onChange={(yPercent) => patch({ yPercent }, `y-${st.id}`)} />
          <Slider label="ขนาด" value={st.scale} min={0.5} max={2.2} step={0.1} format={(v) => `${v.toFixed(1)}×`} onChange={(scale) => patch({ scale }, `s-${st.id}`)} />
        </div>
      </div>,
    );
  }
  return null;
};

// ── Shells ───────────────────────────────────────────────────────────────────

const PANES: Record<RightTab, React.FC> = {
  captions: CaptionsPane,
  director: DirectorPane,
  stickers: StickersPane,
  audio: AudioPane,
};

const EmptyInspector: React.FC = () => (
  <div className="flex min-h-0 flex-1 items-center justify-center px-10 text-center text-[13px] leading-relaxed text-ink-muted max-lg:text-[15px]">
    ตัดคลิปเสร็จแล้ว จะแก้ซับ เอฟเฟกต์ และเสียงได้ตรงนี้
  </div>
);

/** Desktop: right sidebar with every tool. Phone: the "แต่ง" tab, without captions. */
export const Inspector: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const stored = useStudioStore((s) => s.rightTab);
  const setTab = useStudioStore((s) => s.setRightTab);
  const hasTimeline = useStudioStore((s) => !!getActiveProject(s)?.timeline);
  const tab = isMobile && stored === 'captions' ? 'director' : stored;
  const Body = PANES[tab];
  const options: Array<{ value: RightTab; label: string }> = [
    ...(isMobile ? [] : [{ value: 'captions' as const, label: 'ซับ' }]),
    { value: 'director', label: 'ภาพ' },
    { value: 'stickers', label: 'สติกเกอร์' },
    { value: 'audio', label: 'เสียง' },
  ];
  return (
    <div className={`flex min-h-0 flex-col bg-panel ${isMobile ? 'flex-1' : 'w-[328px] shrink-0 border-l border-hairline'}`}>
      <div className="flex h-12 shrink-0 items-center border-b border-hairline px-3.5 max-lg:h-14">
        <Segmented value={tab} options={options} onChange={setTab} ariaLabel="เครื่องมือแก้คลิป" className="flex-1" />
      </div>
      {!isMobile || tab === 'stickers' ? <SelectionCard /> : null}
      {hasTimeline ? <Body /> : <EmptyInspector />}
    </div>
  );
};
