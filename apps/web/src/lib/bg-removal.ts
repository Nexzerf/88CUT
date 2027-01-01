'use client';

import type { BackgroundRemovalConfig } from '@/types/timeline';

type ImageSegmenterInstance = {
  segmentForVideo: (
    video: HTMLVideoElement,
    timestampMs: number,
  ) => {
    confidenceMasks?: Array<{
      width: number;
      height: number;
      getAsFloat32Array: () => Float32Array;
    }>;
    categoryMask?: {
      width: number;
      height: number;
      getAsUint8Array: () => Uint8Array;
    };
    close?: () => void;
  };
  segment: (
    image: TexImageSource,
  ) => {
    confidenceMasks?: Array<{
      width: number;
      height: number;
      getAsFloat32Array: () => Float32Array;
    }>;
    categoryMask?: {
      width: number;
      height: number;
      getAsUint8Array: () => Uint8Array;
    };
    close?: () => void;
  };
};

let segmenterPromise: Promise<ImageSegmenterInstance> | null = null;
let segmenterInstance: ImageSegmenterInstance | null = null;
let segmenterStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
let segmenterError: string | null = null;

// Reusable scratch canvases to avoid GC churn at 30fps
let maskCanvas: HTMLCanvasElement | null = null;
let fgCanvas: HTMLCanvasElement | null = null;
let lastVideoTs = -1;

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
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm',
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

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  centerXPercent = 50,
  scale = 1,
) {
  if (srcW <= 0 || srcH <= 0) return;
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  let drawW = dstW;
  let drawH = dstH;
  if (srcRatio > dstRatio) {
    drawH = dstH * scale;
    drawW = drawH * srcRatio;
  } else {
    drawW = dstW * scale;
    drawH = drawW / srcRatio;
  }
  const extraX = drawW - dstW;
  const offsetX = -(extraX * (centerXPercent / 100));
  const offsetY = -((drawH - dstH) * 0.45);
  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
}

function drawStudioBackground(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  config: BackgroundRemovalConfig,
  customBgImg: HTMLImageElement | null,
  centerXPercent: number,
  zoomScale: number,
) {
  switch (config.mode) {
    case 'blur': {
      ctx.save();
      ctx.filter = `blur(${Math.max(2, config.blurAmount)}px) brightness(0.86)`;
      drawCover(
        ctx,
        video,
        video.videoWidth,
        video.videoHeight,
        width,
        height,
        centerXPercent,
        zoomScale * 1.06,
      );
      ctx.restore();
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
          customBgImg,
          customBgImg.naturalWidth,
          customBgImg.naturalHeight,
          width,
          height,
          50,
          1,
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
 * Composites a single video frame with MediaPipe AI person segmentation onto `ctx`.
 * Falls back cleanly to raw video draw if segmenter is still initializing.
 */
export function drawSegmentedVideoFrame(params: {
  ctx: CanvasRenderingContext2D;
  video: HTMLVideoElement;
  width: number;
  height: number;
  config: BackgroundRemovalConfig;
  customBgImg?: HTMLImageElement | null;
  centerXPercent?: number;
  zoomScale?: number;
}): boolean {
  const {
    ctx,
    video,
    width,
    height,
    config,
    customBgImg = null,
    centerXPercent = 50,
    zoomScale = 1,
  } = params;

  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return false;
  }

  if (!config.enabled || !segmenterInstance) {
    drawCover(ctx, video, video.videoWidth, video.videoHeight, width, height, centerXPercent, zoomScale);
    return false;
  }

  // Prepare scratch canvases
  if (!fgCanvas) fgCanvas = document.createElement('canvas');
  if (fgCanvas.width !== width || fgCanvas.height !== height) {
    fgCanvas.width = width;
    fgCanvas.height = height;
  }
  const fgCtx = fgCanvas.getContext('2d');
  if (!fgCtx) return false;

  // Draw background first on output canvas
  drawStudioBackground(ctx, video, width, height, config, customBgImg, centerXPercent, zoomScale);

  // Run MediaPipe selfie segmentation on the video frame
  let maskData: Float32Array | null = null;
  let maskW = 0;
  let maskH = 0;
  let result: ReturnType<ImageSegmenterInstance['segment']> | null = null;

  try {
    // IMAGE mode works reliably on arbitrary seeked frames (great for scrubbing & export!)
    lastVideoTs = Math.max(lastVideoTs + 1, performance.now());
    result = segmenterInstance.segment(video);
    const conf = result.confidenceMasks?.[0];
    if (conf) {
      maskData = conf.getAsFloat32Array();
      maskW = conf.width;
      maskH = conf.height;
    }
  } catch {
    drawCover(ctx, video, video.videoWidth, video.videoHeight, width, height, centerXPercent, zoomScale);
    return false;
  }

  if (!maskData || maskW <= 0 || maskH <= 0) {
    result?.close?.();
    drawCover(ctx, video, video.videoWidth, video.videoHeight, width, height, centerXPercent, zoomScale);
    return false;
  }

  if (!maskCanvas) maskCanvas = document.createElement('canvas');
  if (maskCanvas.width !== maskW || maskCanvas.height !== maskH) {
    maskCanvas.width = maskW;
    maskCanvas.height = maskH;
  }
  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) {
    result?.close?.();
    return false;
  }

  const imgData = mCtx.createImageData(maskW, maskH);
  const pixels = imgData.data;
  const total = maskW * maskH;
  // Soft smoothstep threshold for clean hair/shoulder matte
  for (let i = 0; i < total; i++) {
    const p = maskData[i]; // person confidence [0..1]
    const alpha = p <= 0.35 ? 0 : p >= 0.65 ? 255 : Math.round(((p - 0.35) / 0.3) * 255);
    const o = i * 4;
    pixels[o] = 255;
    pixels[o + 1] = 255;
    pixels[o + 2] = 255;
    pixels[o + 3] = alpha;
  }
  mCtx.putImageData(imgData, 0, 0);
  result?.close?.();

  // Build masked foreground on fgCanvas
  fgCtx.clearRect(0, 0, width, height);
  fgCtx.save();
  if (config.edgeSoftness > 0) {
    fgCtx.filter = `blur(${config.edgeSoftness}px)`;
  }
  drawCover(fgCtx, maskCanvas, maskW, maskH, width, height, centerXPercent, zoomScale);
  fgCtx.restore();

  fgCtx.globalCompositeOperation = 'source-in';
  drawCover(fgCtx, video, video.videoWidth, video.videoHeight, width, height, centerXPercent, zoomScale);
  fgCtx.globalCompositeOperation = 'source-over';

  // Composite cutout subject over background
  ctx.drawImage(fgCanvas, 0, 0, width, height);
  return true;
}
