'use client';

import React from 'react';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

export const Slider: React.FC<SliderProps> = ({ label, value, min, max, step = 1, format, onChange }) => (
  <label className="block px-3.5 py-2">
    <span className="flex items-baseline justify-between text-[12px] text-ink-secondary max-lg:text-[14px]">
      <span>{label}</span>
      <span className="tabular-nums text-ink-primary">{format ? format(value) : value}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="slider"
      style={{ '--fill-to': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
    />
  </label>
);
