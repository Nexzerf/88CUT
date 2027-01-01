'use client';

import React from 'react';

interface SegmentedProps<T extends string> {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

/** Segmented control whose thumb slides between equal-width options. */
export function Segmented<T extends string>({ value, options, onChange, ariaLabel, className = '' }: SegmentedProps<T>) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.querySelectorAll('button')[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKey}
      className={`relative grid rounded-[11px] bg-fill/20 p-[3px] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute inset-y-[3px] left-[3px] rounded-[8px] bg-thumb shadow-[0_1px_4px_rgb(0_0_0/0.22)] transition-transform duration-500 ease-spring"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={`relative z-10 h-[26px] truncate rounded-[8px] px-1.5 text-[12px] font-medium transition-colors duration-200 max-lg:h-9 max-lg:text-[13px] ${
            o.value === value ? 'text-ink-primary' : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
