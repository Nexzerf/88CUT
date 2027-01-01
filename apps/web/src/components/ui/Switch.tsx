'use client';

import React from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

/** iOS switch: the thumb stretches while pressed and slides on a spring. */
export const Switch: React.FC<SwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`group relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-300 after:absolute after:-inset-2 ${
      checked ? 'bg-[#30B650]' : 'bg-fill/40'
    }`}
  >
    <span
      className={`absolute top-[2px] h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/0.28)] transition-[left,width] duration-500 ease-spring group-active:w-[27px] ${
        checked ? 'left-[20px] group-active:left-[15px]' : 'left-[2px]'
      }`}
    />
  </button>
);

export const SwitchRow: React.FC<SwitchProps & { label: string; hint?: string }> = ({ label, hint, ...sw }) => (
  <div className="flex min-h-[44px] items-center justify-between gap-3 px-3.5 py-2">
    <div className="min-w-0">
      <div className="text-[13px] text-ink-primary max-lg:text-[15px]">{label}</div>
      {hint ? <div className="mt-0.5 text-[11px] leading-snug text-ink-muted max-lg:text-[12px]">{hint}</div> : null}
    </div>
    <Switch {...sw} />
  </div>
);
