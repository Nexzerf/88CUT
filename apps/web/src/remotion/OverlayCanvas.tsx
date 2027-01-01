import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  getRemotionEnvironment,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { drawOverlays, ensureOverlayFonts, type OverlayAssets } from '@/lib/overlay-renderer';
import type { TimelineJSON } from '@/types/timeline';

/** Every caption, title, sticker and end card, drawn by the same code as the export. */
export const OverlayCanvas: React.FC<{ timeline: TimelineJSON }> = ({ timeline }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [assets, setAssets] = useState<OverlayAssets>({});
  const [fontsReady, setFontsReady] = useState(0);

  const isRendering = getRemotionEnvironment().isRendering;
  // The preview is displayed far below 1080p, so a lighter canvas keeps phones smooth.
  const ratio = isRendering ? 1 : 2 / 3;
  const cw = Math.round(width * ratio);
  const ch = Math.round(height * ratio);

  const style = timeline.meta.captionStyle;
  const fontKey = `${style?.fontFamily}|${style?.headlineFontFamily}`;
  useLayoutEffect(() => {
    let alive = true;
    const handle = isRendering ? delayRender('overlay fonts') : null;
    void ensureOverlayFonts(timeline).finally(() => {
      if (alive) setFontsReady((n) => n + 1);
      if (handle !== null) continueRender(handle);
    });
    return () => {
      alive = false;
    };
    // Fonts only depend on the chosen families, not on every timeline edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontKey, isRendering]);

  const outro = timeline.outroCard;
  const logoSrc = outro?.enabled ? outro.imageSrc : null;
  const baseUrl = timeline.meta.fontBaseUrl ?? '';
  useLayoutEffect(() => {
    if (!logoSrc) return;
    let alive = true;
    const handle = isRendering ? delayRender('outro logo') : null;
    const img = new Image();
    const done = () => {
      if (alive && img.naturalWidth > 0) setAssets({ outroLogo: img });
      if (handle !== null) continueRender(handle);
    };
    img.onload = done;
    img.onerror = done;
    img.src = /^https?:|^blob:|^data:/.test(logoSrc)
      ? logoSrc
      : `${baseUrl.replace(/\/+$/, '')}${logoSrc.startsWith('/') ? '' : '/'}${logoSrc}`;
    return () => {
      alive = false;
    };
  }, [logoSrc, baseUrl, isRendering]);

  useLayoutEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);
    drawOverlays(ctx, timeline, frame, cw, ch, assets);
  }, [timeline, frame, cw, ch, assets, fontsReady]);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <canvas ref={canvasRef} width={cw} height={ch} style={{ width: '100%', height: '100%' }} />
    </AbsoluteFill>
  );
};
