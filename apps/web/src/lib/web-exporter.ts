'use client';

import type { TimelineJSON } from '@/types/timeline';
import { drawSegmentedVideoFrame, ensureImageSegmenter } from './bg-removal';

export interface ExportProgress {
  stage: string;
  progress: number;
  detail?: string;
}

export interface WebExportResult {
  videoUrl: string;
  srtUrl: string;
  videoFileName: string;
  srtFileName: string;
  mimeType: string;
  videoBlob: Blob;
}

function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtString(timeline: TimelineJSON): string {
  const fps = timeline.meta.fps || 30;
  const hookOffsetSec =
    timeline.hookIntro && timeline.hookIntro.enabled
      ? Math.max(0.5, timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec)
      : 0;

  return timeline.captions
    .map((cap, idx) => {
      const start = cap.startFrame / fps + hookOffsetSec;
      const end = cap.endFrame / fps + hookOffsetSec;
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${cap.text.trim()}\n`;
    })
    .join('\n');
}

async function loadVideoElement(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.preload = 'auto';
    v.playsInline = true;
    v.muted = true;
    const timer = setTimeout(() => resolve(v), 8000);
    v.onloadeddata = () => {
      clearTimeout(timer);
      resolve(v);
    };
    v.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`Cannot load video: ${src}`));
    };
    v.src = src;
  });
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 60) - 0.04), timeSec));
  if (Math.abs(video.currentTime - clamped) < 0.015) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    const timer = setTimeout(done, 180);
    video.addEventListener(
      'seeked',
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
    try {
      video.currentTime = clamped;
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

function drawCoverVideo(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  scale = 1,
) {
  const sw = video.videoWidth || 1080;
  const sh = video.videoHeight || 1920;
  const srcRatio = sw / sh;
  const dstRatio = dw / dh;
  let rw = dw;
  let rh = dh;
  if (srcRatio > dstRatio) {
    rh = dh * scale;
    rw = rh * srcRatio;
  } else {
    rw = dw * scale;
    rh = rw / srcRatio;
  }
  const ox = dx - (rw - dw) * 0.5;
  const oy = dy - (rh - dh) * 0.45;
  ctx.drawImage(video, ox, oy, rw, rh);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

async function decodeUrlAudio(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return await ctx.decodeAudioData(buf);
  } catch {
    return null;
  }
}

/**
 * Mixes A-Roll voice (with Studio Vocal Polish EQ + Compressor), exact-timed SFX,
 * and Auto-Ducked BGM into a single stereo AudioBuffer synced to the exported video.
 */
async function renderMixedAudioBuffer(
  timeline: TimelineJSON,
  totalSec: number,
  hookOffsetSec: number,
): Promise<AudioBuffer | null> {
  try {
    const sr = 44100;
    const length = Math.max(sr, Math.ceil(totalSec * sr));
    const offline = new OfflineAudioContext(2, length, sr);

    const decodedCache = new Map<string, AudioBuffer | null>();
    const getDecoded = async (url: string) => {
      if (decodedCache.has(url)) return decodedCache.get(url) ?? null;
      const b = await decodeUrlAudio(offline as unknown as AudioContext, url);
      decodedCache.set(url, b);
      return b;
    };

    // Vocal polish master chain for A-Roll speech
    const voiceBus = offline.createGain();
    voiceBus.gain.value = 1.05;
    if (timeline.meta.vocalPolish) {
      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      const comp = offline.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.006;
      comp.release.value = 0.14;
      voiceBus.connect(hp);
      hp.connect(comp);
      comp.connect(offline.destination);
    } else {
      voiceBus.connect(offline.destination);
    }

    const fps = timeline.meta.fps || 30;

    // 1. Hook Intro audio
    if (timeline.hookIntro?.enabled) {
      const hookSrc = timeline.hookIntro.sourceClipSrc || timeline.aRollClips[0]?.src;
      if (hookSrc) {
        const buf = await getDecoded(hookSrc);
        if (buf) {
          const srcNode = offline.createBufferSource();
          srcNode.buffer = buf;
          const dur = Math.max(0.2, timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec);
          srcNode.connect(voiceBus);
          srcNode.start(0, timeline.hookIntro.sourceStartSec, dur);
        }
      }
    }

    // 2. A-Roll speech segments
    for (const clip of timeline.aRollClips) {
      const buf = await getDecoded(clip.src);
      if (!buf) continue;
      const srcNode = offline.createBufferSource();
      srcNode.buffer = buf;
      const when = hookOffsetSec + clip.timelineStartFrame / fps;
      const dur = Math.max(0.1, clip.durationInFrames / fps);
      srcNode.connect(voiceBus);
      srcNode.start(when, clip.sourceStartSec, Math.min(dur, Math.max(0.1, buf.duration - clip.sourceStartSec)));
    }

    // 3. SFX events
    for (const sfx of timeline.sfxEvents) {
      const buf = await getDecoded(sfx.src);
      if (!buf) continue;
      const srcNode = offline.createBufferSource();
      srcNode.buffer = buf;
      const gain = offline.createGain();
      gain.gain.value = Math.max(0, Math.min(1.5, sfx.volume));
      srcNode.connect(gain);
      gain.connect(offline.destination);
      const when = Math.max(0, (sfx.startFrame + (sfx.startFrame === 0 && timeline.hookIntro?.enabled ? 0 : Math.round(hookOffsetSec * fps))) / fps);
      srcNode.start(Math.min(totalSec - 0.05, when));
    }

    // 4. BGM track with smooth speech auto-ducking & tail fade
    if (timeline.bgmTrack?.src) {
      const bgmBuf = await getDecoded(timeline.bgmTrack.src);
      if (bgmBuf) {
        const bgmNode = offline.createBufferSource();
        bgmNode.buffer = bgmBuf;
        bgmNode.loop = true;
        const bgmGain = offline.createGain();
        const baseVol = timeline.bgmTrack.volume ?? 0.16;
        const duckVol = timeline.bgmTrack.duckedVolume ?? baseVol * 0.36;
        bgmGain.gain.setValueAtTime(baseVol, 0);

        for (const win of timeline.bgmTrack.duckingWindows ?? []) {
          const s = Math.max(0, hookOffsetSec + win.startFrame / fps);
          const e = Math.min(totalSec, hookOffsetSec + win.endFrame / fps);
          bgmGain.gain.linearRampToValueAtTime(duckVol, s + 0.12);
          bgmGain.gain.setValueAtTime(duckVol, Math.max(s + 0.12, e - 0.1));
          bgmGain.gain.linearRampToValueAtTime(baseVol, Math.min(totalSec, e + 0.18));
        }

        // Gentle fade out at tail
        bgmGain.gain.setValueAtTime(baseVol, Math.max(0, totalSec - 0.7));
        bgmGain.gain.linearRampToValueAtTime(0.001, totalSec);

        bgmNode.connect(bgmGain);
        bgmGain.connect(offline.destination);
        bgmNode.start(0, 0, totalSec);
      }
    }

    return await offline.startRendering();
  } catch (err) {
    console.warn('[88CUT Exporter] Audio mix fallback:', err);
    return null;
  }
}

/**
 * Exports the complete 88CUT TimelineJSON directly in the user's browser with:
 * - AI Background Removal (MediaPipe)
 * - All 8 Transitions & Punch-In Zooms
 * - A-Roll + B-Roll (fullscreen & split-top)
 * - Thai Captions (CMU & LINE Seed Sans TH fonts) + Cold-Open Hook + CAMT Orange Pills
 * - Animated Stickers & Emojis
 * - Official CAMT Logo End-Card
 * - Multi-track mixed audio (Vocal Polish + SFX + Auto-Ducked BGM)
 */
export async function exportTimelineInBrowser(params: {
  timeline: TimelineJSON;
  projectName: string;
  onProgress?: (p: ExportProgress) => void;
}): Promise<WebExportResult> {
  const { timeline, projectName, onProgress } = params;
  const emit = (stage: string, progress: number, detail?: string) =>
    onProgress?.({ stage, progress, detail });

  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการ Export วิดีโอ (แนะนำ Chrome หรือ Edge)');
  }

  const fps = timeline.meta.fps || 30;
  const isVertical = timeline.meta.height > timeline.meta.width;
  // Crisp 720p HD export keeps real-time encoding rock solid across all laptops/phones
  const outW = isVertical ? 720 : 1280;
  const outH = isVertical ? 1280 : 720;
  const scaleFactor = outW / (timeline.meta.width || 1080);

  const hookFrames =
    timeline.hookIntro && timeline.hookIntro.enabled
      ? Math.max(15, Math.round((timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec) * fps))
      : 0;
  const outroFrames =
    timeline.outroCard && timeline.outroCard.enabled
      ? Math.max(15, timeline.outroCard.durationFrames)
      : 0;
  const totalFrames = Math.max(30, timeline.meta.durationInFrames + hookFrames + outroFrames);
  const totalSec = totalFrames / fps;
  const hookOffsetSec = hookFrames / fps;

  emit('Preparing Assets', 6, 'กำลังโหลดฟอนต์ ไฟล์วิดีโอ และเสียง SFX/BGM');
  if (document.fonts) {
    await document.fonts.ready;
  }

  if (timeline.meta.bgRemoval?.enabled) {
    emit('Loading AI Background Removal', 12, 'กำลังเตรียมโมเดล AI ตัดพื้นหลัง...');
    await ensureImageSegmenter();
  }

  // Preload unique video elements
  const videoPool = new Map<string, HTMLVideoElement>();
  const uniqueSrcs = new Set<string>();
  timeline.aRollClips.forEach((c) => uniqueSrcs.add(c.src));
  timeline.bRollOverlays.forEach((b) => uniqueSrcs.add(b.src));
  if (timeline.hookIntro?.sourceClipSrc) uniqueSrcs.add(timeline.hookIntro.sourceClipSrc);

  for (const src of uniqueSrcs) {
    const v = await loadVideoElement(src);
    videoPool.set(src, v);
  }

  const customBgImg = timeline.meta.bgRemoval?.customBgUrl
    ? await loadImageElement(timeline.meta.bgRemoval.customBgUrl)
    : null;
  const outroLogoImg = timeline.outroCard?.enabled
    ? await loadImageElement(timeline.outroCard.imageSrc || '/brand/camt-logo.png')
    : null;

  // Mix full multi-track audio offline first
  emit('Mixing Audio Tracks', 20, 'กำลังมิกซ์เสียงพูด + SFX + เพลง BGM Auto-Ducking');
  const mixedAudioBuffer = await renderMixedAudioBuffer(timeline, totalSec, hookOffsetSec);

  // Setup Canvas + MediaRecorder
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const canvasStream = canvas.captureStream(fps);

  // Pipe pre-rendered mixed AudioBuffer into MediaRecorder at exact start
  let playbackAudioCtx: AudioContext | null = null;
  let audioSourceNode: AudioBufferSourceNode | null = null;
  const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  if (mixedAudioBuffer) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    playbackAudioCtx = new AudioCtx();
    const dest = playbackAudioCtx.createMediaStreamDestination();
    audioSourceNode = playbackAudioCtx.createBufferSource();
    audioSourceNode.buffer = mixedAudioBuffer;
    audioSourceNode.connect(dest);
    combinedTracks.push(...dest.stream.getAudioTracks());
  }

  const combinedStream = new MediaStream(combinedTracks);

  // Prefer native MP4 if supported by Chrome/Safari/Edge, else clean VP9 WebM
  const candidateMimes = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const mimeType = candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
    audioBitsPerSecond: 192_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  emit('Rendering Video', 25, `กำลังเรนเดอร์ ${outW}×${outH} @ ${fps}fps (${totalSec.toFixed(1)}s)`);
  recorder.start(250);
  if (audioSourceNode && playbackAudioCtx) {
    await playbackAudioCtx.resume();
    audioSourceNode.start(0);
  }

  const renderStartWall = performance.now();
  const captionStyle = timeline.meta.captionStyle;
  const bodyFont = captionStyle?.fontFamily || 'LINE Seed Sans TH';
  const headFont = captionStyle?.headlineFontFamily || 'CMU';

  // Render every frame paced closely to real-time so audio & video stay in rock-solid sync
  for (let frame = 0; frame < totalFrames; frame++) {
    ctx.save();
    ctx.fillStyle = '#0A0A0C';
    ctx.fillRect(0, 0, outW, outH);

    const outroStart = timeline.meta.durationInFrames + hookFrames;

    if (timeline.outroCard?.enabled && frame >= outroStart) {
      // Official White CAMT Logo End-Card
      const localF = frame - outroStart;
      const fadeIn = Math.min(1, localF / 8);
      const scale = 0.88 + 0.12 * Math.min(1, localF / 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
      if (outroLogoImg) {
        const targetW = outW * 0.58 * scale;
        const aspect = outroLogoImg.naturalHeight / Math.max(1, outroLogoImg.naturalWidth);
        const targetH = Math.min(outH * 0.42 * scale, targetW * aspect);
        const drawW = targetH / Math.max(0.01, aspect);
        ctx.globalAlpha = fadeIn;
        ctx.drawImage(outroLogoImg, (outW - drawW) / 2, (outH - targetH) / 2, drawW, targetH);
      }
      ctx.restore();
    } else {
      // 1. A-Roll (or Hook Intro)
      const isHook = hookFrames > 0 && frame < hookFrames;
      const adjFrame = frame - hookFrames;
      const activeARoll = isHook
        ? null
        : timeline.aRollClips.find(
            (c) => adjFrame >= c.timelineStartFrame && adjFrame < c.timelineStartFrame + c.durationInFrames,
          ) ?? timeline.aRollClips[timeline.aRollClips.length - 1];

      const aSrc = isHook
        ? timeline.hookIntro?.sourceClipSrc || timeline.aRollClips[0]?.src
        : activeARoll?.src;
      const aVideo = aSrc ? videoPool.get(aSrc) : null;

      if (aVideo) {
        const localF = isHook ? frame : adjFrame - (activeARoll?.timelineStartFrame ?? 0);
        const srcTime = isHook
          ? (timeline.hookIntro?.sourceStartSec ?? 0) + localF / fps
          : (activeARoll?.sourceStartSec ?? 0) + localF / fps;
        await seekVideo(aVideo, srcTime);

        let zoom = 1;
        if (isHook) {
          zoom = 1.04 + 0.08 * Math.min(1, localF / Math.max(1, hookFrames));
        } else if (activeARoll?.zoomKeyframe) {
          const t = Math.min(1, localF / Math.min(activeARoll.durationInFrames, 24));
          zoom =
            activeARoll.zoomKeyframe.fromScale +
            (activeARoll.zoomKeyframe.toScale - activeARoll.zoomKeyframe.fromScale) * t;
        }

        // Apply A-Roll transition
        const tr = activeARoll?.transitionIn;
        let flashAlpha = 0;
        if (!isHook && tr && tr.type !== 'cut' && localF < tr.durationFrames) {
          const p = localF / Math.max(1, tr.durationFrames);
          if (tr.type === 'cross-dissolve') ctx.globalAlpha = p;
          else if (tr.type === 'whip-pan') ctx.translate((1 - p) * outW * 0.25, 0);
          else if (tr.type === 'slide-up') ctx.translate(0, (1 - p) * outH * 0.28);
          else if (tr.type === 'zoom-blur') zoom *= 1 + (1 - p) * 0.22;
          else if (tr.type === 'flash') flashAlpha = (1 - p) * 0.8;
          else if (tr.type === 'glitch') {
            ctx.translate(Math.sin(localF * 27) * (1 - p) * 14, 0);
          } else if (tr.type === 'wipe-left') {
            ctx.beginPath();
            ctx.rect(0, 0, outW * p, outH);
            ctx.clip();
          }
        }

        if (timeline.meta.bgRemoval?.enabled) {
          drawSegmentedVideoFrame({
            ctx,
            video: aVideo,
            width: outW,
            height: outH,
            config: timeline.meta.bgRemoval,
            customBgImg,
            centerXPercent: 50,
            zoomScale: zoom,
          });
        } else {
          drawCoverVideo(ctx, aVideo, 0, 0, outW, outH, zoom);
        }

        if (flashAlpha > 0.01) {
          ctx.fillStyle = `rgba(255, 228, 204, ${flashAlpha.toFixed(2)})`;
          ctx.fillRect(0, 0, outW, outH);
        }
      }
      ctx.restore();

      // 2. B-Roll Overlay
      if (!isHook) {
        const activeBRoll = timeline.bRollOverlays.find(
          (b) => adjFrame >= b.timelineStartFrame && adjFrame < b.timelineStartFrame + b.durationInFrames,
        );
        if (activeBRoll) {
          const bVideo = videoPool.get(activeBRoll.src);
          if (bVideo) {
            const localF = adjFrame - activeBRoll.timelineStartFrame;
            await seekVideo(bVideo, activeBRoll.sourceStartSec + localF / fps);
            const isSplit = activeBRoll.layout === 'split-top';
            const bh = isSplit ? Math.round(outH * 0.46) : outH;
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, outW, bh);
            ctx.clip();

            const tr = activeBRoll.transitionIn;
            if (tr && tr.type !== 'cut' && localF < tr.durationFrames) {
              const p = localF / Math.max(1, tr.durationFrames);
              if (tr.type === 'cross-dissolve') ctx.globalAlpha = p;
              else if (tr.type === 'whip-pan') ctx.translate((1 - p) * outW, 0);
              else if (tr.type === 'slide-up') ctx.translate(0, (1 - p) * bh);
              else if (tr.type === 'wipe-left') {
                ctx.beginPath();
                ctx.rect(0, 0, outW * p, bh);
                ctx.clip();
              }
            }

            drawCoverVideo(ctx, bVideo, 0, 0, outW, bh, 1 + (localF / Math.max(1, activeBRoll.durationInFrames)) * 0.05);
            ctx.restore();

            if (isSplit) {
              ctx.fillStyle = 'rgba(255,255,255,0.88)';
              ctx.fillRect(0, bh - 2, outW, 3);
            }
          }
        }
      }

      // 3. Hook Intro Banner (2-tier CMU title)
      if (isHook && timeline.hookIntro?.hookText) {
        ctx.save();
        const fontSize = Math.round(54 * scaleFactor);
        ctx.font = `900 ${fontSize}px "${headFont}", "LINE Seed Sans TH", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tx = outW / 2;
        const ty = outH * 0.34;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(8, Math.round(14 * scaleFactor));
        ctx.strokeStyle = captionStyle?.strokeColor || '#EA580C';
        ctx.strokeText(timeline.hookIntro.hookText, tx, ty, outW * 0.86);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(timeline.hookIntro.hookText, tx, ty, outW * 0.86);
        ctx.restore();
      }

      // 4. Chapter Pills / Pop-Texts
      if (!isHook) {
        for (const pt of timeline.popTexts) {
          if (adjFrame < pt.startFrame || adjFrame >= pt.endFrame) continue;
          ctx.save();
          const localF = adjFrame - pt.startFrame;
          const popScale = Math.min(1, 0.5 + (localF / 5) * 0.5);
          const cx = (pt.xPercent / 100) * outW;
          const cy = (pt.yPercent / 100) * outH;
          const fSize = Math.round(36 * scaleFactor);
          ctx.font = `800 ${fSize}px "${headFont}", "${bodyFont}", sans-serif`;
          const textW = ctx.measureText(pt.text).width;
          const padX = Math.round(28 * scaleFactor);
          const padY = Math.round(14 * scaleFactor);
          const bw = textW + padX * 2;
          const bh = fSize + padY * 2;

          ctx.translate(cx, cy);
          ctx.scale(popScale, popScale);
          drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
          ctx.fillStyle = pt.animation === 'camt-pill' ? '#EA580C' : 'rgba(13, 13, 15, 0.86)';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pt.text, 0, 2);
          ctx.restore();
        }
      }

      // 5. Animated Stickers & Emojis
      if (!isHook) {
        for (const st of timeline.stickers ?? []) {
          if (adjFrame < st.startFrame || adjFrame >= st.endFrame) continue;
          const localF = adjFrame - st.startFrame;
          const dur = Math.max(1, st.endFrame - st.startFrame);
          const entry = Math.min(1, localF / 6);
          const exit = Math.min(1, (dur - localF) / 6);
          const animScale = 0.35 + 0.65 * entry;
          const animRot =
            st.animation === 'wiggle' ? Math.sin((localF / fps) * Math.PI * 5.5) * 9 : 0;
          const animY =
            st.animation === 'float' ? Math.sin((localF / fps) * Math.PI * 2.5) * 10 : 0;

          ctx.save();
          ctx.globalAlpha = Math.min(1, entry * 2) * exit;
          ctx.translate((st.xPercent / 100) * outW, (st.yPercent / 100) * outH + animY);
          ctx.rotate(((st.rotation + animRot) * Math.PI) / 180);
          ctx.scale(st.scale * animScale, st.scale * animScale);

          if (st.kind === 'emoji') {
            ctx.font = `${Math.round(98 * scaleFactor)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 14;
            ctx.fillText(st.content, 0, 0);
          } else {
            const fSize = Math.round(34 * scaleFactor);
            ctx.font = `900 ${fSize}px "${headFont}", "${bodyFont}", sans-serif`;
            const tw = ctx.measureText(st.content).width;
            const bw = tw + Math.round(42 * scaleFactor);
            const bh = fSize + Math.round(24 * scaleFactor);
            drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 14);
            ctx.fillStyle = st.color || '#EA580C';
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(st.content, 0, 2);
          }
          ctx.restore();
        }
      }

      // 6. Thai Captions (CAMT Brand dual-stroke & all presets)
      if (!isHook) {
        const activeCap = timeline.captions.find(
          (c) => adjFrame >= c.startFrame && adjFrame < c.endFrame,
        );
        if (activeCap) {
          ctx.save();
          const fontSize = Math.round((captionStyle?.fontSize ?? 54) * scaleFactor);
          ctx.font = `800 ${fontSize}px "${bodyFont}", "IBM Plex Sans Thai", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const cx = outW / 2;
          const cy = ((captionStyle?.positionYPercent ?? 75) / 100) * outH;
          const isCamt = (captionStyle?.preset ?? 'camt-brand') === 'camt-brand';
          const activeWord = activeCap.words.find(
            (w) => adjFrame >= w.startFrame && adjFrame <= w.endFrame,
          );
          const strokeColor =
            isCamt && activeWord?.isHighlight
              ? captionStyle?.highlightColor || '#6D28D9'
              : captionStyle?.strokeColor || '#EA580C';

          if (captionStyle?.preset === 'minimal-box') {
            const tw = Math.min(outW * 0.86, ctx.measureText(activeCap.text).width);
            drawRoundedRect(ctx, cx - tw / 2 - 20, cy - fontSize * 0.72, tw + 40, fontSize * 1.44, 14);
            ctx.fillStyle = 'rgba(13, 13, 15, 0.82)';
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(activeCap.text, cx, cy, outW * 0.86);
          } else {
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(8, Math.round(13 * scaleFactor));
            ctx.strokeStyle = strokeColor;
            ctx.strokeText(activeCap.text, cx, cy, outW * 0.88);
            ctx.fillStyle = captionStyle?.primaryColor || '#FFFFFF';
            ctx.fillText(activeCap.text, cx, cy, outW * 0.88);
          }
          ctx.restore();
        }
      }
    }

    // Pace frames to real-time so recorded audio & video stay tightly aligned
    const targetWallMs = ((frame + 1) / fps) * 1000;
    const elapsedMs = performance.now() - renderStartWall;
    const waitMs = targetWallMs - elapsedMs;
    if (waitMs > 2) {
      await new Promise((r) => setTimeout(r, waitMs));
    } else if (frame % 4 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }

    if (frame % 10 === 0 || frame === totalFrames - 1) {
      const pct = Math.min(96, 25 + Math.round((frame / totalFrames) * 70));
      emit('Rendering Video', pct, `เฟรม ${frame + 1} / ${totalFrames}`);
    }
  }

  emit('Finalizing Video', 98, 'กำลังบันทึกไฟล์พร้อมส่ง + ซับไทย .srt');
  recorder.stop();
  const videoBlob = await stopPromise;
  if (playbackAudioCtx) {
    void playbackAudioCtx.close();
  }

  const safeName =
    projectName
      .replace(/[^a-zA-Z0-9ก-๙_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || '88CUT_Video';
  const dateStr = new Date().toISOString().slice(0, 10);
  const videoFileName = `88CUT_${safeName}_${dateStr}.${ext}`;
  const srtFileName = `88CUT_${safeName}_${dateStr}.srt`;

  const videoUrl = URL.createObjectURL(videoBlob);
  const srtBlob = new Blob([generateSrtString(timeline)], { type: 'text/plain;charset=utf-8' });
  const srtUrl = URL.createObjectURL(srtBlob);

  // Trigger automatic file download for convenience
  const dl = document.createElement('a');
  dl.href = videoUrl;
  dl.download = videoFileName;
  document.body.appendChild(dl);
  dl.click();
  dl.remove();

  emit('Export Complete', 100, `พร้อมส่งแล้ว: ${videoFileName}`);
  return {
    videoUrl,
    srtUrl,
    videoFileName,
    srtFileName,
    mimeType,
    videoBlob,
  };
}
