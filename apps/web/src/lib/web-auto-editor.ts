'use client';

import type {
  ARollClip,
  AppSettings,
  BRollOverlay,
  BgmTrack,
  CaptionSegment,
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
import type { VaultAssetWithUrl } from '@/store/studio-store';
import { extractAudio, toMono16k } from './audio-extract';
import { ALL_BUILTIN_ASSETS, pickBuiltinSfxByTag } from './builtin-assets';
import {
  computeEnvelope,
  findSpeechWindows,
  groupForRecognition,
  quietestNear,
  speechScore,
  type Envelope,
  type SpeechWindow,
} from './speech-analysis';
import { findStickerForText } from './stickers';
import {
  disposeThaiAsr,
  isPhoneLike,
  loadThaiAsr,
  probeGpu,
  resolveAsrModel,
  transcribePiece,
} from './thai-asr-browser';
import {
  isPlausibleSpeech,
  parseEnumeration,
  pickHighlights,
  similarity,
  splitIntoPhrases,
} from './thai-phrases';
import { joinThaiWords, visibleLength } from './thai-text';
import { OUTRO_FRAMES } from './timeline-math';
import { clientGenerateId, getMediaBlob, resolveClipUrl } from './web-storage';

export interface PipelineProgress {
  /** Stable key, so the UI can show a fixed list of steps. */
  step: 'analyze' | 'model' | 'transcribe' | 'compose' | 'render' | 'done';
  label: string;
  /** 0..100, never goes backwards within one run. */
  progress: number;
  detail?: string;
}

interface Analysed {
  media: ProjectMediaItem;
  url: string;
  env: Envelope | null;
  buffer: AudioBuffer | null;
  windows: SpeechWindow[];
  score: number;
}

/** A stretch of recognised speech, in source seconds. */
interface SpokenPhrase {
  startSec: number;
  endSec: number;
  words: string[];
  text: string;
  dropped: boolean;
}

interface KeptSegment {
  clip: Analysed;
  startSec: number;
  endSec: number;
  firstOfClip: boolean;
}

const FPS = 30;

function dbToLinear(db: number): number {
  return Math.max(0.01, Math.min(1.5, Math.pow(10, db / 20)));
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
}

/** Position inside `windows` after `fraction` of the total speech time has passed. */
function timeAtFraction(windows: SpeechWindow[], fraction: number): number {
  const total = windows.reduce((a, w) => a + w.endSec - w.startSec, 0);
  let left = Math.max(0, Math.min(1, fraction)) * total;
  for (const w of windows) {
    const d = w.endSec - w.startSec;
    if (left <= d) return w.startSec + left;
    left -= d;
  }
  return windows[windows.length - 1]?.endSec ?? 0;
}

/**
 * Spreads phrases over the speech they came from in proportion to their length,
 * then nudges every boundary onto the nearest short pause.
 */
function timePhrases(phrases: string[][], windows: SpeechWindow[], env: Envelope | null): SpokenPhrase[] {
  const weights = phrases.map((p) => Math.max(1, visibleLength(joinThaiWords(p))));
  const total = weights.reduce((a, b) => a + b, 0);
  const bounds = [windows[0].startSec];
  let acc = 0;
  for (let i = 0; i < phrases.length; i++) {
    acc += weights[i];
    let t = timeAtFraction(windows, acc / total);
    if (i < phrases.length - 1 && env) t = quietestNear(env, t, 0.28);
    if (i === phrases.length - 1) t = windows[windows.length - 1].endSec;
    bounds.push(Math.max(t, bounds[i] + 0.2));
  }
  return phrases.map((words, i) => ({
    words,
    text: joinThaiWords(words),
    startSec: bounds[i],
    endSec: bounds[i + 1],
    dropped: false,
  }));
}

/** Keeps the last take of a repeated line and drops earlier tries and lone fillers. */
function markRetakes(phrases: SpokenPhrase[], fillers: Set<string>, dropRetakes: boolean) {
  for (const p of phrases) {
    const meaningful = p.words.filter((w) => !fillers.has(w.trim().toLowerCase()));
    if (meaningful.length === 0) p.dropped = true;
  }
  if (!dropRetakes) return;
  for (let i = 0; i < phrases.length; i++) {
    if (phrases[i].dropped) continue;
    for (let j = i + 1; j < phrases.length && phrases[j].startSec - phrases[i].endSec < 12; j++) {
      if (similarity(phrases[i].text, phrases[j].text) < 0.8) continue;
      // Everything between the two tries belongs to the abandoned one.
      for (let k = i; k < j; k++) phrases[k].dropped = true;
      break;
    }
  }
}

function subtract(windows: SpeechWindow[], cut: SpeechWindow): SpeechWindow[] {
  return windows.flatMap((w) => {
    if (cut.endSec <= w.startSec || cut.startSec >= w.endSec) return [w];
    const out: SpeechWindow[] = [];
    if (cut.startSec - w.startSec > 0.2) out.push({ startSec: w.startSec, endSec: cut.startSec });
    if (w.endSec - cut.endSec > 0.2) out.push({ startSec: cut.endSec, endSec: w.endSec });
    return out;
  });
}

/** Breaks long takes into shots so punch-ins can land on phrase boundaries. */
function splitIntoShots(window: SpeechWindow, phrases: SpokenPhrase[], env: Envelope | null): SpeechWindow[] {
  const shots: SpeechWindow[] = [];
  let start = window.startSec;
  while (window.endSec - start > 4.8) {
    const aim = start + 3.2;
    const joints = phrases
      .map((p) => p.startSec)
      .filter((t) => t > start + 1.8 && t < Math.min(start + 5, window.endSec - 1.2));
    const cut = joints.length > 0
      ? joints.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a))
      : env
        ? quietestNear(env, aim, 0.9)
        : aim;
    shots.push({ startSec: start, endSec: cut });
    start = cut;
  }
  shots.push({ startSec: start, endSec: window.endSec });
  return shots;
}

/** Sound effect that belongs to a transition, preferring the user's own library. */
function sfxFor(type: TransitionType, pool: VaultAssetWithUrl[]): VaultAssetWithUrl {
  const tag =
    type === 'flash' ? 'flash'
    : type === 'zoom-blur' || type === 'glitch' ? 'impact'
    : type === 'slide-up' || type === 'wipe-left' ? 'swipe'
    : 'whoosh';
  return pool.find((s) => s.tags.includes(tag)) ?? pickBuiltinSfxByTag(tag);
}

export async function runWebAutoEditPipeline(params: {
  project: ProjectRecord;
  style: StyleBlueprint;
  assets: VaultAssetWithUrl[];
  settings: AppSettings;
  scriptText?: string;
  signal?: AbortSignal;
  onProgress?: (p: PipelineProgress) => void;
}): Promise<{ media: ProjectMediaItem[]; timeline: TimelineJSON; warning: string | null }> {
  const { project, style, settings, signal } = params;
  const script = params.scriptText?.trim() ?? '';
  const assets = params.assets.length > 0 ? params.assets : ALL_BUILTIN_ASSETS;

  let high = 0;
  const emit = (step: PipelineProgress['step'], label: string, progress: number, detail?: string) => {
    high = Math.max(high, Math.round(progress));
    params.onProgress?.({ step, label, progress: high, detail });
  };

  if (project.media.length === 0) throw new Error('เพิ่มคลิปอย่างน้อย 1 คลิปก่อนนะครับ');

  // ── 1. Listen to every clip ────────────────────────────────────────────────
  const clips: Analysed[] = [];
  for (let i = 0; i < project.media.length; i++) {
    throwIfAborted(signal);
    const media = project.media[i];
    emit('analyze', 'วิเคราะห์คลิป', 2 + (i / project.media.length) * 12, `${i + 1} / ${project.media.length}`);
    const blob = await getMediaBlob(media.id);
    const userSaysBroll = media.role === 'b-roll' && !media.autoRole;
    const buffer = blob && !userSaysBroll ? await extractAudio(blob) : null;
    const env = buffer ? computeEnvelope(buffer) : null;
    clips.push({
      media,
      url: resolveClipUrl(media),
      env,
      buffer,
      score: speechScore(env),
      windows: env
        ? findSpeechWindows(env, {
            thresholdDb: style.pacing.removeSilenceThresholdDb,
            minSilenceSec: style.pacing.minSilenceDurationSec,
          })
        : [],
    });
  }

  const userRole = (c: Analysed) =>
    c.media.role !== 'unclassified' && !c.media.autoRole ? c.media.role : null;
  let talking = clips.filter(
    (c) => userRole(c) === 'a-roll' || (userRole(c) === null && c.score >= 0.42 && c.windows.length > 0),
  );
  if (talking.length === 0) {
    const best = [...clips]
      .filter((c) => userRole(c) === null && c.windows.length > 0 && c.score > 0.25)
      .sort((a, b) => b.score - a.score)[0];
    if (best) talking = [best];
  }

  // ── 2. Turn speech into text ───────────────────────────────────────────────
  const spoken = new Map<Analysed, SpokenPhrase[]>();
  const fillers = new Set(settings.thaiFillers.map((f) => f.trim().toLowerCase()));
  const audible = talking.filter((c) => c.windows.length > 0);
  let warning: string | null = null;

  if (script && audible.length > 0) {
    emit('transcribe', 'จับเวลาสคริปต์', 60);
    const phrases = script.split(/\n+/).flatMap((line) => splitIntoPhrases(line));
    const speechLen = audible.map((c) => c.windows.reduce((a, w) => a + w.endSec - w.startSec, 0));
    const totalLen = speechLen.reduce((a, b) => a + b, 0);
    const totalChars = phrases.reduce((a, p) => a + visibleLength(joinThaiWords(p)), 0);
    let used = 0;
    let acc = 0;
    audible.forEach((c, i) => {
      acc += speechLen[i];
      const mine: string[][] = [];
      let chars = 0;
      const budget = (speechLen[i] / totalLen) * totalChars;
      while (used < phrases.length && (chars < budget - 4 || i === audible.length - 1)) {
        chars += visibleLength(joinThaiWords(phrases[used]));
        mine.push(phrases[used++]);
      }
      if (mine.length > 0) spoken.set(c, timePhrases(mine, c.windows, c.env));
    });
  } else if (audible.length > 0) {
    const onGpu = await probeGpu();
    const model = resolveAsrModel(settings.asrEngine);
    try {
      emit('model', 'เตรียม AI ถอดเสียง', 14, 'ครั้งแรกใช้เวลาหน่อย ครั้งต่อไปไม่ต้องโหลดใหม่');
      await loadThaiAsr(model, (p) => {
        emit(
          'model',
          'โหลด AI ถอดเสียง',
          14 + p.ratio * 31,
          `${Math.round(p.loadedMb)} / ${Math.round(p.totalMb)} MB · โหลดครั้งเดียว`,
        );
      });
      const jobs: Array<{ clip: Analysed; group: SpeechWindow[] }> = [];
      for (const clip of audible) {
        // Every piece costs the same to start, so a CPU gets fewer, longer ones.
        const groups = onGpu
          ? groupForRecognition(clip.windows, clip.env!)
          : groupForRecognition(clip.windows, clip.env!, 12, 18);
        for (const group of groups) jobs.push({ clip, group });
      }
      let current: Analysed | null = null;
      let pcm = new Float32Array(0);
      for (let i = 0; i < jobs.length; i++) {
        throwIfAborted(signal);
        emit('transcribe', 'ถอดเสียงเป็นซับ', 46 + (i / jobs.length) * 40, `ท่อน ${i + 1} / ${jobs.length}`);
        const { clip, group } = jobs[i];
        if (clip !== current) {
          pcm = new Float32Array(await toMono16k(clip.buffer!));
          current = clip;
        }
        const from = Math.max(0, group[0].startSec - 0.1);
        const to = group[group.length - 1].endSec + 0.1;
        const text = await transcribePiece(pcm.slice(Math.floor(from * 16000), Math.ceil(to * 16000)));
        const speechSec = group.reduce((a, w) => a + w.endSec - w.startSec, 0);
        if (!isPlausibleSpeech(text, speechSec)) continue;
        const list = spoken.get(clip) ?? [];
        list.push(...timePhrases(splitIntoPhrases(text), group, clip.env));
        spoken.set(clip, list);
      }
    } catch (err) {
      throwIfAborted(signal);
      console.warn('[88CUT] Speech recognition unavailable:', err);
      warning = 'ถอดเสียงไม่สำเร็จ คลิปถูกตัดให้แล้วแต่ยังไม่มีซับ ลองกดตัดใหม่ตอนเน็ตเสถียร หรือวางสคริปต์เอง';
    } finally {
      // The model is the largest thing in memory; a phone needs that space to render.
      if (isPhoneLike()) disposeThaiAsr();
    }

    // A clip that sounded like speech but has almost no words in it is footage.
    if (!warning) {
      const chars = (c: Analysed) =>
        (spoken.get(c) ?? []).reduce((a, p) => a + visibleLength(p.text), 0);
      const withWords = talking.filter((c) => userRole(c) === 'a-roll' || chars(c) >= 6);
      if (withWords.some((c) => chars(c) > 0)) talking = withWords;
    }
  }
  throwIfAborted(signal);
  for (const list of spoken.values()) markRetakes(list, fillers, style.pacing.autoDropRetakes && !script);

  // ── 3. Cut ─────────────────────────────────────────────────────────────────
  emit('compose', 'ตัดและจัดจังหวะ', 88);
  const segments: KeptSegment[] = [];
  const isMontage = talking.length === 0;
  const lead = isMontage ? clips : talking;
  for (const clip of lead) {
    let windows = clip.windows;
    const phrases = spoken.get(clip) ?? [];
    for (const p of phrases) if (p.dropped) windows = subtract(windows, p);
    let shots = windows.flatMap((w) => splitIntoShots(w, phrases.filter((p) => !p.dropped), clip.env));
    if (isMontage || shots.length === 0) {
      // No speech: take the middle of the clip, where the action usually is.
      const dur = clip.media.durationSec || 4;
      const take = Math.min(dur, clips.length === 1 ? dur : 3);
      shots = [{ startSec: (dur - take) / 2, endSec: (dur + take) / 2 }];
    }
    shots.forEach((s, i) => segments.push({ clip, startSec: s.startSec, endSec: s.endSec, firstOfClip: i === 0 }));
  }

  const punch = Math.max(1, style.cameraMotion.punchInZoomScale);
  const every = { high: 2, medium: 3, low: 4 }[style.cameraMotion.punchInFrequency];
  const effects = style.transitionRules.preferredTypes.filter((t) => t !== 'cut');
  const aRollClips: ARollClip[] = [];
  let cursor = 0;
  let clipChanges = 0;
  segments.forEach((seg, i) => {
    const frames = Math.max(8, Math.round((seg.endSec - seg.startSec) * FPS));
    const closeUp = i % every === 1 % every && every > 1;
    const newClip = seg.firstOfClip && i > 0;
    // Jump cuts inside one take stay clean; effects mark a change of scene or person.
    const effect: TransitionType =
      newClip && effects.length > 0 && clipChanges++ % 2 === 0
        ? effects[Math.floor(clipChanges / 2) % effects.length]
        : 'cut';
    aRollClips.push({
      id: clientGenerateId('aroll'),
      src: seg.clip.url,
      sourceStartSec: seg.startSec,
      sourceEndSec: seg.endSec,
      timelineStartFrame: cursor,
      durationInFrames: frames,
      zoomKeyframe: closeUp
        ? { fromScale: punch, toScale: Math.min(1.6, punch + 0.02) }
        : { fromScale: 1, toScale: 1.025 },
      transitionIn: { type: effect, durationFrames: effect === 'cut' ? 0 : 8 },
    });
    cursor += frames;
  });
  const totalFrames = Math.max(30, cursor);

  /** Source time in a clip → timeline frame, skipping everything that was cut. */
  const toFrame = (clip: Analysed, sec: number): number => {
    let after: number | null = null;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].clip !== clip) continue;
      const { startSec, endSec } = segments[i];
      const a = aRollClips[i];
      if (sec < startSec) return a.timelineStartFrame;
      if (sec <= endSec) {
        return a.timelineStartFrame + Math.min(a.durationInFrames, Math.round((sec - startSec) * FPS));
      }
      after = a.timelineStartFrame + a.durationInFrames;
    }
    return after ?? 0;
  };

  // ── 4. Captions ────────────────────────────────────────────────────────────
  const captions: CaptionSegment[] = [];
  for (const clip of lead) {
    for (const p of spoken.get(clip) ?? []) {
      if (p.dropped) continue;
      const startFrame = Math.max(captions[captions.length - 1]?.endFrame ?? 0, toFrame(clip, p.startSec));
      const endFrame = Math.min(totalFrames, toFrame(clip, p.endSec));
      if (endFrame - startFrame < 6) continue;
      const marks = pickHighlights(p.words, captions.length);
      const weights = p.words.map((w) => Math.max(1, visibleLength(w)));
      const sum = weights.reduce((a, b) => a + b, 0);
      let acc = 0;
      captions.push({
        id: clientGenerateId('cap'),
        startFrame,
        endFrame,
        text: p.text,
        words: p.words.map((word, i) => {
          const from = startFrame + Math.round((acc / sum) * (endFrame - startFrame));
          acc += weights[i];
          return {
            word,
            startFrame: from,
            endFrame: Math.max(from + 1, startFrame + Math.round((acc / sum) * (endFrame - startFrame))),
            isHighlight: marks[i],
            isFiller: fillers.has(word.trim().toLowerCase()),
          };
        }),
      });
    }
  }
  // Short gaps between captions read as flicker, so let each one run into the next.
  for (let i = 0; i < captions.length - 1; i++) {
    const gap = captions[i + 1].startFrame - captions[i].endFrame;
    if (gap > 0 && gap < 9) captions[i].endFrame = captions[i + 1].startFrame;
  }

  // ── 5. Titles ──────────────────────────────────────────────────────────────
  const isCamt = style.captionStyle.preset === 'camt-brand';
  const popTexts: PopText[] = [];
  const headline = (project.headline?.trim() || openingLine(captions)).slice(0, 80);
  if (headline) {
    popTexts.push({
      id: clientGenerateId('pop'),
      startFrame: 0,
      endFrame: Math.min(totalFrames, Math.round(FPS * 2.8)),
      text: headline,
      animation: 'camt-title',
      xPercent: 50,
      yPercent: 20,
    });
  }
  captions.forEach((cap, i) => {
    const point = parseEnumeration(cap.text);
    if (!point) return;
    let rest = point.rest;
    if (visibleLength(rest) < 4) rest = captions[i + 1]?.text ?? '';
    const startFrame = Math.max(cap.startFrame, popTexts[popTexts.length - 1]?.endFrame ?? 0);
    const endFrame = Math.min(totalFrames, startFrame + Math.round(FPS * 2.8));
    if (!rest || endFrame - startFrame < 20) return;
    popTexts.push({
      id: clientGenerateId('pop'),
      startFrame,
      endFrame,
      text: `#${point.n} ${rest}`,
      animation: isCamt ? 'camt-pill' : 'spring-pop',
      xPercent: 50,
      yPercent: 17.5,
    });
  });

  // ── 6. B-roll ──────────────────────────────────────────────────────────────
  const footage = isMontage ? [] : clips.filter((c) => !talking.includes(c));
  const bRollOverlays = style.brollRules.enabled
    ? placeBroll(footage, captions, aRollClips, popTexts, totalFrames, style)
    : [];

  // ── 7. Stickers, sound effects, music ──────────────────────────────────────
  const stickers: StickerEvent[] = [];
  if (!isCamt) {
    let free = FPS * 3;
    for (const cap of captions) {
      if (stickers.length >= 4) break;
      if (cap.startFrame < free) continue;
      const match = findStickerForText(cap.text);
      if (!match) continue;
      const left = stickers.length % 2 === 1;
      stickers.push({
        id: clientGenerateId('stk'),
        kind: match.kind,
        content: match.content,
        startFrame: cap.startFrame,
        endFrame: Math.min(totalFrames, cap.startFrame + 48),
        xPercent: left ? 20 : 80,
        yPercent: 27,
        scale: 1,
        rotation: left ? -8 : 8,
        animation: match.defaultAnimation,
        color: match.color,
      });
      free = cap.startFrame + FPS * 6;
    }
  }

  const sfxPool = [...assets.filter((a) => a.type === 'sfx' && !a.builtin), ...assets.filter((a) => a.type === 'sfx')];
  const sfxVolume = dbToLinear(style.audioRules.sfxVolumeDb);
  const sfxEvents: SfxEvent[] = [];
  const addSfx = (asset: VaultAssetWithUrl, frame: number, scale = 1) =>
    sfxEvents.push({
      id: clientGenerateId('sfx'),
      assetId: asset.id,
      src: asset.url,
      startFrame: Math.max(0, Math.round(frame)),
      volume: Number(Math.min(1, sfxVolume * scale).toFixed(3)),
    });
  if (headline) addSfx(sfxFor('whip-pan', sfxPool), 0);
  if (style.transitionRules.useSfxOnTransition) {
    for (const c of aRollClips) {
      if (c.transitionIn && c.transitionIn.type !== 'cut') addSfx(sfxFor(c.transitionIn.type, sfxPool), c.timelineStartFrame - 2);
    }
    for (const b of bRollOverlays) addSfx(sfxFor('slide-up', sfxPool), b.timelineStartFrame - 1, 0.9);
  }
  for (const p of popTexts) if (p.animation !== 'camt-title') addSfx(pickBuiltinSfxByTag('pill'), p.startFrame, 0.9);
  for (const s of stickers) addSfx(pickBuiltinSfxByTag('sticker'), s.startFrame, 0.9);
  if (style.outroEnabled) addSfx(pickBuiltinSfxByTag('outro'), totalFrames - 1);

  const bgmPool = [...assets.filter((a) => a.type === 'bgm' && !a.builtin), ...assets.filter((a) => a.type === 'bgm')];
  const music = bgmPool[0];
  const bgmTrack: BgmTrack | null = music
    ? {
        assetId: music.id,
        src: music.url,
        volume: Number(dbToLinear(style.audioRules.bgmVolumeDb).toFixed(3)),
        duckedVolume: Number(Math.min(1, dbToLinear(style.audioRules.duckedBgmVolumeDb)).toFixed(3)),
        bpm: music.bpm ?? 118,
        beatFrames: [],
        duckingWindows: isMontage ? [] : [{ startFrame: 0, endFrame: cursor }],
      }
    : null;

  const isVertical = project.aspectRatio === '9:16';
  const prev = project.timeline?.meta;
  const timeline = TimelineJSONSchema.parse({
    meta: {
      fps: FPS,
      width: isVertical ? 1080 : 1920,
      height: isVertical ? 1920 : 1080,
      durationInFrames: totalFrames,
      styleId: style.id,
      lutPath: prev?.lutPath ?? null,
      lutIntensity: style.colorStyle.lutIntensity,
      vocalPolish: style.audioRules.vocalPolishEnabled,
      captionStyle: style.captionStyle,
      bgRemoval: prev?.bgRemoval,
    },
    // The opening is a title over the first shot; replaying footage would show it twice.
    hookIntro: null,
    outroCard: { enabled: style.outroEnabled, durationFrames: OUTRO_FRAMES, imageSrc: '/brand/camt-logo.png' },
    aRollClips,
    bRollOverlays,
    captions,
    popTexts,
    stickers,
    sfxEvents,
    bgmTrack,
  } satisfies TimelineJSON | Record<string, unknown>);

  const media = project.media.map((m, i) => {
    const c = clips[i];
    if (userRole(c)) return m;
    const role = isMontage || talking.includes(c) ? ('a-roll' as const) : ('b-roll' as const);
    return { ...m, role, autoRole: true, speechRatio: Number(c.score.toFixed(2)) };
  });

  emit('compose', 'ตัดเสร็จแล้ว', 100);
  return { media, timeline, warning };
}

/** First complete thought of the video, short enough for a two-line title. */
function openingLine(captions: CaptionSegment[]): string {
  const first = captions[0];
  if (!first || first.startFrame > FPS * 3) return '';
  const second = captions[1];
  const joined = second ? joinThaiWords([first.text, second.text]) : first.text;
  const together = visibleLength(joined) <= 32 && second && second.startFrame - first.endFrame < 12;
  return together ? `${first.text}\n${second.text}` : first.text;
}

function placeBroll(
  footage: Analysed[],
  captions: CaptionSegment[],
  shots: ARollClip[],
  popTexts: PopText[],
  totalFrames: number,
  style: StyleBlueprint,
): BRollOverlay[] {
  if (footage.length === 0 || totalFrames < FPS * 5) return [];
  const [minSec, maxSec] = style.brollRules.overlayDurationSec;
  const earliest = FPS * 3;
  const latest = totalFrames - FPS * 2;
  // One clip may come back once in a long video, showing a different part of it.
  const wanted = Math.max(
    1,
    Math.min(Math.floor((latest - earliest) / (FPS * 5)) + 1, footage.length * (totalFrames > FPS * 40 ? 2 : 1)),
  );
  const starts = (captions.length > 2 ? captions.map((c) => c.startFrame) : shots.map((s) => s.timelineStartFrame))
    .filter((f) => f >= earliest && f <= latest);
  if (starts.length === 0) starts.push(earliest);

  const out: BRollOverlay[] = [];
  let free = earliest;
  for (let i = 0; i < wanted; i++) {
    const aim = earliest + ((i + 0.3) / wanted) * (latest - earliest);
    const options = starts.filter((f) => f >= free);
    if (options.length === 0) break;
    const startFrame = options.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a));
    const clip = footage[i % footage.length];
    const dur = clip.media.durationSec || maxSec;
    const wantSec = Math.min(dur, maxSec);
    if (wantSec < 0.7) continue;
    // End on a caption boundary so picture and words change together.
    const ends = captions.map((c) => c.endFrame).filter((f) => f >= startFrame + minSec * FPS && f <= startFrame + wantSec * FPS);
    const endFrame = Math.min(totalFrames, ends[ends.length - 1] ?? Math.round(startFrame + wantSec * FPS));
    const frames = endFrame - startFrame;
    if (frames < 18) continue;

    const second = i >= footage.length;
    const room = Math.max(0, dur - frames / FPS);
    const sourceStart = room * (second ? 0.8 : 0.3);
    const rule = style.brollRules.brollLayout;
    const overTitle = popTexts.some((p) => p.startFrame < endFrame && p.endFrame > startFrame);
    const layout = rule !== 'mixed' ? rule : i % 2 === 0 || overTitle ? 'fullscreen' : 'split-top';
    out.push({
      id: clientGenerateId('broll'),
      src: clip.url,
      sourceStartSec: Number(sourceStart.toFixed(2)),
      sourceEndSec: Number((sourceStart + frames / FPS).toFixed(2)),
      timelineStartFrame: startFrame,
      durationInFrames: frames,
      matchReason: clip.media.name,
      matchScore: 0.5,
      layout,
      transitionIn:
        layout === 'split-top'
          ? { type: 'slide-up', durationFrames: 8 }
          : i % 2 === 0
            ? { type: 'cut', durationFrames: 0 }
            : { type: 'zoom-blur', durationFrames: 7 },
    });
    free = endFrame + FPS * 2;
  }
  return out;
}
