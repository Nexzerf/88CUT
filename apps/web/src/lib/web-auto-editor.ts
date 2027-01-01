'use client';

import type {
  ARollClip,
  AppSettings,
  BRollOverlay,
  BgmTrack,
  CaptionSegment,
  HookIntro,
  PopText,
  ProjectMediaItem,
  ProjectRecord,
  SfxEvent,
  StickerEvent,
  StyleBlueprint,
  TimelineJSON,
  TransitionType,
} from '@/types/timeline';
import { TimelineJSONSchema } from '@/types/timeline';
import {
  ALL_BUILTIN_ASSETS,
  BUILTIN_BGM_ASSETS,
  BUILTIN_SFX_ASSETS,
  pickBuiltinSfxByTag,
} from './builtin-assets';
import { matchStickerForText } from './stickers';
import { clientGenerateId, getMediaBlob, resolveClipUrl } from './web-storage';
import type { VaultAssetWithUrl } from '@/store/studio-store';

export interface WebAutoEditProgress {
  stage: string;
  progress: number;
  detail?: string;
}

interface SpeechWindow {
  startSec: number;
  endSec: number;
}

function dbToLinear(db: number): number {
  return Math.max(0.01, Math.min(1.5, Math.pow(10, db / 20)));
}

function segmentThaiWords(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const seg = new Intl.Segmenter('th', { granularity: 'word' });
      const tokens: string[] = [];
      for (const part of seg.segment(clean)) {
        const w = part.segment.trim();
        if (w) tokens.push(w);
      }
      if (tokens.length > 0) return tokens;
    } catch {
      // fallback
    }
  }
  return clean.split(/\s+/).filter(Boolean);
}

/**
 * Decodes real audio from a video Blob using Web Audio API and finds active speech intervals
 * by cutting out dead silence gaps exceeding `minSilenceSec` below `thresholdDb`.
 */
async function analyzeAudioSpeechWindows(
  clip: ProjectMediaItem,
  thresholdDb: number,
  minSilenceSec: number,
): Promise<{ windows: SpeechWindow[]; audioBuffer: AudioBuffer | null }> {
  const duration = Math.max(1, clip.durationSec || 6);
  try {
    const blob = await getMediaBlob(clip.id);
    if (!blob) {
      return { windows: [{ startSec: 0, endSec: duration }], audioBuffer: null };
    }
    // Skip decoding super massive files > 180MB to keep browser snappy
    if (blob.size > 180 * 1024 * 1024) {
      return { windows: [{ startSec: 0, endSec: duration }], audioBuffer: null };
    }

    const arrayBuf = await blob.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const sr = decoded.sampleRate;
      const ch0 = decoded.getChannelData(0);
      const stepSamples = Math.max(1, Math.floor(sr * 0.05)); // 50ms windows
      const totalSteps = Math.floor(ch0.length / stepSamples);
      const rmsDb: number[] = new Array(totalSteps);

      for (let i = 0; i < totalSteps; i++) {
        let sum = 0;
        const offset = i * stepSamples;
        for (let j = 0; j < stepSamples; j++) {
          const s = ch0[offset + j];
          sum += s * s;
        }
        const rms = Math.sqrt(sum / stepSamples);
        rmsDb[i] = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
      }

      // Compute adaptive threshold so quiet mics don't get wiped out
      const sortedDb = [...rmsDb].sort((a, b) => a - b);
      const p90 = sortedDb[Math.floor(sortedDb.length * 0.9)] ?? -16;
      const effectiveThresh = Math.min(thresholdDb, Math.max(-48, p90 - 20));
      const minSilenceSteps = Math.max(3, Math.round(minSilenceSec / 0.05));

      const windows: SpeechWindow[] = [];
      let inSpeech = false;
      let speechStart = 0;
      let silentRun = 0;

      for (let i = 0; i < totalSteps; i++) {
        const loud = rmsDb[i] > effectiveThresh;
        if (loud) {
          if (!inSpeech) {
            inSpeech = true;
            speechStart = Math.max(0, i * 0.05 - 0.08);
          }
          silentRun = 0;
        } else if (inSpeech) {
          silentRun++;
          if (silentRun >= minSilenceSteps) {
            const endSec = Math.min(duration, (i - silentRun + 2) * 0.05);
            if (endSec - speechStart >= 0.35) {
              windows.push({ startSec: speechStart, endSec });
            }
            inSpeech = false;
            silentRun = 0;
          }
        }
      }

      if (inSpeech) {
        const endSec = Math.min(duration, decoded.duration);
        if (endSec - speechStart >= 0.35) {
          windows.push({ startSec: speechStart, endSec });
        }
      }

      if (windows.length === 0) {
        return { windows: [{ startSec: 0, endSec: Math.min(duration, decoded.duration) }], audioBuffer: decoded };
      }

      // Split any very long continuous monologue chunk (> 5s) into punchy 3.5-4.5s jump-cut segments
      const chunked: SpeechWindow[] = [];
      for (const w of windows) {
        let cur = w.startSec;
        while (w.endSec - cur > 5.2) {
          const splitAt = Number((cur + 3.8).toFixed(2));
          chunked.push({ startSec: Number(cur.toFixed(2)), endSec: splitAt });
          cur = splitAt;
        }
        chunked.push({ startSec: Number(cur.toFixed(2)), endSec: Number(w.endSec.toFixed(2)) });
      }

      return { windows: chunked, audioBuffer: decoded };
    } finally {
      void ctx.close();
    }
  } catch {
    // Graceful fallback: slice clip into clean 3.8s segments for punchy cuts & transitions
    const fallback: SpeechWindow[] = [];
    let cur = 0;
    while (duration - cur > 4.8) {
      fallback.push({ startSec: Number(cur.toFixed(2)), endSec: Number((cur + 3.8).toFixed(2)) });
      cur += 3.8;
    }
    fallback.push({ startSec: Number(cur.toFixed(2)), endSec: Number(duration.toFixed(2)) });
    return { windows: fallback, audioBuffer: null };
  }
}

/**
 * Downsamples an AudioBuffer to compact 8kHz mono 16-bit WAV base64 (< 2.5MB) for optional Gemini Free Tier Thai ASR.
 */
function encodeCompactWavBase64(buffer: AudioBuffer, maxSec = 75): string | null {
  try {
    const targetSr = 8000;
    const dur = Math.min(buffer.duration, maxSec);
    const numSamples = Math.floor(dur * targetSr);
    const ratio = buffer.sampleRate / targetSr;
    const src = buffer.getChannelData(0);

    const wavBytes = 44 + numSamples * 2;
    if (wavBytes > 2.4 * 1024 * 1024) return null;

    const ab = new ArrayBuffer(wavBytes);
    const view = new DataView(ab);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, targetSr, true);
    view.setUint32(28, targetSr * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, src[Math.floor(i * ratio)] ?? 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    const bytes = new Uint8Array(ab);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  } catch {
    return null;
  }
}

function pickSfxForTransition(
  tr: TransitionType,
  sfxPool: VaultAssetWithUrl[],
): VaultAssetWithUrl {
  if (tr === 'flash') return sfxPool.find((s) => s.tags.includes('flash')) ?? pickBuiltinSfxByTag('flash');
  if (tr === 'zoom-blur' || tr === 'glitch') {
    return sfxPool.find((s) => s.tags.includes('impact')) ?? pickBuiltinSfxByTag('impact');
  }
  if (tr === 'slide-up' || tr === 'wipe-left') {
    return sfxPool.find((s) => s.tags.includes('swipe')) ?? pickBuiltinSfxByTag('swipe');
  }
  return sfxPool.find((s) => s.tags.includes('whoosh')) ?? pickBuiltinSfxByTag('whoosh');
}

export async function runWebAutoEditPipeline(params: {
  project: ProjectRecord;
  style: StyleBlueprint;
  assets: VaultAssetWithUrl[];
  settings: AppSettings;
  scriptText?: string;
  onProgress?: (p: WebAutoEditProgress) => void;
}): Promise<{ project: ProjectRecord; timeline: TimelineJSON; provider: string }> {
  const { project, style, assets, settings, scriptText, onProgress } = params;
  const emit = (stage: string, progress: number, detail?: string) =>
    onProgress?.({ stage, progress, detail });

  if (!project.media || project.media.length === 0) {
    throw new Error('กรุณาเพิ่มคลิปวิดีโออย่างน้อย 1 คลิปก่อนกด Auto-Edit');
  }

  const fps = 30;
  emit('Analyzing Clips', 12, `กำลังตรวจวิเคราะห์ ${project.media.length} คลิป (A-Roll + B-Roll)`);

  // Respect user's explicit A-Roll / B-Roll tags; guarantee at least 1 A-Roll
  const workingMedia = project.media.map((m, idx) => ({
    ...m,
    role:
      m.role !== 'unclassified'
        ? m.role
        : idx === 0
          ? ('a-roll' as const)
          : ('b-roll' as const),
  }));

  let aRollMedia = workingMedia.filter((m) => m.role === 'a-roll');
  let bRollMedia = workingMedia.filter((m) => m.role === 'b-roll');
  if (aRollMedia.length === 0) {
    aRollMedia = [workingMedia[0]];
    bRollMedia = workingMedia.slice(1);
    workingMedia[0] = { ...workingMedia[0], role: 'a-roll' };
  }

  // Stage 2: Real Web Audio Silence Detection on A-Roll clips
  emit('Detecting Speech & Cutting Silence', 30, 'ตัดช่วงเงียบและแบ่งจังหวะการตัดต่ออัตโนมัติ');
  const aRollClips: ARollClip[] = [];
  let firstAudioBuf: AudioBuffer | null = null;
  let timelineCursorFrame = 0;

  const preferredTransitions: TransitionType[] =
    style.transitionRules.preferredTypes.length > 0
      ? style.transitionRules.preferredTypes
      : ['whip-pan', 'flash', 'zoom-blur', 'slide-up', 'wipe-left', 'cross-dissolve'];

  for (let cIdx = 0; cIdx < aRollMedia.length; cIdx++) {
    const clip = aRollMedia[cIdx];
    const clipUrl = resolveClipUrl(clip);
    const { windows, audioBuffer } = await analyzeAudioSpeechWindows(
      clip,
      style.pacing.removeSilenceThresholdDb,
      style.pacing.minSilenceDurationSec,
    );
    if (!firstAudioBuf && audioBuffer) firstAudioBuf = audioBuffer;

    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const w = windows[wIdx];
      const durFrames = Math.max(12, Math.round((w.endSec - w.startSec) * fps));
      const segGlobalIdx = aRollClips.length;

      // Alternate punch-in zoom for energetic TikTok/Reels feel
      const shouldZoom =
        style.cameraMotion.punchInFrequency === 'high'
          ? segGlobalIdx % 2 === 1
          : segGlobalIdx % 3 === 1;

      // Rotate smooth pro transitions on clip joins and every 2nd segment
      const trType: TransitionType =
        segGlobalIdx === 0
          ? 'zoom-blur'
          : wIdx === 0 || segGlobalIdx % 2 === 0
            ? preferredTransitions[segGlobalIdx % preferredTransitions.length]
            : 'cut';

      aRollClips.push({
        id: clientGenerateId('aroll'),
        src: clipUrl,
        sourceStartSec: w.startSec,
        sourceEndSec: w.endSec,
        timelineStartFrame: timelineCursorFrame,
        durationInFrames: durFrames,
        zoomKeyframe: shouldZoom
          ? { fromScale: 1.0, toScale: style.cameraMotion.punchInZoomScale }
          : { fromScale: 1.0, toScale: 1.02 },
        transitionIn:
          trType === 'cut'
            ? { type: 'cut', durationFrames: 0 }
            : { type: trType, durationFrames: trType === 'flash' ? 7 : 9 },
      });

      timelineCursorFrame += durFrames;
    }
  }

  const totalFrames = Math.max(30, timelineCursorFrame);
  const totalSec = totalFrames / fps;

  // Stage 3: Distribute B-Roll overlays across timeline
  emit('Matching B-Roll & Transitions', 50, `จัดวาง B-Roll (${bRollMedia.length} คลิป) + Transitions`);
  const bRollOverlays: BRollOverlay[] = [];
  const isCamtStyle = style.captionStyle.preset === 'camt-brand';

  if (style.brollRules.enabled && bRollMedia.length > 0 && totalFrames >= fps * 3) {
    const [minDur, maxDur] = style.brollRules.overlayDurationSec;
    const slotCount = Math.min(
      Math.max(bRollMedia.length, Math.floor(totalSec / 5)),
      Math.max(1, Math.floor(totalSec / 3.2)),
    );
    const spacing = Math.floor((totalFrames - fps * 1.2) / Math.max(1, slotCount));

    for (let i = 0; i < slotCount; i++) {
      const bm = bRollMedia[i % bRollMedia.length];
      const bmUrl = resolveClipUrl(bm);
      const startFrame = Math.min(
        totalFrames - 30,
        Math.max(24, Math.round(fps * 1.5 + i * spacing)),
      );
      const desiredSec = Math.min(maxDur, Math.max(minDur, Math.min(2.6, bm.durationSec || 2.4)));
      const durFrames = Math.min(totalFrames - startFrame, Math.max(24, Math.round(desiredSec * fps)));
      if (durFrames < 18) continue;

      const sourceStart =
        bm.durationSec > desiredSec + 0.6
          ? Number((((i * 1.7) % Math.max(0.5, bm.durationSec - desiredSec))).toFixed(2))
          : 0;
      const sourceEnd = Number(Math.min(bm.durationSec || desiredSec, sourceStart + desiredSec).toFixed(2));

      const brollTr: TransitionType =
        preferredTransitions[(i + 1) % preferredTransitions.length] || style.brollRules.brollTransition;

      const layout =
        style.brollRules.brollLayout === 'mixed'
          ? i % 2 === 0
            ? 'split-top'
            : 'fullscreen'
          : style.brollRules.brollLayout;

      bRollOverlays.push({
        id: clientGenerateId('broll'),
        src: bmUrl,
        sourceStartSec: sourceStart,
        sourceEndSec: Math.max(sourceStart + 0.5, sourceEnd),
        timelineStartFrame: startFrame,
        durationInFrames: durFrames,
        matchReason: `Auto-placed B-Roll: ${bm.name}`,
        matchScore: 0.86,
        layout,
        transitionIn: {
          type: brollTr === 'cut' ? 'whip-pan' : brollTr,
          durationFrames: 9,
        },
      });
    }
  }

  // Stage 4: AI Director (Gemini Free Tier when available, or instant Smart Thai Director)
  emit('AI Directing Captions, Stickers & Hooks', 68, 'สร้างซับไตเติลไทย ป้ายหัวข้อ และสติ๊กเกอร์อัตโนมัติ');

  interface WebAiPlan {
    hookText?: string;
    captions?: Array<{ startSec: number; endSec: number; text: string; highlightWords?: string[] }>;
    chapterPills?: Array<{ atSec: number; text: string }>;
    stickers?: Array<{ atSec: number; emoji: string; reason?: string }>;
  }

  let aiProvider = 'local-smart';
  let aiPlan: WebAiPlan | null = null;

  if (settings.aiProviderMode !== 'offline') {
    try {
      const audioBase64 =
        !scriptText?.trim() && firstAudioBuf ? encodeCompactWavBase64(firstAudioBuf) : undefined;
      const res = await fetch('/api/ai/director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geminiApiKey: settings.geminiApiKey || undefined,
          model: settings.geminiModel || 'gemini-2.5-flash',
          projectName: project.name,
          styleName: style.name,
          scriptText: scriptText?.trim() || undefined,
          audioBase64: audioBase64 || undefined,
          audioMimeType: audioBase64 ? 'audio/wav' : undefined,
          segmentCount: aRollClips.length,
          durationSec: totalSec,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { provider?: string; plan?: WebAiPlan | null };
        if (data.plan) {
          aiPlan = data.plan;
          aiProvider = data.provider || 'gemini-free';
        }
      }
    } catch {
      // Fallback cleanly to instant local smart director
    }
  }

  // Build Captions
  const captions: CaptionSegment[] = [];
  const fillerSet = new Set(settings.thaiFillers.map((f) => f.trim().toLowerCase()));

  if (aiPlan?.captions && aiPlan.captions.length > 0) {
    for (const c of aiPlan.captions) {
      const startFrame = Math.max(0, Math.min(totalFrames - 6, Math.round(c.startSec * fps)));
      const endFrame = Math.max(startFrame + 6, Math.min(totalFrames, Math.round(c.endSec * fps)));
      const wordsArr = segmentThaiWords(c.text);
      const hiSet = new Set((c.highlightWords ?? []).map((w) => w.trim().toLowerCase()));
      const span = Math.max(1, endFrame - startFrame);
      const perWord = span / Math.max(1, wordsArr.length);
      captions.push({
        id: clientGenerateId('cap'),
        startFrame,
        endFrame,
        text: c.text,
        words: wordsArr.map((w, idx) => ({
          word: w,
          startFrame: Math.min(endFrame - 1, startFrame + Math.floor(idx * perWord)),
          endFrame: Math.min(endFrame, Math.max(startFrame + 1, startFrame + Math.ceil((idx + 1) * perWord))),
          isHighlight: hiSet.has(w.toLowerCase()) || (hiSet.size === 0 && idx === 0 && w.length >= 3),
          isFiller: fillerSet.has(w.toLowerCase()),
        })),
      });
    }
  } else if (scriptText?.trim()) {
    const lines = scriptText
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const step = totalFrames / Math.max(1, lines.length);
    lines.forEach((line, i) => {
      const startFrame = Math.floor(i * step);
      const endFrame = Math.max(startFrame + 12, Math.floor((i + 1) * step));
      const wordsArr = segmentThaiWords(line);
      const perWord = (endFrame - startFrame) / Math.max(1, wordsArr.length);
      captions.push({
        id: clientGenerateId('cap'),
        startFrame,
        endFrame,
        text: line,
        words: wordsArr.map((w, idx) => ({
          word: w,
          startFrame: Math.min(endFrame - 1, startFrame + Math.floor(idx * perWord)),
          endFrame: Math.min(endFrame, Math.max(startFrame + 1, startFrame + Math.ceil((idx + 1) * perWord))),
          isHighlight: idx === 0 || idx === wordsArr.length - 1,
          isFiller: fillerSet.has(w.toLowerCase()),
        })),
      });
    });
  } else {
    // Clean editable caption slots synced to every speech cut so users can immediately tweak text
    aRollClips.forEach((clip, idx) => {
      const sampleText =
        idx === 0
          ? `${project.name} · กดแก้ซับไทยได้เลย`
          : `ช่วงที่ ${idx + 1} · คลิกแท็บ Captions เพื่อพิมพ์ซับ`;
      const wordsArr = segmentThaiWords(sampleText);
      const startFrame = clip.timelineStartFrame;
      const endFrame = clip.timelineStartFrame + clip.durationInFrames;
      const perWord = (endFrame - startFrame) / Math.max(1, wordsArr.length);
      captions.push({
        id: clientGenerateId('cap'),
        startFrame,
        endFrame,
        text: sampleText,
        words: wordsArr.map((w, wIdx) => ({
          word: w,
          startFrame: Math.min(endFrame - 1, startFrame + Math.floor(wIdx * perWord)),
          endFrame: Math.min(endFrame, Math.max(startFrame + 1, startFrame + Math.ceil((wIdx + 1) * perWord))),
          isHighlight: wIdx === 0,
          isFiller: false,
        })),
      });
    });
  }

  // Stage 5: Pop-Texts / CAMT Orange Chapter Pills
  const popTexts: PopText[] = [];
  if (aiPlan?.chapterPills && aiPlan.chapterPills.length > 0) {
    for (const pill of aiPlan.chapterPills.slice(0, 5)) {
      const sf = Math.max(8, Math.min(totalFrames - 30, Math.round(pill.atSec * fps)));
      popTexts.push({
        id: clientGenerateId('pop'),
        startFrame: sf,
        endFrame: Math.min(totalFrames, sf + 66),
        text: pill.text.slice(0, 34),
        animation: isCamtStyle ? 'camt-pill' : 'spring-pop',
        xPercent: 50,
        yPercent: isCamtStyle ? 17 : 24,
      });
    }
  } else if (aRollClips.length > 0) {
    const pillCount = Math.min(3, Math.max(1, Math.floor(aRollClips.length / 2)));
    for (let i = 0; i < pillCount; i++) {
      const targetClip = aRollClips[Math.min(aRollClips.length - 1, i * 2)];
      const sf = targetClip.timelineStartFrame + 4;
      const ef = Math.min(totalFrames, sf + Math.min(60, targetClip.durationInFrames));
      if (ef - sf >= 15) {
        popTexts.push({
          id: clientGenerateId('pop'),
          startFrame: sf,
          endFrame: ef,
          text: i === 0 ? `#1 ${project.name.slice(0, 22)}` : `#${i + 1} ไฮไลต์สำคัญ`,
          animation: isCamtStyle ? 'camt-pill' : 'spring-pop',
          xPercent: 50,
          yPercent: isCamtStyle ? 17 : 24,
        });
      }
    }
  }

  // Stage 6: Animated Stickers & Emojis (AI context matched!)
  const stickers: StickerEvent[] = [];
  const cornerSlots: Array<{ x: number; y: number; rot: number }> = [
    { x: 82, y: 24, rot: 10 },
    { x: 18, y: 28, rot: -10 },
    { x: 80, y: 58, rot: 8 },
    { x: 20, y: 56, rot: -8 },
  ];

  if (aiPlan?.stickers && aiPlan.stickers.length > 0) {
    aiPlan.stickers.slice(0, 6).forEach((st, idx) => {
      const sf = Math.max(6, Math.min(totalFrames - 28, Math.round(st.atSec * fps)));
      const slot = cornerSlots[idx % cornerSlots.length];
      stickers.push({
        id: clientGenerateId('stk'),
        kind: 'emoji',
        content: st.emoji,
        startFrame: sf,
        endFrame: Math.min(totalFrames, sf + 54),
        xPercent: slot.x,
        yPercent: slot.y,
        scale: 1.0,
        rotation: slot.rot,
        animation: idx % 2 === 0 ? 'pop-bounce' : 'wiggle',
      });
    });
  } else {
    const stickerSlots = Math.min(5, Math.max(2, Math.floor(totalSec / 3.5)));
    for (let i = 0; i < stickerSlots; i++) {
      const sf = Math.min(
        totalFrames - 30,
        Math.max(12, Math.round(((i + 0.4) / stickerSlots) * totalFrames)),
      );
      const matchingCap =
        captions.find((c) => c.startFrame <= sf && c.endFrame >= sf) ?? captions[i % Math.max(1, captions.length)];
      const preset = matchStickerForText(matchingCap?.text ?? project.name, i);
      const slot = cornerSlots[i % cornerSlots.length];
      stickers.push({
        id: clientGenerateId('stk'),
        kind: preset.kind,
        content: preset.content,
        startFrame: sf,
        endFrame: Math.min(totalFrames, sf + 54),
        xPercent: slot.x,
        yPercent: slot.y,
        scale: preset.kind === 'badge' ? 0.9 : 1.0,
        rotation: slot.rot,
        animation: preset.defaultAnimation,
        color: preset.color,
      });
    }
  }

  // Stage 7: Auto-place Built-in Broadcast SFX + Auto-Ducked BGM (READY TO EXPORT!)
  emit('Mixing Sound Effects & BGM', 86, 'ใส่ SFX ทุกจุดตัด/สติ๊กเกอร์ + เพลง BGM Auto-Ducking');
  const vaultAssets = assets.length > 0 ? assets : ALL_BUILTIN_ASSETS;
  const sfxPool = [
    ...vaultAssets.filter((a) => a.type === 'sfx'),
    ...BUILTIN_SFX_ASSETS,
  ];
  const bgmPool = [
    ...vaultAssets.filter((a) => a.type === 'bgm'),
    ...BUILTIN_BGM_ASSETS,
  ];

  const sfxVol = dbToLinear(style.audioRules.sfxVolumeDb);
  const sfxEvents: SfxEvent[] = [];

  // Cold-Open Hook auto-enabled for clips >= 6s (deliverable out of the box!)
  const hookClip = aRollClips[0];
  const hookDurSec = Math.min(2.2, Math.max(1.2, (hookClip.sourceEndSec - hookClip.sourceStartSec) * 0.7));
  const enableHook = totalFrames >= fps * 6;
  const riserSfx = pickBuiltinSfxByTag('hook');

  const hookIntro: HookIntro | null = hookClip
    ? {
        enabled: enableHook,
        sourceClipId: hookClip.id,
        sourceClipSrc: hookClip.src,
        sourceStartSec: hookClip.sourceStartSec,
        sourceEndSec: Number((hookClip.sourceStartSec + hookDurSec).toFixed(2)),
        hookText: (aiPlan?.hookText || project.name).slice(0, 34),
        sfxAssetId: riserSfx.id,
      }
    : null;

  if (enableHook) {
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: riserSfx.id,
      src: riserSfx.url,
      startFrame: 0,
      volume: Number(Math.min(1, sfxVol * 0.95).toFixed(3)),
    });
  }

  // Transition SFX on A-Roll scene transitions
  for (let i = 1; i < aRollClips.length; i++) {
    const clip = aRollClips[i];
    if (clip.transitionIn && clip.transitionIn.type !== 'cut') {
      const sfx = pickSfxForTransition(clip.transitionIn.type, sfxPool);
      sfxEvents.push({
        id: clientGenerateId('sfx'),
        assetId: sfx.id,
        src: sfx.url,
        startFrame: Math.max(0, clip.timelineStartFrame - 2),
        volume: Number((sfxVol * 0.85).toFixed(3)),
      });
    }
  }

  // Transition SFX on B-Roll overlays
  for (const br of bRollOverlays) {
    const tr = br.transitionIn?.type ?? 'whip-pan';
    const sfx = pickSfxForTransition(tr, sfxPool);
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: sfx.id,
      src: sfx.url,
      startFrame: Math.max(0, br.timelineStartFrame - 2),
      volume: Number((sfxVol * 0.8).toFixed(3)),
    });
  }

  // Ding SFX on chapter pills
  const dingSfx = sfxPool.find((s) => s.tags.includes('pill')) ?? pickBuiltinSfxByTag('pill');
  for (const pt of popTexts) {
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: dingSfx.id,
      src: dingSfx.url,
      startFrame: pt.startFrame,
      volume: Number((sfxVol * 0.72).toFixed(3)),
    });
  }

  // Pop SFX on stickers/emojis
  const popSfx = sfxPool.find((s) => s.tags.includes('sticker')) ?? pickBuiltinSfxByTag('sticker');
  for (const st of stickers) {
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: popSfx.id,
      src: popSfx.url,
      startFrame: st.startFrame,
      volume: Number((sfxVol * 0.65).toFixed(3)),
    });
  }

  // Outro sparkle SFX on CAMT End-Card
  const outroEnabled = Boolean(style.outroEnabled);
  if (outroEnabled) {
    const outroSfx = pickBuiltinSfxByTag('outro');
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: outroSfx.id,
      src: outroSfx.url,
      startFrame: Math.max(0, totalFrames - 2),
      volume: Number((sfxVol * 0.88).toFixed(3)),
    });
  }

  // Attach Built-in BGM with Speech Auto-Ducking
  const chosenBgm =
    (isCamtStyle ? bgmPool.find((b) => b.id === 'builtin-bgm-campus') : bgmPool[0]) ?? bgmPool[0];
  const bgmTrack: BgmTrack | null = chosenBgm
    ? {
        assetId: chosenBgm.id,
        src: chosenBgm.url,
        volume: Number(dbToLinear(style.audioRules.bgmVolumeDb).toFixed(3)),
        duckedVolume: Number(dbToLinear(style.audioRules.duckedBgmVolumeDb).toFixed(3)),
        bpm: chosenBgm.bpm ?? 118,
        beatFrames: (chosenBgm.beatTimesSec ?? []).map((t) => Math.round(t * fps)),
        duckingWindows: aRollClips.map((c) => ({
          startFrame: c.timelineStartFrame,
          endFrame: c.timelineStartFrame + c.durationInFrames,
        })),
      }
    : null;

  const isVertical = project.aspectRatio === '9:16';
  const prevBgRemoval = project.timeline?.meta.bgRemoval;

  const timeline: TimelineJSON = TimelineJSONSchema.parse({
    meta: {
      fps,
      width: isVertical ? 1080 : 1920,
      height: isVertical ? 1920 : 1080,
      durationInFrames: totalFrames,
      styleId: style.id,
      lutPath: project.timeline?.meta.lutPath ?? null,
      lutIntensity: style.colorStyle.lutIntensity,
      vocalPolish: style.audioRules.vocalPolishEnabled,
      captionStyle: style.captionStyle,
      bgRemoval: prevBgRemoval ?? {
        enabled: false,
        mode: 'gradient-camt',
        blurAmount: 14,
        solidColor: '#141418',
        customBgUrl: null,
        edgeSoftness: 2,
      },
    },
    hookIntro,
    outroCard: {
      enabled: outroEnabled,
      durationFrames: 45,
      imageSrc: '/brand/camt-logo.png',
    },
    aRollClips,
    bRollOverlays,
    captions,
    popTexts,
    stickers,
    sfxEvents,
    bgmTrack,
  });

  const updatedProject: ProjectRecord = {
    ...project,
    media: workingMedia,
    timeline,
    status: 'ready',
    updatedAt: new Date().toISOString(),
  };

  emit('Ready', 100, `ตัดต่อเสร็จพร้อมส่ง (${sfxEvents.length} SFX · ${stickers.length} Stickers · BGM)`);
  return { project: updatedProject, timeline, provider: aiProvider };
}
