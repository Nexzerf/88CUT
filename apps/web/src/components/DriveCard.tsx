'use client';

import React, { useState } from 'react';
import { Check, CloudUpload, ExternalLink, Link, RotateCw, X } from 'lucide-react';
import { connectAndSend, sendToDrive, stopSending } from '@/lib/studio-actions';
import { DRIVE_FOLDER_NAME } from '@/lib/drive-upload';
import { useStudioStore } from '@/store/studio-store';

/** One row with a fixed height, so the sheet never jumps while a clip is being sent. */
export const DriveCard: React.FC = () => {
  const drive = useStudioStore((s) => s.drive);
  const { status, progress, link, error } = useStudioStore((s) => s.delivery);
  const notify = useStudioStore((s) => s.notify);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const setResultOpen = useStudioStore((s) => s.setResultOpen);
  const [copied, setCopied] = useState(false);

  if (status === 'idle' || (status === 'failed' && !drive.connected)) {
    const press = () => {
      if (!drive.configured) {
        setResultOpen(false);
        setSettingsOpen(true);
      } else if (!drive.connected) void connectAndSend();
      else void sendToDrive();
    };
    return (
      <button type="button" onClick={press} className="btn-secondary flex h-[58px] w-full items-center gap-3 !rounded-[18px] px-4 text-left">
        <CloudUpload className="h-5 w-5 shrink-0 text-accent-blue" strokeWidth={2.1} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px]">
            {drive.connected ? 'ส่งขึ้น Google Drive' : 'เชื่อม Google Drive แล้วส่งเลย'}
          </span>
          <span className="block truncate text-[12px] font-normal text-ink-secondary">
            {drive.configured ? (error ?? (drive.connected ? `โฟลเดอร์ ${DRIVE_FOLDER_NAME}` : 'ล็อกอินครั้งเดียว ครั้งต่อไปส่งให้เอง')) : 'ต้องตั้งค่าครั้งแรกก่อน แตะเพื่อดูวิธี'}
          </span>
        </span>
      </button>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      notify('error', 'คัดลอกไม่ได้ ลองเปิดใน Drive แล้วคัดลอกจากตรงนั้นครับ');
    }
  };
  const percent = Math.round(progress * 100);
  return (
    <div className="card relative flex h-[58px] items-center gap-3 overflow-hidden !rounded-[18px] pl-4 pr-2" aria-live="polite">
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          status === 'done' ? 'bg-[#30B650] text-white' : status === 'failed' ? 'bg-accent-red text-white' : 'text-accent-blue'
        }`}
      >
        {status === 'done' ? (
          <Check className="h-3.5 w-3.5" strokeWidth={3.2} />
        ) : status === 'failed' ? (
          <X className="h-3.5 w-3.5" strokeWidth={3.2} />
        ) : (
          <CloudUpload className="h-5 w-5" strokeWidth={2.1} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">
          {status === 'done' ? 'อยู่ใน Google Drive แล้ว' : status === 'failed' ? 'ส่งขึ้น Drive ไม่สำเร็จ' : 'กำลังส่งขึ้น Google Drive'}
        </span>
        <span className={`block text-[12px] leading-snug ${status === 'failed' ? 'line-clamp-2 text-accent-red' : 'truncate tabular-nums text-ink-secondary'}`}>
          {status === 'done' ? `โฟลเดอร์ ${DRIVE_FOLDER_NAME}` : status === 'failed' ? error : `${percent}% · เปิดหน้านี้ค้างไว้ก่อนนะครับ`}
        </span>
      </span>
      {status === 'done' && link ? (
        <>
          <button type="button" onClick={() => void copy()} aria-label="คัดลอกลิงก์ Drive" className="btn-icon h-11 w-11">
            {copied ? <Check className="h-[18px] w-[18px] text-[#30B650]" strokeWidth={2.6} /> : <Link className="h-[18px] w-[18px]" />}
          </button>
          <a href={link} target="_blank" rel="noreferrer" aria-label="เปิดใน Google Drive" className="btn-icon flex h-11 w-11 items-center justify-center">
            <ExternalLink className="h-[18px] w-[18px]" />
          </a>
        </>
      ) : status === 'failed' ? (
        <button type="button" onClick={() => void sendToDrive()} aria-label="ส่งใหม่" className="btn-icon h-11 w-11">
          <RotateCw className="h-[18px] w-[18px]" />
        </button>
      ) : (
        <button type="button" onClick={stopSending} aria-label="หยุดส่ง" className="btn-icon h-11 w-11">
          <X className="h-[18px] w-[18px]" />
        </button>
      )}
      {status === 'sending' ? (
        <span
          role="progressbar"
          aria-label="ส่งขึ้น Google Drive"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent-blue transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${Math.max(0.01, progress)})` }}
        />
      ) : null}
    </div>
  );
};
