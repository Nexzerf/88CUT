'use client';

import { measureGrade, type PictureSample } from './color-grade';
import { openFrameSource } from './frame-source';
import type { FrameImage } from './bg-removal';
import type { ClipGrade } from '@/types/timeline';

/** Looks at a few pictures of each clip: where the face is, and what the colours need. */

interface Detection {
  boundingBox?: { originX: number; originY: number; width: number; height: number };
  categories?: Array<{ score: number }>;
}
interface FaceDetectorInstance {
  detect: (image: TexImageSource) => { detections: Detection[] };
}

/** Keep in step with the version pinned in package.json: the wasm must match the JS. */
const MEDIAPIPE_VERSION = '0.10.35';
let detector: Promise<FaceDetectorInstance | null> | null = null;

function faceDetector(): Promise<FaceDetectorInstance | null> {
  detector ??= (async () => {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const files = await vision.FilesetResolver.forVisionTasks(
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
      );
      return (await vision.FaceDetector.createFromOptions(files, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite',
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.45,
      })) as unknown as FaceDetectorInstance;
    } catch (err) {
      console.warn('[88CUT] Face detection unavailable:', err);
      detector = null;
      return null;
    }
  })();
  return detector;
}

export interface Face {
  sec: number;
  /** Centre and size, 0..1 of the picture. */
  x: number;
  y: number;
  h: number;
  w: number;
}

export interface ClipLook {
  width: number;
  height: number;
  faces: Face[];
  grade?: ClipGrade;
}

function shrink(img: FrameImage, box: { x: number; y: number; w: number; h: number }, longSide: number): HTMLCanvasElement {
  const k = longSide / Math.max(box.w, box.h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(box.w * k));
  canvas.height = Math.max(1, Math.round(box.h * k));
  canvas
    .getContext('2d', { willReadFrequently: true })
    ?.drawImage(img.image, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The detector sees people up close best, so small faces get a second look at the upper half. */
function findFace(det: FaceDetectorInstance, img: FrameImage, near: Face | undefined): Omit<Face, 'sec'> | undefined {
  const { width: W, height: H } = img;
  const side = Math.min(W, H);
  const areas = [
    { x: 0, y: 0, w: W, h: H },
    { x: (W - side) / 2, y: Math.min(H - side, H * 0.08), w: side, h: side },
    { x: W / 2 - side * 0.3, y: Math.min(H - side * 0.6, H * 0.18), w: side * 0.6, h: side * 0.6 },
  ];
  for (const a of areas) {
    const canvas = shrink(img, a, 512);
    const faces = det
      .detect(canvas)
      .detections.filter((d) => d.boundingBox)
      .map((d) => {
        const b = d.boundingBox!;
        const sx = a.w / canvas.width / W;
        const sy = a.h / canvas.height / H;
        return {
          x: a.x / W + (b.originX + b.width / 2) * sx,
          y: a.y / H + (b.originY + b.height / 2) * sy,
          w: b.width * sx,
          h: b.height * sy,
        };
      })
      .filter((f) => f.h > 0.035);
    if (faces.length === 0) continue;
    // The speaker is the biggest face, or the one that was speaking a moment ago.
    const value = (f: Omit<Face, 'sec'>) => f.h - (near ? Math.hypot(f.x - near.x, f.y - near.y) * 0.25 : 0);
    return faces.reduce((p, c) => (value(c) > value(p) ? c : p));
  }
  return undefined;
}

export async function inspectClip(
  blob: Blob,
  url: string,
  times: number[],
  want: { faces: boolean; grade: boolean },
  signal?: AbortSignal,
): Promise<ClipLook | null> {
  const det = want.faces ? await faceDetector() : null;
  let source;
  try {
    source = await openFrameSource(blob, url, 400, 711);
  } catch {
    return null;
  }
  try {
    const faces: Face[] = [];
    const samples: PictureSample[] = [];
    let size = { width: 0, height: 0 };
    for (let i = 0; i < times.length; i++) {
      if (signal?.aborted) break;
      const img = await source.frameAt(times[i], `look-${i}`);
      if (!img) continue;
      size = { width: img.width, height: img.height };
      let face: Omit<Face, 'sec'> | undefined;
      try {
        face = det ? findFace(det, img, faces[faces.length - 1]) : undefined;
      } catch {
        // One unreadable picture must not stop the edit.
      }
      if (face) faces.push({ ...face, sec: times[i] });
      if (want.grade && samples.length < 8) {
        const small = shrink(img, { x: 0, y: 0, w: img.width, h: img.height }, 160);
        const data = small.getContext('2d')!.getImageData(0, 0, small.width, small.height);
        samples.push({
          data: data.data,
          width: small.width,
          height: small.height,
          face: face && { x: face.x - face.w / 2, y: face.y - face.h / 2, w: face.w, h: face.h },
        });
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    return { ...size, faces, grade: want.grade ? measureGrade(samples) : undefined };
  } catch (err) {
    console.warn('[88CUT] Could not look at a clip:', err);
    return null;
  } finally {
    source.dispose();
  }
}
