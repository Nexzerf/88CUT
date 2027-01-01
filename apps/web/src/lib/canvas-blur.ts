/** Blurs and draws a canvas. Safari has no canvas `filter`, so it gets a resize-based blur. */

let small: HTMLCanvasElement | null = null;

export function supportsCanvasFilter(): boolean {
  return typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;
}

export function drawBlurred(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  radius: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  if (radius < 0.4) {
    ctx.drawImage(source, dx, dy, dw, dh);
    return;
  }
  if (supportsCanvasFilter()) {
    const prev = ctx.filter;
    ctx.filter = `blur(${radius.toFixed(2)}px)`;
    ctx.drawImage(source, dx, dy, dw, dh);
    ctx.filter = prev;
    return;
  }
  const factor = Math.max(2, radius * 1.1);
  small ??= document.createElement('canvas');
  const w = Math.max(2, Math.round(source.width / factor));
  const h = Math.max(2, Math.round(source.height / factor));
  if (small.width !== w || small.height !== h) {
    small.width = w;
    small.height = h;
  }
  const sctx = small.getContext('2d');
  if (!sctx) return;
  sctx.clearRect(0, 0, w, h);
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(source, 0, 0, w, h);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Four offset copies soften the grid that plain upscaling would leave behind.
  const alpha = ctx.globalAlpha;
  const o = factor * 0.35;
  [[-o, -o], [o, -o], [-o, o], [o, o]].forEach(([ox, oy], i) => {
    ctx.globalAlpha = alpha / (i + 1);
    ctx.drawImage(small!, dx + ox, dy + oy, dw, dh);
  });
  ctx.restore();
}
