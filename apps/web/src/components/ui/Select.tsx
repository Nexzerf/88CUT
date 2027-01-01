'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { Popover } from './Popover';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  style?: React.CSSProperties;
}

interface SelectProps<T extends string> {
  value: T;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  align?: 'start' | 'end';
  menuWidth?: number;
  className?: string;
  disabled?: boolean;
}

/** Pop-up menu in the style of macOS / iOS, replacing the native <select>. */
export function Select<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  size = 'md',
  align = 'start',
  menuWidth = 200,
  className = '',
  disabled = false,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const current = options.find((o) => o.value === value);

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const choose = (o: SelectOption<T> | undefined) => {
    setOpen(false);
    triggerRef.current?.focus();
    if (o && o.value !== value) onChange(o.value);
  };

  useEffect(() => {
    if (open) listRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onListKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const last = options.length - 1;
    const move: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last,
    };
    if (e.key in move) {
      e.preventDefault();
      setActive(move[e.key]);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      choose(undefined);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={`${ariaLabel}: ${current?.label ?? ''}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            show();
          }
        }}
        className={`press inline-flex min-w-0 items-center justify-between gap-2.5 bg-fill/20 text-left font-medium text-ink-primary hover:bg-fill/30 disabled:opacity-40 ${
          size === 'sm'
            ? 'h-8 rounded-[10px] pl-3 pr-2.5 text-[12px] max-lg:h-9 max-lg:text-[13px]'
            : 'h-9 rounded-xl pl-3.5 pr-3 text-[13px] max-lg:h-11 max-lg:text-[15px]'
        } ${className}`}
      >
        <span className="min-w-0 flex-1 truncate" style={current?.style}>
          {current?.label ?? 'เลือก'}
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-ink-secondary" strokeWidth={2.2} aria-hidden />
      </button>

      <Popover open={open} onClose={close} anchorRef={triggerRef} align={align} minWidth={menuWidth}>
        <div
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label={ariaLabel}
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={onListKey}
          className="outline-none focus-visible:outline-none"
        >
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <div
                key={o.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={selected}
                onPointerMove={() => setActive(i)}
                onClick={() => choose(o)}
                className={`flex cursor-default items-center gap-2 rounded-[9px] py-[7px] pl-2 pr-3 text-[13px] leading-snug max-lg:py-[11px] max-lg:text-[15px] ${
                  i === active ? 'bg-accent-fill text-white' : 'text-ink-primary'
                }`}
              >
                <Check
                  className={`h-3.5 w-3.5 shrink-0 ${selected ? '' : 'invisible'}`}
                  strokeWidth={2.8}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate" style={o.style}>
                  {o.label}
                </span>
                {o.hint ? (
                  <span className={`shrink-0 text-[11px] tabular-nums ${i === active ? 'text-white/85' : 'text-ink-muted'}`}>
                    {o.hint}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </Popover>
    </>
  );
}
