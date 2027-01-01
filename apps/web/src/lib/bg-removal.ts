'use client';

import type { BackgroundRemovalConfig } from '@/types/timeline';
import { drawBlurred, supportsCanvasFilter } from './canvas-blur';

type Mask = { width: number; height: number; getAsFloat32Array: () => Float32Array };
type ImageSegmenterInstance = {
  segment: (image: TexImageSource) => { confidenceMasks?: Mask[]; close?: () => void };
};

/** A decoded picture: a playing <video> in the preview, a canvas during export. */
export interface FrameImage {
  image: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | OffscreenCanvas;
  width: number;
  height: number;
}

/** Keep in step with the version pinned in package.json: the wasm must match the JS. */
const MEDIAPIPE_VERSION = '0.10.35';

let segmenterPromise: Promise<ImageSegmenterInstance> | null = null;
let segmenterInstance: ImageSegmenterInstance | null = null;
let segmenterStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
let segmenterError: string | null = null;

// Reusable scratch canvases to avoid GC churn at 30fps
let maskCanvas: HTMLCanvasElement | null = null;
let fgCanvas: HTMLCanvasElement | null = null;
let bgCanvas: HTMLCanvasElement | null = null;

export function getBgRemovalStatus(): {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
} {
  return { status: segmenterStatus, error: segmenterError };
}

export async function ensureImageSegmenter(): Promise<ImageSegmenterInstance> {
  if (segmenterInstance) return segmenterInstance;
  if (segmenterPromise) return segmenterPromise;

  segmenterStatus = 'loading';
  segmenterError = null;

  segmenterPromise = (async () => {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const wasmFileset = await vision.FilesetResolver.forVisionTasks(
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
      );
      const modelUrl =
        'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

      let created: ImageSegmenterInstance;
      try {
        created = (await vision.ImageSegmenter.createFromOptions(wasmFileset, {
          baseOptions: {
            modelAssetPath: modelUrl,
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as ImageSegmenterInstance;
      } catch {
        // Graceful CPU fallback when WebGL delegate is unavailable
        created = (await vision.ImageSegmenter.createFromOptions(wasmFileset, {
          baseOptions: {
            modelAssetPath: modelUrl,
            delegate: 'CPU',
          },
          runningMode: 'IMAGE',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as ImageSegmenterInstance;
      }

      segmenterInstance = created;
      segmenterStatus = 'ready';
      return created;
    } catch (err) {
      segmenterStatus = 'error';
      segmenterError = err instanceof Error ? err.message : 'Failed to load AI segmenter';
      segmenterPromise = null;
      throw err;
    }
  })();

  return segmenterPromise;
}

/** Where the camera looks: the face's place in the source picture, 0..1, and the zoom on it. */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const PLAIN_VIEW: View = { x: 0.5, y: 0.4, zoom: 1 };
/** Height in the finished frame that the face drifts towards as the camera moves in. */
const FACE_LINE = 0.42;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fills `dst` with the picture, keeping the face centred as far as the picture's edges allow. */
export function coverBox(srcW: number, srcH: number, dst: Box, view: View = PLAIN_VIEW): Box {
  const fit = Math.max(dst.w / srcW, dst.h / srcH) * Math.max(1, view.zoom);
  const w = srcW * fit;
  const h = srcH * fit;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return {
    x: clamp(dst.x + dst.w / 2 - view.x * w, dst.x + dst.w - w, dst.x),
    y: clamp(dst.y + dst.h * FACE_LINE - view.y * h, dst.y + dst.h - h, dst.y),
    w,
    h,
  };
}

export function drawCover(ctx: CanvasRenderingContext2D, src: FrameImage, dst: Box, view: View = PLAIN_VIEW) {
  if (src.width <= 0 || src.height <= 0) return;
  const box = coverBox(src.width, src.height, dst, view);
  ctx.drawImage(src.image, box.x, box.y, box.w, box.h);
}

function drawStudioBackground(
  ctx: CanvasRenderingContext2D,
  frame: FrameImage,
  width: number,
  height: number,
  config: BackgroundRemovalConfig,
  customBgImg: HTMLImageElement | null,
  view: View,
) {
  const full = { x: 0, y: 0, w: width, h: height };
  switch (config.mode) {
    case 'blur': {
      // Blur on a quarter-size canvas: same look, a fraction of the work.
      bgCanvas ??= document.createElement('canvas');
      const w = Math.round(width / 4);
      const h = Math.round(height / 4);
      if (bgCanvas.width !== w || bgCanvas.height !== h) {
        bgCanvas.width = w;
        bgCanvas.height = h;
      }
      const bctx = bgCanvas.getContext('2d');
      if (!bctx) return;
      drawCover(bctx, frame, { x: 0, y: 0, w, h }, view);
      const pad = Math.min(width, height) * 0.05;
      const radius = Math.max(2, config.blurAmount) * (Math.min(width, height) / 360);
      drawBlurred(ctx, bgCanvas, radius, -pad, -pad, width + pad * 2, height + pad * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(0, 0, width, height);
      return;
    }
    case 'gradient-camt': {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#1B102E');
      grad.addColorStop(0.48, '#2C1427');
      grad.addColorStop(1, '#4C1D0B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Soft studio key-light glow behind speaker
      const rad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.36,
        width * 0.04,
        width * 0.5,
        height * 0.42,
        width * 0.72,
      );
      rad.addColorStop(0, 'rgba(234, 88, 12, 0.32)');
      rad.addColorStop(0.55, 'rgba(109, 40, 217, 0.16)');
      rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);
      return;
    }
    case 'gradient-studio': {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#1A1D24');
      grad.addColorStop(0.5, '#111318');
      grad.addColorStop(1, '#090A0D');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const rad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.35,
        10,
        width * 0.5,
        height * 0.4,
        width * 0.65,
      );
      rad.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
      rad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);
      return;
    }
    case 'green-screen': {
      ctx.fillStyle = '#00FF00';
      ctx.fillRect(0, 0, width, height);
      return;
    }
    case 'custom-image': {
      if (customBgImg && customBgImg.complete && customBgImg.naturalWidth > 0) {
        drawCover(
          ctx,
          { image: customBgImg, width: customBgImg.naturalWidth, height: customBgImg.naturalHeight },
          full,
        );
        return;
      }
      ctx.fillStyle = config.solidColor || '#141418';
      ctx.fillRect(0, 0, width, height);
      return;
    }
    case 'solid':
    default: {
      ctx.fillStyle = config.solidColor || '#141418';
      ctx.fillRect(0, 0, width, height);
      return;
    }
  }
}

/**
 * Composites one picture with the person cut out onto `ctx`. While the model is
 * still loading the untouched picture is drawn, so the stage never goes blank.
 */
export function drawSegmentedFrame(params: {
  ctx: CanvasRenderingContext2D;
  frame: FrameImage;
  width: number;
  height: number;
  config: BackgroundRemovalConfig;
  customBgImg?: HTMLImageElement | null;
  view?: View;
}): boolean {
  const { ctx, frame, width, height, config, customBgImg = null, view = PLAIN_VIEW } = params;
  if (frame.width <= 0 || frame.height <= 0) return false;
  const full = { x: 0, y: 0, w: width, h: height };
  const drawPlain = () => {
    drawCover(ctx, frame, full, view);
    return false;
  };
  if (!config.enabled || !segmenterInstance) return drawPlain();

  let mask: Float32Array | null = null;
  let maskW = 0;
  let maskH = 0;
  try {
    const result = segmenterInstance.segment(frame.image as TexImageSource);
    const conf = result.confidenceMasks?.[0];
    if (conf) {
      mask = conf.getAsFloat32Array();
      maskW = conf.width;
      maskH = conf.height;
    }
    result.close?.();
  } catch {
    return drawPlain();
  }
  if (!mask || maskW <= 0 || maskH <= 0) return drawPlain();

  fgCanvas ??= document.createElement('canvas');
  if (fgCanvas.width !== width || fgCanvas.height !== height) {
    fgCanvas.width = width;
    fgCanvas.height = height;
  }
  maskCanvas ??= document.createElement('canvas');
  if (maskCanvas.width !== maskW || maskCanvas.height !== maskH) {
    maskCanvas.width = maskW;
    maskCanvas.height = maskH;
  }
  const fgCtx = fgCanvas.getContext('2d');
  const mCtx = maskCanvas.getContext('2d');
  if (!fgCtx || !mCtx) return drawPlain();

  const img = mCtx.createImageData(maskW, maskH);
  for (let i = 0; i < mask.length; i++) {
    const t = Math.max(0, Math.min(1, (mask[i] - 0.35) / 0.3));
    img.data[i * 4 + 3] = Math.round(t * t * (3 - 2 * t) * 255);
  }
  mCtx.putImageData(img, 0, 0);

  drawStudioBackground(ctx, frame, width, height, config, customBgImg, view);

  fgCtx.globalCompositeOperation = 'source-over';
  fgCtx.clearRect(0, 0, width, height);
  // The mask covers the whole picture, so it must follow the picture's own geometry.
  const maskFrame = { image: maskCanvas, width: frame.width, height: frame.height };
  const soft = config.edgeSoftness * (Math.min(width, height) / 360);
  if (soft > 0 && supportsCanvasFilter()) fgCtx.filter = `blur(${soft.toFixed(1)}px)`;
  drawCover(fgCtx, maskFrame, full, view);
  if (supportsCanvasFilter()) fgCtx.filter = 'none';
  fgCtx.globalCompositeOperation = 'source-in';
  drawCover(fgCtx, frame, full, view);
  fgCtx.globalCompositeOperation = 'source-over';

  ctx.drawImage(fgCanvas, 0, 0, width, height);
  return true;
}
