import type { Config } from 'tailwindcss';

/** Channel variables, so opacity modifiers such as bg-panel/80 work in both themes. */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: [
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/remotion/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: token('bg-canvas'),
        stage: token('bg-stage'),
        panel: token('bg-panel'),
        elevated: token('bg-elevated'),
        hover: token('bg-hover'),
        thumb: token('bg-thumb'),
        fill: token('fill'),
        line: token('line'),
        hairline: 'var(--hairline)',
        menu: 'var(--menu)',
        ink: {
          primary: token('text-primary'),
          secondary: token('text-secondary'),
          muted: token('text-muted'),
        },
        accent: {
          blue: token('blue'),
          green: token('green'),
          amber: token('amber'),
          red: token('red'),
          // Filled buttons: white text stays readable on this one in both themes.
          fill: '#0071E3',
        },
      },
      opacity: { 8: '0.08', 12: '0.12', 18: '0.18', 24: '0.24', 36: '0.36' },
      boxShadow: { pop: 'var(--shadow-pop)' },
      transitionTimingFunction: { spring: 'var(--spring)', bouncy: 'var(--spring-bouncy)' },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"88 UI"', '"Noto Sans Thai"', 'system-ui', 'sans-serif'],
        mono: ['"SF Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
