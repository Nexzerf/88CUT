'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { drawSegmentedVideoFrame, ensureImageSegmenter } from '@/lib/bg-removal';
import type { BackgroundRemovalConfig } from '@/types/timeline';

interface BgRemovedVideoProps {
  src: string;
  startFromSec: number;
  centerXPercent: number;
  zoomScale: number;
  config: BackgroundRemovalConfig;
  transform?: string;
  filter?: string;
  muted?: boolean;
}

/**
 * Live AI Background-Removed video surface synchronized to Remotion's frame clock.
 * Runs MediaPipe Selfie Segmenter on-device (WebGL GPU / CPU fallback) at preview resolution.
 */
export const BgRemovedVideo: React.FC<BgRemovedVideoProps> = ({
  src,
  startFromSec,
  centerXPercent,
  zoomScale,
  config,
  transform,
  filter,
  muted = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const [aiReady, setAiReady] = useState(false);

  // Preview resolution keeps real-time segmentation silky smooth (30fps)
  const previewW = width > height ? 640 : 360;
  const previewH = width > height ? 360 : 640;

  useEffect(() => {
    let active = true;
    void ensureImageSegmenter()
      .then(() => {
        if (active) setAiReady(true);
      })
      .catch(() => {
        if (active) setAiReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!config.customBgUrl) {
      bgImgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = config.customBgUrl;
    bgImgRef.current = img;
  }, [config.customBgUrl]);

  // Sync hidden <video> element with Remotion frame & render segmented frame to canvas
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const targetTime = Math.max(0, startFromSec + frame / fps);
    if (Math.abs(video.currentTime - targetTime) > 0.08 && video.readyState >= 1) {
      try {
        video.currentTime = targetTime;
      } catch {
        // ignore seek race
      }
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const paint = () => {
      drawSegmentedVideoFrame({
        ctx,
        video,
        width: previewW,
        height: previewH,
        config,
        customBgImg: bgImgRef.current,
        centerXPercent,
        zoomScale,
      });
    };

    if (video.readyState >= 2) {
      paint();
    } else {
      video.addEventListener('loadeddata', paint, { once: true });
    }
  }, [frame, fps, startFromSec, centerXPercent, zoomScale, config, aiReady, previewW, previewH]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <video
        ref={videoRef}
        src={src}
        muted={muted}
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
        }}
      />
      <canvas
        ref={canvasRef}
        width={previewW}
        height={previewH}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform,
          filter,
        }}
      />
      {!aiReady ? (
        <div
          style={{
            position: 'absolute',
            top: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 16px',
            borderRadius: 999,
            backgroundColor: 'rgba(13, 13, 15, 0.8)',
            color: '#F5F5F7',
            fontSize: 18,
            fontFamily: '"LINE Seed Sans TH", -apple-system, sans-serif',
            border: '1px solid rgba(255,255,255,0.15)',
          }}
        >
          Loading AI Background Removal…
        </div>
      ) : null}
    </div>
  );
};
