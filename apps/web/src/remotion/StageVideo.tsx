'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Video, getRemotionEnvironment, useVideoConfig } from 'remotion';
import {
  drawCover,
  drawSegmentedFrame,
  ensureImageSegmenter,
  getBgRemovalStatus,
  type View,
} from '@/lib/bg-removal';
import { gradeFrame, type GradeSettings } from '@/lib/color-grade';
import type { BackgroundRemovalConfig } from '@/types/timeline';

/**
 * A video whose every picture passes through the same steps as in the export:
 * colour grade, background removal, camera. Remotion plays the <video>; the canvas
 * on top shows the finished picture. If drawing fails, the plain video stays visible.
 */
export const StageVideo: React.FC<{
  src: string;
  startFrom: number;
  endAt: number;
  volume: number | ((f: number) => number);
  view: View;
  grade: GradeSettings | null;
  /** Share of the full frame height this video fills (split screen). */
  heightRatio?: number;
  bgRemoval?: BackgroundRemovalConfig;
  filter?: string;
}> = ({ src, startFrom, endAt, volume, view, grade, heightRatio = 1, bgRemoval, filter }) => {
  const { width, height } = useVideoConfig();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [, setAiReady] = useState(() => getBgRemovalStatus().status === 'ready');
  const serverRender = getRemotionEnvironment().isRendering;

  const wantsAi = Boolean(bgRemoval?.enabled);
  useEffect(() => {
    if (!wantsAi) return;
    let active = true;
    ensureImageSegmenter().then(
      () => active && setAiReady(true),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [wantsAi]);

  const bgUrl = bgRemoval?.customBgUrl;
  useEffect(() => {
    if (!bgUrl) {
      setBgImg(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => active && setBgImg(img);
    img.src = bgUrl;
    return () => {
      active = false;
    };
  }, [bgUrl]);

  // Half of full HD is sharper than the stage on any screen it is shown on.
  const w = Math.round(width / 2);
  const h = Math.round((height / 2) * heightRatio);

  const paint = () => {
    const video = videoRef.current;
    const ctx = canvasRef.current?.getContext('2d');
    if (!video || !ctx || video.readyState < 2 || video.videoWidth === 0) return;
    const raw = { image: video, width: video.videoWidth, height: video.videoHeight };
    const frame = gradeFrame(raw, grade, Math.max(width, height) * 0.75);
    if (bgRemoval?.enabled) {
      drawSegmentedFrame({ ctx, frame, width: w, height: h, config: bgRemoval, customBgImg: bgImg, view });
    } else drawCover(ctx, frame, { x: 0, y: 0, w, h }, view);
  };
  const latest = useRef(paint);
  latest.current = paint;

  // Every frame renders this component again, so this keeps up with playback.
  useEffect(() => {
    latest.current();
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // While paused the right picture arrives only when the seek has landed.
    const draw = () => latest.current();
    const events = ['seeked', 'loadeddata', 'canplay'] as const;
    for (const e of events) video.addEventListener(e, draw);
    return () => {
      for (const e of events) video.removeEventListener(e, draw);
    };
  }, [src]);

  return (
    <>
      <Video
        ref={videoRef}
        src={src}
        startFrom={startFrom}
        endAt={endAt}
        volume={volume}
        style={{
          position: 'absolute',
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: `${(view.x * 100).toFixed(2)}% ${(view.y * 100).toFixed(2)}%`,
          transform: `scale(${view.zoom.toFixed(4)})`,
          transformOrigin: `${(view.x * 100).toFixed(2)}% ${(view.y * 100).toFixed(2)}%`,
          filter,
        }}
      />
      {serverRender ? null : (
        <canvas ref={canvasRef} width={w} height={h} style={{ position: 'absolute', width: '100%', height: '100%' }} />
      )}
    </>
  );
};
