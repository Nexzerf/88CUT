'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { drawSegmentedFrame, ensureImageSegmenter, getBgRemovalStatus } from '@/lib/bg-removal';
import type { BackgroundRemovalConfig } from '@/types/timeline';

/**
 * Background-removed video, kept in step with Remotion's clock. Until the model has
 * loaded it simply shows the original picture; loading progress belongs to the app's
 * own UI, never on top of the video.
 */
export const BgRemovedVideo: React.FC<{
  src: string;
  startFromSec: number;
  centerXPercent: number;
  zoomScale: number;
  config: BackgroundRemovalConfig;
  filter?: string;
}> = ({ src, startFromSec, centerXPercent, zoomScale, config, filter }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  // Later clips mount with the model already loaded and must not start from scratch.
  const [aiReady, setAiReady] = useState(() => getBgRemovalStatus().status === 'ready');

  const previewW = width > height ? 640 : 360;
  const previewH = width > height ? 360 : 640;

  useEffect(() => {
    let active = true;
    ensureImageSegmenter().then(
      () => active && setAiReady(true),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!config.customBgUrl) {
      setBgImg(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => active && setBgImg(img);
    img.src = config.customBgUrl;
    return () => {
      active = false;
    };
  }, [config.customBgUrl]);

  useEffect(() => {
    const video = videoRef.current;
    const ctx = canvasRef.current?.getContext('2d');
    if (!video || !ctx) return;

    const paint = () => {
      if (video.readyState < 2) return;
      drawSegmentedFrame({
        ctx,
        frame: { image: video, width: video.videoWidth, height: video.videoHeight },
        width: previewW,
        height: previewH,
        config,
        customBgImg: bgImg,
        centerXPercent,
        zoomScale,
      });
    };
    const sync = () => {
      // Interrupting a seek with another one would starve playback of any picture.
      if (video.seeking) return;
      const target = Math.max(0, startFromSec + frame / fps);
      if (Math.abs(video.currentTime - target) > 0.02) video.currentTime = target;
      else paint();
    };
    const onSeeked = () => {
      paint();
      const target = Math.max(0, startFromSec + frame / fps);
      if (target < video.duration && Math.abs(video.currentTime - target) > 0.02) sync();
    };
    // Paint when the seek has landed, not before: otherwise the old picture is shown.
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', sync);
    if (video.readyState >= 1) sync();
    return () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', sync);
    };
  }, [frame, fps, startFromSec, centerXPercent, zoomScale, config, aiReady, bgImg, previewW, previewH]);

  return (
    <>
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        preload="auto"
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
      />
      <canvas
        ref={canvasRef}
        width={previewW}
        height={previewH}
        style={{ width: '100%', height: '100%', objectFit: 'cover', filter }}
      />
    </>
  );
};
