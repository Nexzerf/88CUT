'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Captions, Check, Download, LoaderCircle, Pencil, Share } from 'lucide-react';
import { STEP_LABELS, cancelJob, retryJob } from '@/lib/studio-actions';
import { useStudioStore, type JobState, type RenderResult } from '@/store/studio-store';
import { DriveCard } from './DriveCard';
import { Sheet } from './ui/Sheet';

/** Every row has a fixed height, so the sheet keeps its size while models download. */
const StepRow: React.FC<{ label: string; detail: string; state: 'done' | 'active' | 'todo' | 'failed' }> = ({
  label,
  detail,
  state,
}) => (
  <li className="flex h-[52px] items-center gap-3.5" aria-current={state === 'active' ? 'step' : undefined}>
    <span className="relative flex h-6 w-6 shrink-0 items-center justify-center">
      {state === 'done' ? (
        <span className="anim-pop flex h-6 w-6 items-center justify-center rounded-full bg-[#30B650]" data-state="open">
          <Check className="h-3.5 w-3.5 text-white" strokeWidth={3.2} />
        </span>
      ) : state === 'active' ? (
        <LoaderCircle className="anim-spin h-6 w-6 text-accent-blue" strokeWidth={2.4} />
      ) : (
        <span className={`h-2 w-2 rounded-full ${state === 'failed' ? 'bg-accent-red' : 'bg-fill/50'}`} />
      )}
    </span>
    {/* The label glides up to make room for the detail; neither ever changes the layout. */}
    <span className="relative h-full min-w-0 flex-1">
      <span
        className={`absolute inset-x-0 top-[14px] block h-6 truncate text-[15px] leading-6 transition-[color,transform] duration-500 ease-spring ${
          state === 'todo' ? 'text-ink-muted' : 'text-ink-primary'
        } ${state === 'active' ? '-translate-y-[9px]' : ''}`}
      >
        {label}
      </span>
      <span
        className={`absolute inset-x-0 top-[28px] block h-[18px] truncate text-[12px] leading-[18px] tabular-nums text-ink-secondary transition-opacity duration-300 ${
          state === 'active' ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {state === 'active' ? detail : ''}
      </span>
    </span>
  </li>
);

export const ProcessSheet: React.FC = () => {
  const job = useStudioStore((s) => s.job);
  const clearJob = useStudioStore((s) => s.clearJob);
  const open = job.status !== 'idle';
  // Keeps the last picture on screen while the sheet slides away.
  const last = useRef<JobState>(job);
  if (open) last.current = job;
  const shown = last.current;
  const failed = shown.status === 'failed';
  const at = shown.steps.indexOf(shown.step);

  return (
    <Sheet
      open={open}
      locked={!failed}
      onClose={clearJob}
      title={failed ? 'ยังทำไม่เสร็จ' : shown.steps.length === 1 ? 'กำลังเรนเดอร์' : 'กำลังตัดคลิปให้'}
      width={420}
    >
      <div className="px-5 pb-5 pt-2">
        <div className="flex items-end justify-between">
          <span className="text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
            {shown.progress}
            <span className="ml-0.5 text-[22px] text-ink-secondary">%</span>
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={shown.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="ความคืบหน้าทั้งหมด"
          className="mt-3.5 h-[6px] overflow-hidden rounded-full bg-fill/25"
        >
          <div
            className={`h-full w-full origin-left rounded-full transition-transform duration-500 ease-out ${
              failed ? 'bg-accent-red' : 'bg-accent-blue'
            }`}
            style={{ transform: `scaleX(${Math.max(0.015, shown.progress / 100)})` }}
          />
        </div>

        <ul className="mt-3">
          {shown.steps.map((step, i) => (
            <StepRow
              key={step}
              label={STEP_LABELS[step]}
              detail={i === at ? shown.detail || shown.label : ''}
              state={i < at ? 'done' : i > at ? 'todo' : failed ? 'failed' : 'active'}
            />
          ))}
        </ul>

        {/* Fixed height too: switching to the error text must not resize the sheet. */}
        <p
          role={failed ? 'alert' : undefined}
          className={`mt-1 flex h-[42px] items-center text-[13px] leading-[1.45] ${
            failed ? 'text-accent-red' : 'text-ink-secondary'
          }`}
        >
          <span className="line-clamp-2">
            {failed ? shown.error : 'เปิดหน้านี้ค้างไว้นะครับ ทุกอย่างทำในเครื่องนี้ ไฟล์ไม่ถูกส่งไปไหน'}
          </span>
        </p>

        <div className="mt-3 flex gap-2.5">
          <button
            type="button"
            onClick={failed ? clearJob : cancelJob}
            className="btn-secondary h-12 flex-1 text-[15px]"
          >
            {failed ? 'ปิด' : 'ยกเลิก'}
          </button>
          {failed ? (
            <button type="button" onClick={() => void retryJob()} className="btn-primary h-12 flex-1 text-[15px]">
              ลองอีกครั้ง
            </button>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
};

function canShareFile(r: RenderResult): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([r.blob.slice(0, 1)], r.fileName, { type: r.mimeType })] });
  } catch {
    return false;
  }
}

export const ResultSheet: React.FC = () => {
  const result = useStudioStore((s) => s.result);
  const open = useStudioStore((s) => s.resultOpen && s.result !== null);
  const setOpen = useStudioStore((s) => s.setResultOpen);
  const notify = useStudioStore((s) => s.notify);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);
  const last = useRef(result);
  if (result) last.current = result;
  const r = last.current;
  const [shareable, setShareable] = useState(false);

  useEffect(() => {
    setShareable(result ? canShareFile(result) : false);
  }, [result]);

  if (!r) return null;

  const share = async () => {
    try {
      await navigator.share({ files: [new File([r.blob], r.fileName, { type: r.mimeType })] });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      notify('error', 'แชร์ไม่สำเร็จ ลองกดบันทึกไฟล์แทนครับ');
    }
  };
  const vertical = r.height > r.width;
  const size = r.blob.size / 1048576;

  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="พร้อมส่งแล้ว" width={vertical ? 420 : 620}>
      <div className="scroll px-5 pb-5 pt-3">
        <div
          className="mx-auto overflow-hidden rounded-[18px] bg-black"
          style={{
            aspectRatio: `${r.width} / ${r.height}`,
            ...(vertical ? { height: 'min(46dvh, 460px)' } : { width: '100%' }),
          }}
        >
          {open ? <video key={r.url} src={r.url} controls playsInline className="h-full w-full" /> : null}
        </div>
        <p className="mt-3 text-center text-[12px] tabular-nums text-ink-secondary">
          {r.width}×{r.height} · {Math.floor(r.durationSec / 60)}:{String(Math.round(r.durationSec % 60)).padStart(2, '0')} ·{' '}
          {size < 10 ? size.toFixed(1) : Math.round(size)} MB · {r.fileName.split('.').pop()?.toUpperCase()}
        </p>

        <div className="mt-4 space-y-2.5">
          <DriveCard />
          {shareable ? (
            <button
              type="button"
              onClick={() => void share()}
              className="btn-primary flex h-[50px] w-full items-center justify-center gap-2 text-[16px]"
            >
              <Share className="h-[18px] w-[18px]" strokeWidth={2.2} /> แชร์ หรือบันทึกลงรูปภาพ
            </button>
          ) : null}
          <a
            href={r.url}
            download={r.fileName}
            className={`${shareable ? 'btn-secondary' : 'btn-primary'} flex h-[50px] w-full items-center justify-center gap-2 text-[16px]`}
          >
            <Download className="h-[18px] w-[18px]" strokeWidth={2.2} /> บันทึกไฟล์วิดีโอ
          </a>
          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={r.srtUrl}
              download={r.srtFileName}
              className="btn-secondary flex h-11 items-center justify-center gap-2 text-[14px]"
            >
              <Captions className="h-4 w-4" strokeWidth={2} /> ไฟล์ซับ SRT
            </a>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setMobileTab('captions');
              }}
              className="btn-secondary flex h-11 items-center justify-center gap-2 text-[14px]"
            >
              <Pencil className="h-4 w-4" strokeWidth={2} /> แก้ต่อ
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
};
