'use client';

import React from 'react';

interface AppleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  color?: 'blue' | 'green';
  ariaLabel?: string;
}

/**
 * Authentic iOS / macOS Sequoia pill switch with spring-like thumb slide.
 */
export const AppleSwitch: React.FC<AppleSwitchProps> = ({
  checked,
  onChange,
  color = 'green',
  ariaLabel,
}) => {
  const activeBg = color === 'blue' ? 'bg-accent-blue' : 'bg-accent-green';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${
        checked ? activeBg : 'bg-[#3A3A3F] light:bg-[#D1D1D6]'
      }`}
      style={{
        boxShadow: checked
          ? 'inset 0 1px 2px rgba(0, 0, 0, 0.22)'
          : 'inset 0 1px 2px rgba(0, 0, 0, 0.35)',
      }}
    >
      <span
        className={`inline-block h-[16px] w-[16px] transform rounded-full bg-white transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
        style={{
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.38)',
        }}
      />
    </button>
  );
};
