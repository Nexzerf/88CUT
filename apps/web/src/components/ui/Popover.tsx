'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from './hooks';

const GAP = 6;
const EDGE = 10;

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  minWidth?: number;
  children: React.ReactNode;
}

/** Floating panel attached to a control. Lives in <body>, so no parent can clip or trap it. */
export const Popover: React.FC<PopoverProps> = ({ open, onClose, anchorRef, align = 'start', minWidth = 0, children }) => {
  const { mounted, state } = usePresence(open, 140);
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const a = anchor.getBoundingClientRect();
    const width = Math.min(window.innerWidth - EDGE * 2, Math.max(minWidth, a.width, panel.offsetWidth));
    const wanted = panel.scrollHeight;
    const below = window.innerHeight - a.bottom - GAP - EDGE;
    const above = a.top - GAP - EDGE;
    const up = below < Math.min(wanted, 240) && above > below;
    const left = Math.max(EDGE, Math.min(window.innerWidth - width - EDGE, align === 'end' ? a.right - width : a.left));
    setStyle({
      left,
      width,
      maxHeight: Math.min(up ? above : below, 420),
      ...(up ? { bottom: window.innerHeight - a.top + GAP } : { top: a.bottom + GAP }),
      transformOrigin: `${Math.round(a.left + a.width / 2 - left)}px ${up ? '100%' : '0%'}`,
    });
  }, [open, align, minWidth, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !anchorRef.current?.contains(t)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the menu closes, not the sheet it was opened from.
      e.stopPropagation();
      onClose();
      anchorRef.current?.focus();
    };
    const onScroll = (e: Event) => {
      if (!panelRef.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [open, onClose, anchorRef]);

  if (!mounted) return null;
  return createPortal(
    <div
      ref={panelRef}
      data-state={state}
      data-popover
      style={style}
      className="anim-pop scroll bg-menu fixed z-[80] rounded-[14px] p-1.5 shadow-pop"
    >
      {children}
    </div>,
    document.body,
  );
};
