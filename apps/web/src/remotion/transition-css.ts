import type React from 'react';
import type { TransitionFrame } from '@/lib/timeline-math';

/** Converts a shared transition frame into CSS for a preview layer. */
export function transitionCss(tr: TransitionFrame): React.CSSProperties {
  const transform = [
    tr.tx || tr.ty ? `translate(${(tr.tx * 100).toFixed(2)}%, ${(tr.ty * 100).toFixed(2)}%)` : '',
    tr.scale !== 1 ? `scale(${tr.scale.toFixed(4)})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const filter = [
    tr.blur > 0.3 ? `blur(${tr.blur.toFixed(1)}px)` : '',
    tr.glitch > 0 ? `saturate(1.4) hue-rotate(${Math.round(tr.glitch * 70)}deg)` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    opacity: tr.opacity,
    transform: transform || undefined,
    filter: filter || undefined,
    clipPath: tr.reveal < 1 ? `inset(0 ${((1 - tr.reveal) * 100).toFixed(1)}% 0 0)` : undefined,
  };
}
