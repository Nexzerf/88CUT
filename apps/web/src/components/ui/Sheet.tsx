'use client';

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMediaQuery, usePresence } from './hooks';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Work in progress: no backdrop tap, Esc or swipe may close it by accident. */
  locked?: boolean;
  width?: number;
  children: React.ReactNode;
}

const FOCUSABLE = 'a[href],button:not(:disabled),input,textarea,video[controls],[tabindex]:not([tabindex="-1"])';

/** Bottom sheet on phones, centred dialog on larger screens. */
export const Sheet: React.FC<SheetProps> = ({ open, onClose, title, locked = false, width = 440, children }) => {
  const isPhone = useMediaQuery('(max-width: 639px)');
  const { mounted, state } = usePresence(open, 260);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked) closeRef.current();
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, locked]);

  const startDrag = (e: React.PointerEvent) => {
    const panel = panelRef.current;
    if (!panel || locked || !isPhone || (e.target as HTMLElement).closest('button')) return;
    const startY = e.clientY;
    const startAt = e.timeStamp;
    let dy = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
    const target = e.currentTarget as HTMLElement;
    const move = (ev: PointerEvent) => {
      dy = ev.clientY - startY;
      // Pulling up past the edge resists like a rubber band.
      panel.style.translate = `0 ${dy > 0 ? dy : dy / 8}px`;
    };
    const end = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      const speed = dy / Math.max(1, ev.timeStamp - startAt);
      if (ev.type !== 'pointercancel' && (dy > 120 || (dy > 24 && speed > 0.6))) {
        closeRef.current();
        return;
      }
      panel.animate([{ translate: panel.style.translate }, { translate: '0 0' }], {
        duration: 420,
        easing: getComputedStyle(panel).getPropertyValue('--spring') || 'ease-out',
      });
      panel.style.translate = '';
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  if (!mounted || isPhone === null) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <div
        data-state={state}
        onClick={locked ? undefined : onClose}
        // Blurring behind a long-running job would take GPU and battery from the job itself.
        className={`anim-fade absolute inset-0 ${locked ? 'bg-black/65' : 'bg-black/55 backdrop-blur-[6px]'}`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-state={state}
        style={isPhone ? undefined : { width }}
        className={`${
          isPhone ? 'anim-sheet w-full rounded-t-[28px] pb-safe' : 'anim-pop max-w-full rounded-[26px]'
        } relative flex max-h-[92dvh] flex-col overflow-hidden bg-panel shadow-pop focus-visible:outline-none`}
      >
        <div onPointerDown={startDrag} className="shrink-0 touch-none px-5 pt-2.5 sm:pt-4">
          <div className={`mx-auto mb-2 h-[5px] w-9 rounded-full bg-fill/50 sm:hidden ${locked ? 'invisible' : ''}`} />
          <div className="flex h-9 items-center justify-between gap-3">
            <h2 className="truncate text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
            {!locked ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิด"
                className="btn-icon relative h-8 w-8 bg-fill/20 after:absolute after:-inset-1.5"
              >
                <X className="h-4 w-4" strokeWidth={2.4} />
              </button>
            ) : null}
          </div>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
};
