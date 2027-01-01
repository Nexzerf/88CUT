'use client';

import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useStudioStore } from '@/store/studio-store';
import { usePresence } from './ui/hooks';

const ICONS = { info: Info, error: TriangleAlert, success: CheckCircle2 };
const TINT = { info: 'text-accent-blue', error: 'text-accent-red', success: 'text-accent-green' };

/** Floats above the layout, so a message never pushes anything around. */
export const Toast: React.FC = () => {
  const notice = useStudioStore((s) => s.notice);
  const dismiss = useStudioStore((s) => s.dismissNotice);
  const { mounted, state } = usePresence(notice !== null, 180);
  const last = useRef(notice);
  if (notice) last.current = notice;
  const shown = last.current;

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(dismiss, notice.kind === 'error' ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [notice, dismiss]);

  const Icon = shown ? ICONS[shown.kind] : Info;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+10px)]"
    >
      {mounted && shown ? (
        <div
          key={shown.id}
          data-state={state}
          className="anim-drop glass pointer-events-auto flex max-w-[460px] items-start gap-2.5 rounded-[20px] py-3 pl-4 pr-2.5 shadow-pop"
        >
          <Icon className={`mt-px h-[18px] w-[18px] shrink-0 ${TINT[shown.kind]}`} strokeWidth={2.2} aria-hidden />
          <p className="min-w-0 text-[13px] leading-[1.45] text-ink-primary max-lg:text-[14px]">{shown.text}</p>
          <button type="button" aria-label="ปิดข้อความ" onClick={dismiss} className="btn-icon -my-1 h-7 w-7">
            <X className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
        </div>
      ) : null}
    </div>
  );
};
