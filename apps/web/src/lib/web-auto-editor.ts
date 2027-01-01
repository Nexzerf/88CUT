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
import {
  transcribeAudioWithOpenSourceThaiAsr,
  type OpenSourceThaiAsrModelId,
  type TranscribedThaiChunk,
} from './thai-asr-browser';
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
 * Decodes real audio from a video Blob using Web Audio API and detects active speech windows
 * by trimming silence gaps below `thresholdDb` lasting longer than `minSilenceSec`.
 */
async function analyzeAudioSpeechWindows(
  clip: ProjectMediaItem,
  thresholdDb: number,
  minSilenceSec: number,
): Promise<{ windows: SpeechWindow[]; audioBuffer: AudioBuffer | null }> {
  const duration = Math.max(1, clip.durationSec || 6);
  try {
    const blob = await getMediaBlob(clip.id);
    if (!blob || blob.size > 220 * 1024 * 1024) {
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
      const stepSamples = Math.max(1, Math.floor(sr * 0.05));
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
        return {
          windows: [{ startSec: 0, endSec: Math.min(duration, decoded.duration) }],
          audioBuffer: decoded,
        };
      }

      // Split long continuous monologue (> 5.2s) into crisp 3.8s rhythm segments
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

function pickSfxForTransition(
  tr: TransitionType,
  sfxPool: VaultAssetWithUrl[],
): VaultAssetWithUrl {
  if (tr === 'flash') {
    return sfxPool.find((s) => s.tags.includes('flash')) ?? pickBuiltinSfxByTag('flash');
  }
  if (tr === 'zoom-blur' || tr === 'glitch') {
    return sfxPool.find((s) => s.tags.includes('impact')) ?? pickBuiltinSfxByTag('impact');
  }
  if (tr === 'slide-up' || tr === 'wipe-left') {
    return sfxPool.find((s) => s.tags.includes('swipe')) ?? pickBuiltinSfxByTag('swipe');
  }
  return sfxPool.find((s) => s.tags.includes('whoosh')) ?? pickBuiltinSfxByTag('whoosh');
}

function resolveBrowserAsrModelId(engine: AppSettings['asrEngine']): OpenSourceThaiAsrModelId {
  return engine === 'whisper-th-fast' ? 'whisper-th-fast' : 'openthaigpt-2.1';
}

/**
 * Maps a source timestamp (seconds in original A-Roll clip) to timeline frames after silence cuts.
 */
function mapSourceSecToTimelineFrame(
  sourceSec: number,
  clipSegments: ARollClip[],
  fps: number,
): number | null {
  for (const seg of clipSegments) {
    if (sourceSec >= seg.sourceStartSec - 0.15 && sourceSec <= seg.sourceEndSec + 0.15) {
      const rel = Math.max(0, Math.min(seg.sourceEndSec - seg.sourceStartSec, sourceSec - seg.sourceStartSec));
      return seg.timelineStartFrame + Math.round(rel * fps);
    }
  }
  // Find nearest segment if chunk landed slightly on a trimmed boundary
  let nearest: ARollClip | null = null;
  let bestDist = Infinity;
  for (const seg of clipSegments) {
    const dist = Math.min(
      Math.abs(sourceSec - seg.sourceStartSec),
      Math.abs(sourceSec - seg.sourceEndSec),
    );
    if (dist < bestDist) {
      bestDist = dist;
      nearest = seg;
    }
  }
  if (!nearest || bestDist > 2.5) return null;
  return sourceSec < nearest.sourceStartSec
    ? nearest.timelineStartFrame
    : nearest.timelineStartFrame + nearest.durationInFrames - 1;
}

export async function runWebAutoEditPipeline(params: {
  project: ProjectRecord;
  style: StyleBlueprint;
  assets: VaultAssetWithUrl[];
  settings: AppSettings;
  scriptText?: string;
  enableOpenSourceAsr?: boolean;
  onProgress?: (p: WebAutoEditProgress) => void;
}): Promise<{ project: ProjectRecord; timeline: TimelineJSON; provider: string }> {
  const {
    project,
    style,
    assets,
    settings,
    scriptText,
    enableOpenSourceAsr = true,
    onProgress,
  } = params;
  const emit = (stage: string, progress: number, detail?: string) =>
    onProgress?.({ stage, progress, detail });

  if (!project.media || project.media.length === 0) {
    throw new Error('กรุณาเพิ่มคลิปวิดีโออย่างน้อย 1 คลิปก่อนกด Auto-Edit');
  }

  const fps = 30;
  emit('Analyzing Footage', 6, `ตรวจสอบ ${project.media.length} คลิป (A-Roll + B-Roll)`);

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
  emit('Cutting Dead Silence', 16, 'วิเคราะห์คลื่นเสียงและตัดช่วงเงียบอัตโนมัติ');
  const aRollClips: ARollClip[] = [];
  const segmentsByMediaId = new Map<string, ARollClip[]>();
  const audioBufferByMediaId = new Map<string, AudioBuffer>();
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
    if (audioBuffer) {
      audioBufferByMediaId.set(clip.id, audioBuffer);
    }

    const mediaSegs: ARollClip[] = [];
    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const w = windows[wIdx];
      const durFrames = Math.max(12, Math.round((w.endSec - w.startSec) * fps));
      const segGlobalIdx = aRollClips.length;

      const shouldZoom =
        style.cameraMotion.punchInFrequency === 'high'
          ? segGlobalIdx % 2 === 1
          : segGlobalIdx % 3 === 1;

      const trType: TransitionType =
        segGlobalIdx === 0
          ? 'zoom-blur'
          : wIdx === 0 || segGlobalIdx % 2 === 0
            ? preferredTransitions[segGlobalIdx % preferredTransitions.length]
            : 'cut';

      const built: ARollClip = {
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
      };
      aRollClips.push(built);
      mediaSegs.push(built);
      timelineCursorFrame += durFrames;
    }
    segmentsByMediaId.set(clip.id, mediaSegs);
  }

  const totalFrames = Math.max(30, timelineCursorFrame);
  const totalSec = totalFrames / fps;

  // Stage 3: Open-Source VISAI #1 Thai ASR (OpenThai2.1 ASR Offline — 100% Free, Zero Gemini!)
  const captions: CaptionSegment[] = [];
  const fillerSet = new Set(settings.thaiFillers.map((f) => f.trim().toLowerCase()));
  let asrProviderLabel = 'Manual Script';

  if (scriptText?.trim()) {
    emit('Syncing Thai Script', 55, 'จัดแบ่งคำภาษาไทยด้วย Intl.Segmenter');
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
          endFrame: Math.min(
            endFrame,
            Math.max(startFrame + 1, startFrame + Math.ceil((idx + 1) * perWord)),
          ),
          isHighlight: idx === 0 || (w.length >= 4 && idx === Math.floor(wordsArr.length / 2)),
          isFiller: fillerSet.has(w.toLowerCase()),
        })),
      });
    });
  } else if (enableOpenSourceAsr && audioBufferByMediaId.size > 0) {
    const modelId = resolveBrowserAsrModelId(settings.asrEngine);
    asrProviderLabel = modelId === 'openthaigpt-2.1' ? 'OpenThai2.1 ASR (#1 VISAI)' : 'Whisper Small ONNX';

    try {
      const mediaIds = Array.from(audioBufferByMediaId.keys());
      for (let mIdx = 0; mIdx < mediaIds.length; mIdx++) {
        const mediaId = mediaIds[mIdx];
        const buf = audioBufferByMediaId.get(mediaId)!;
        const clipSegs = segmentsByMediaId.get(mediaId) ?? [];

        const asrOut = await transcribeAudioWithOpenSourceThaiAsr({
          audioBuffer: buf,
          modelId,
          detectRetakes: style.pacing.autoDropRetakes,
          onProgress: (evt) => {
            const basePct = 22 + Math.round((mIdx / mediaIds.length) * 48);
            const scaled = Math.min(72, basePct + Math.round((evt.progress / 100) * (48 / mediaIds.length)));
            emit(evt.stage, scaled, evt.detail);
          },
        });

        asrProviderLabel = `${asrOut.modelLabel} (${asrOut.device.toUpperCase()})`;

        for (const chunk of asrOut.chunks) {
          const sf = mapSourceSecToTimelineFrame(chunk.startSec, clipSegs, fps);
          const efRaw = mapSourceSecToTimelineFrame(chunk.endSec, clipSegs, fps);
          if (sf === null) continue;
          const ef = Math.max(sf + 10, Math.min(totalFrames, efRaw ?? sf + 45));
          const wordsArr = segmentThaiWords(chunk.text);
          if (wordsArr.length === 0) continue;

          // Split overly long caption chunks (> 8 Thai words) into crisp 2-part subtitles
          const maxWords = Math.max(4, style.captionStyle.maxWordsPerLine + 2);
          for (let offset = 0; offset < wordsArr.length; offset += maxWords) {
            const slice = wordsArr.slice(offset, offset + maxWords);
            const fracStart = offset / wordsArr.length;
            const fracEnd = Math.min(1, (offset + slice.length) / wordsArr.length);
            const subStart = Math.min(totalFrames - 6, sf + Math.floor((ef - sf) * fracStart));
            const subEnd = Math.max(subStart + 8, Math.min(totalFrames, sf + Math.ceil((ef - sf) * fracEnd)));
            const perW = (subEnd - subStart) / Math.max(1, slice.length);

            captions.push({
              id: clientGenerateId('cap'),
              startFrame: subStart,
              endFrame: subEnd,
              text: slice.join(' '),
              isRetake: chunk.isRetake,
              words: slice.map((w, wIdx) => ({
                word: w,
                startFrame: Math.min(subEnd - 1, subStart + Math.floor(wIdx * perW)),
                endFrame: Math.min(
                  subEnd,
                  Math.max(subStart + 1, subStart + Math.ceil((wIdx + 1) * perW)),
                ),
                isHighlight:
                  w.length >= 4 &&
                  (wIdx === 0 || wIdx === Math.floor(slice.length / 2)) &&
                  !fillerSet.has(w.toLowerCase()),
                isFiller: fillerSet.has(w.toLowerCase()),
              })),
            });
          }
        }
      }
    } catch (err) {
      console.warn('[88CUT] Open-source ASR fallback to editable caption slots:', err);
      asrProviderLabel = 'Editable Slots (ASR Fallback)';
    }
  }

  // Fallback editable caption slots if clip had no speech audio or ASR couldn't decode
  if (captions.length === 0) {
    aRollClips.forEach((clip, idx) => {
      const sampleText =
        idx === 0
          ? `${project.name}`
          : `ช่วงที่ ${idx + 1} · คลิกแท็บ Captions เพื่อแก้ไข`;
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
          endFrame: Math.min(
            endFrame,
            Math.max(startFrame + 1, startFrame + Math.ceil((wIdx + 1) * perWord)),
          ),
          isHighlight: wIdx === 0,
          isFiller: false,
        })),
      });
    });
  }

  // Stage 4: Distribute B-Roll overlays across timeline
  emit('Placing B-Roll & Transitions', 78, `จัดวาง B-Roll (${bRollMedia.length} คลิป) + Transitions`);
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
          ? Number(((i * 1.7) % Math.max(0.5, bm.durationSec - desiredSec)).toFixed(2))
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
        matchReason: `B-Roll: ${bm.name}`,
        matchScore: 0.88,
        layout,
        transitionIn: {
          type: brollTr === 'cut' ? 'whip-pan' : brollTr,
          durationFrames: 9,
        },
      });
    }
  }

  // Stage 5: Smart Chapter Pills & Context-Matched Stickers from Real Thai Transcript
  emit('Directing Stickers, Pills & SFX', 88, 'วางสติ๊กเกอร์ตามคำพูดไทย + SFX + เพลง BGM Auto-Ducking');

  const popTexts: PopText[] = [];
  const cleanCaps = captions.filter((c) => !c.isRetake);
  const pillCount = Math.min(3, Math.max(1, Math.floor(Math.max(cleanCaps.length, aRollClips.length) / 2)));
  for (let i = 0; i < pillCount; i++) {
    const cap = cleanCaps[Math.min(cleanCaps.length - 1, Math.floor((i * cleanCaps.length) / pillCount))];
    const sf = cap ? cap.startFrame + 3 : (aRollClips[i]?.timelineStartFrame ?? 6);
    const ef = Math.min(totalFrames, sf + 60);
    if (ef - sf < 15) continue;
    const shortTopic = (cap?.text ?? project.name).replace(/\s+/g, ' ').trim().slice(0, 22);
    popTexts.push({
      id: clientGenerateId('pop'),
      startFrame: sf,
      endFrame: ef,
      text: `#${i + 1} ${shortTopic}`,
      animation: isCamtStyle ? 'camt-pill' : 'spring-pop',
      xPercent: 50,
      yPercent: isCamtStyle ? 17 : 24,
    });
  }

  const stickers: StickerEvent[] = [];
  const cornerSlots: Array<{ x: number; y: number; rot: number }> = [
    { x: 82, y: 24, rot: 10 },
    { x: 18, y: 28, rot: -10 },
    { x: 80, y: 58, rot: 8 },
    { x: 20, y: 56, rot: -8 },
  ];
  const stickerSlots = Math.min(5, Math.max(2, Math.floor(totalSec / 3.5)));
  for (let i = 0; i < stickerSlots; i++) {
    const sf = Math.min(
      totalFrames - 30,
      Math.max(12, Math.round(((i + 0.35) / stickerSlots) * totalFrames)),
    );
    const matchingCap =
      cleanCaps.find((c) => c.startFrame <= sf && c.endFrame >= sf) ??
      cleanCaps[i % Math.max(1, cleanCaps.length)];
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

  // Stage 6: Built-in Broadcast SFX + Auto-Ducked BGM
  const vaultAssets = assets.length > 0 ? assets : ALL_BUILTIN_ASSETS;
  const sfxPool = [...vaultAssets.filter((a) => a.type === 'sfx'), ...BUILTIN_SFX_ASSETS];
  const bgmPool = [...vaultAssets.filter((a) => a.type === 'bgm'), ...BUILTIN_BGM_ASSETS];

  const sfxVol = dbToLinear(style.audioRules.sfxVolumeDb);
  const sfxEvents: SfxEvent[] = [];

  const hookClip = aRollClips[0];
  const hookDurSec = Math.min(2.2, Math.max(1.2, (hookClip.sourceEndSec - hookClip.sourceStartSec) * 0.7));
  const enableHook = totalFrames >= fps * 6;
  const riserSfx = pickBuiltinSfxByTag('hook');
  const bestHookText = (cleanCaps[0]?.text || project.name).slice(0, 34);

  const hookIntro: HookIntro | null = hookClip
    ? {
        enabled: enableHook,
        sourceClipId: hookClip.id,
        sourceClipSrc: hookClip.src,
        sourceStartSec: hookClip.sourceStartSec,
        sourceEndSec: Number((hookClip.sourceStartSec + hookDurSec).toFixed(2)),
        hookText: bestHookText,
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

  emit(
    'Ready',
    100,
    `${asrProviderLabel} · ${captions.length} ซับ · ${sfxEvents.length} SFX · ${stickers.length} Stickers`,
  );
  return { project: updatedProject, timeline, provider: asrProviderLabel };
}
