'use client';

import type {
  ARollClip,
  AppSettings,
  BRollOverlay,
  BgmTrack,
  CaptionSegment,
  FxEvent,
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
import { coverBox } from './bg-removal';
import { ALL_BUILTIN_ASSETS, soundForCue, type SfxCue } from './builtin-assets';
import { planCamera, type Beat } from './camera-plan';
import { inspectClip, type ClipLook } from './clip-look';
import { denoiseAll, toWav } from './denoise';
import { isPhoneLike } from './device';
import { arrangeInterview, type Block, type Phrase } from './interview';
import {
  computeEnvelope,
  findSpeechWindows,
  groupForRecognition,
  speechScore,
  type Envelope,
  type SpeechWindow,
} from './speech-analysis';
import { findStickerForText } from './stickers';
import { disposeThaiAsr, loadThaiAsr, probeGpu, recognisePiece, resolveAsrModel } from './thai-asr-browser';
import { DEFAULT_GLOSSARY } from './thai-correct';
import { STRONG_WORDS, isPlausibleSpeech, keyPhrase, parseEnumeration, pickHighlights, similarity } from './thai-phrases';
import { joinThaiWords, segmentThaiWords, visibleLength } from './thai-text';
import { joinTimed, tokensToText, transferTimes, type TimedText } from './timed-text';
import { OUTRO_FRAMES } from './timeline-math';
import { buildTranscript, markRetakes, scriptForClips } from './transcript';
import { clientGenerateId, getMediaBlob, getMediaObjectUrl, resolveClipUrl, saveMediaBlob } from './web-storage';

export interface PipelineProgress {
  /** Stable key, so the UI can show a fixed list of steps. */
  step: 'analyze' | 'clean' | 'model' | 'transcribe' | 'compose' | 'render' | 'done';
  label: string;
  /** 0..100, never goes backwards within one run. */
  progress: number;
  detail?: string;
}

interface Analysed {
  media: ProjectMediaItem;
  url: string;
  blob: Blob | null;
  env: Envelope | null;
  /** The sound to listen to: cleaned when possible. */
  buffer: AudioBuffer | null;
  /** The untouched recording at 16 kHz, kept only for the large recogniser. */
  original16k: Float32Array | null;
  cleanUrl: string | null;
  windows: SpeechWindow[];
  score: number;
  phrases: Phrase[];
  fillerCuts: SpeechWindow[];
  /** Moments, in seconds of the clip, where the recogniser was guessing. */
  guesses: number[];
}

interface KeptSegment {
  clip: Analysed;
  startSec: number;
  endSec: number;
  block: number;
  firstOfBlock: boolean;
}

const FPS = 30;
/** Below this certainty a syllable is often wrong; two in one line make the line worth checking. */
const GUESS = 0.55;
const sec = (s: number) => Math.round(s * FPS);

function dbToLinear(db: number): number {
  return Math.max(0.01, Math.min(1.5, Math.pow(10, db / 20)));
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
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

/** Speech of the wanted phrases only, cut half-way between them and their neighbours. */
function windowsFor(clip: Analysed, wanted: Phrase[]): SpeechWindow[] {
  const all = clip.phrases;
  const keep = new Set(wanted);
  const ranges: SpeechWindow[] = [];
  let open: SpeechWindow | null = null;
  all.forEach((p, i) => {
    const prev = all[i - 1];
    const next = all[i + 1];
    if (!keep.has(p)) {
      open = null;
      return;
    }
    const from = prev ? (prev.endSec + p.startSec) / 2 : p.startSec - 0.3;
    const to = next ? (p.endSec + next.startSec) / 2 : p.endSec + 0.3;
    if (open) open.endSec = to;
    else ranges.push((open = { startSec: from, endSec: to }));
  });
  const words = wanted.flatMap((p) => p.words);
  let out = ranges.flatMap((r) =>
    clip.windows
      .map((w) => ({ startSec: Math.max(w.startSec, r.startSec), endSec: Math.min(w.endSec, r.endSec) }))
      // A cough or a bump between sentences has sound but no words.
      .filter((w) => w.endSec - w.startSec > 0.15 && words.some((x) => x.startSec < w.endSec - 0.05 && x.endSec > w.startSec + 0.05)),
  );
  for (const cut of clip.fillerCuts) out = subtract(out, cut);
  // Cutting out a blink of silence saves no time and only makes the picture jump.
  return out.reduce<SpeechWindow[]>((merged, w) => {
    const last = merged[merged.length - 1];
    if (last && w.startSec - last.endSec < 0.15) last.endSec = w.endSec;
    else merged.push({ ...w });
    return merged;
  }, []);
}

const NEGATIVE = /(ห้าม|อย่า|ระวัง|พลาด|ไม่ควร|ผิด|ไม่ติด|ตกรอบ|ไม่ได้|เสียดาย)/;
/** Words from the glossary (in Latin letters) were corrected, so guesses there do not count. */
function isUnsure(clip: Analysed, p: Phrase): boolean {
  const thai = p.words.filter((w) => !/[a-z]/i.test(w.text));
  return clip.guesses.filter((t) => thai.some((w) => t >= w.startSec - 0.02 && t < w.endSec)).length >= 2;
}

/** Keeps the end of a long question, because that is where it is asked. */
function shortQuestion(text: string, maxChars: number): string {
  let words = segmentThaiWords(text.replace(/\n/g, ' '));
  const size = () => visibleLength(joinThaiWords(words));
  while (words.length > 2 && (size() > maxChars || /^(ว่า|ก็|แล้ว|คือ|เอ่อ|อ่า|สวัสดี|ครับ|ค่ะ|คะ|นะครับ|นะคะ)$/.test(words[0].trim()))) {
    words = words.slice(1);
  }
  return joinThaiWords(words).replace(/(ครับ|คะ|ค่ะ)$/, '').trim();
}

const DOUBT = /(กลัว|ไม่มั่นใจ|กังวล|เครียด|ไม่รู้|ท้อ|ยากไหม|จะติดไหม|สับสน|ผิดหวัง)/;
const TURNING = /^(แต่|ส่วน|แล้ว|ถ้า|และ|เพราะ|สุดท้าย|ทีนี้|หลังจาก|นอกจาก)/;

export interface EditResult {
  media: ProjectMediaItem[];
  timeline: TimelineJSON;
  warning: string | null;
  /** What was decided on the user's behalf, in a few words. */
  summary: string | null;
}

export async function runWebAutoEditPipeline(params: {
  project: ProjectRecord;
  style: StyleBlueprint;
  assets: VaultAssetWithUrl[];
  settings: AppSettings;
  scriptText?: string;
  signal?: AbortSignal;
  onProgress?: (p: PipelineProgress) => void;
}): Promise<EditResult> {
  const { project, style, settings, signal } = params;
  const script = params.scriptText?.trim() ?? '';
  const assets = params.assets.length > 0 ? params.assets : ALL_BUILTIN_ASSETS;
  const warnings: string[] = [];
  const decisions: string[] = [];

  let high = 0;
  const emit = (step: PipelineProgress['step'], label: string, progress: number, detail?: string) => {
    high = Math.max(high, Math.round(progress));
    params.onProgress?.({ step, label, progress: high, detail });
  };

  if (project.media.length === 0) throw new Error('เพิ่มคลิปอย่างน้อย 1 คลิปก่อนนะครับ');

  const windowsOf = (env: Envelope) =>
    findSpeechWindows(env, {
      thresholdDb: style.pacing.removeSilenceThresholdDb,
      minSilenceSec: style.pacing.minSilenceDurationSec,
    });
  const userRole = (m: ProjectMediaItem) => (m.role !== 'unclassified' && !m.autoRole ? m.role : null);

  await probeGpu();
  // A script only needs timing, which the small model gives.
  const model = resolveAsrModel(script ? 'typhoon-edge' : settings.asrEngine);

  // ── 1. Listen to every clip ────────────────────────────────────────────────
  const clips: Analysed[] = [];
  for (let i = 0; i < project.media.length; i++) {
    throwIfAborted(signal);
    const media = project.media[i];
    emit('analyze', 'วิเคราะห์คลิป', 1 + (i / project.media.length) * 7, `${i + 1} / ${project.media.length}`);
    const blob = await getMediaBlob(media.id);
    const buffer = blob && userRole(media) !== 'b-roll' ? await extractAudio(blob) : null;
    const env = buffer ? computeEnvelope(buffer) : null;
    clips.push({
      media,
      url: resolveClipUrl(media),
      blob,
      env,
      buffer,
      original16k: null,
      cleanUrl: null,
      score: speechScore(env),
      windows: env ? windowsOf(env) : [],
      phrases: [],
      fillerCuts: [],
      guesses: [],
    });
  }

  // ── 2. Remove background noise ─────────────────────────────────────────────
  const maybeTalking = clips.filter((c) => c.buffer && (userRole(c.media) === 'a-roll' || c.score >= 0.25));
  if (settings.cleanVoice && maybeTalking.length > 0) {
    emit('clean', 'ตัดเสียงรบกวน', 8);
    const useClean = (c: Analysed, clean: AudioBuffer, url: string | null) => {
      c.buffer = clean;
      c.cleanUrl = url;
      c.env = computeEnvelope(clean);
      c.windows = windowsOf(c.env);
      // Without the noise it is clear whether there was a voice at all.
      c.score = speechScore(c.env);
    };
    const todo: Analysed[] = [];
    for (const c of maybeTalking) {
      if (model.id === 'openthaigpt-2.1') c.original16k = new Float32Array(await toMono16k(c.buffer!));
      const id = `clean_${c.media.id}`;
      const earlier = await getMediaBlob(id);
      const done = earlier ? await extractAudio(earlier) : null;
      if (done && Math.abs(done.duration - c.buffer!.duration) < 0.1) useClean(c, done, await getMediaObjectUrl(id));
      else todo.push(c);
    }
    try {
      await denoiseAll(
        todo.map((c) => ({
          buffer: c.buffer!,
          onDone: async (clean) => {
            const { url } = await saveMediaBlob(`clean_${c.media.id}`, toWav(clean));
            useClean(c, clean, url);
          },
        })),
        {
          signal,
          onDownload: (r) => emit('clean', 'โหลดตัวตัดเสียงรบกวน', 8 + r * 3, 'โหลดครั้งเดียว 10 MB'),
          onProgress: (r) => emit('clean', 'ตัดเสียงรบกวน', 11 + r * 25, `${Math.round(r * 100)}%`),
        },
      );
    } catch (err) {
      throwIfAborted(signal);
      console.warn('[88CUT] Noise removal failed:', err);
      warnings.push('ตัดเสียงรบกวนไม่สำเร็จ คลิปนี้จึงใช้เสียงต้นฉบับ');
    }
  }
  throwIfAborted(signal);

  let talking = clips.filter(
    (c) => userRole(c.media) === 'a-roll' || (userRole(c.media) === null && c.score >= 0.42 && c.windows.length > 0),
  );
  if (talking.length === 0) {
    const best = [...clips]
      .filter((c) => userRole(c.media) === null && c.windows.length > 0 && c.score > 0.25)
      .sort((a, b) => b.score - a.score)[0];
    if (best) talking = [best];
  }

  // ── 3. Turn speech into timed text ─────────────────────────────────────────
  const fillers = new Set(settings.thaiFillers.map((f) => f.trim().toLowerCase()).filter(Boolean));
  const glossary = settings.glossary ?? DEFAULT_GLOSSARY;
  const audible = talking.filter((c) => c.windows.length > 0);
  const heard = new Map<Analysed, TimedText[]>();
  let recognised = false;

  if (audible.length > 0) {
    try {
      emit('model', 'เตรียม AI ถอดเสียง', 36, 'ครั้งแรกใช้เวลาหน่อย ครั้งต่อไปไม่ต้องโหลดใหม่');
      await loadThaiAsr(model, (p) => {
        emit(
          'model',
          'โหลด AI ถอดเสียง',
          36 + p.ratio * 16,
          `${Math.round(p.loadedMb)} / ${Math.round(p.totalMb)} MB · โหลดครั้งเดียว`,
        );
      });
      const jobs: Array<{ clip: Analysed; group: SpeechWindow[] }> = [];
      for (const clip of audible) {
        for (const group of groupForRecognition(clip.windows, clip.env!, 12, 18)) jobs.push({ clip, group });
      }
      let current: Analysed | null = null;
      let pcm = new Float32Array(0);
      for (let i = 0; i < jobs.length; i++) {
        throwIfAborted(signal);
        emit('transcribe', script ? 'จับเวลาสคริปต์' : 'ถอดเสียงเป็นซับ', 52 + (i / jobs.length) * 32, `ท่อน ${i + 1} / ${jobs.length}`);
        const { clip, group } = jobs[i];
        if (clip !== current) {
          pcm = new Float32Array(await toMono16k(clip.buffer!));
          current = clip;
        }
        const from = Math.max(0, group[0].startSec - 0.1);
        const a = Math.floor(from * 16000);
        const b = Math.ceil((group[group.length - 1].endSec + 0.1) * 16000);
        const out = await recognisePiece(pcm.slice(a, b), (clip.original16k ?? pcm).slice(a, b));
        const speechSec = group.reduce((x, w) => x + w.endSec - w.startSec, 0);
        const timed = tokensToText(out.tokens, a / 16000);
        if (!isPlausibleSpeech(timed.text, speechSec)) continue;
        // The large model writes better, but must be talking about the same thing.
        const better = out.text && isPlausibleSpeech(out.text, speechSec) && similarity(out.text, timed.text) > 0.35;
        heard.set(clip, [...(heard.get(clip) ?? []), better ? transferTimes(timed, out.text!) : timed]);
        if (!better && !script) {
          for (const t of out.tokens) if (t.confidence < GUESS) clip.guesses.push(a / 16000 + t.at);
        }
      }
      recognised = true;
    } catch (err) {
      throwIfAborted(signal);
      console.warn('[88CUT] Speech recognition unavailable:', err);
      warnings.push(
        script
          ? 'จับเวลาสคริปต์กับเสียงไม่สำเร็จ ซับจึงเป็นเวลาโดยประมาณ ลองกดตัดใหม่ตอนเน็ตเสถียร'
          : 'ถอดเสียงไม่สำเร็จ คลิปถูกตัดให้แล้วแต่ยังไม่มีซับ ลองกดตัดใหม่ตอนเน็ตเสถียร หรือวางสคริปต์เอง',
      );
    } finally {
      // The model is the largest thing in memory; a phone needs that space to render.
      if (isPhoneLike()) disposeThaiAsr();
    }
  }
  for (const c of clips) {
    c.buffer = null;
    c.original16k = null;
  }

  const texts = audible.map((c) => joinTimed(heard.get(c) ?? []));
  const finals = script ? scriptForClips(script, texts, audible.map((c) => c.windows)) : texts;
  audible.forEach((c, i) => {
    if (!finals[i].text) return;
    Object.assign(c, buildTranscript(finals[i], c.windows, { glossary, fillers, isScript: Boolean(script) }));
  });

  // A clip that sounded like speech but has almost no words in it is footage.
  if (recognised) {
    const chars = (c: Analysed) => c.phrases.reduce((a, p) => a + visibleLength(p.text), 0);
    const withWords = talking.filter((c) => userRole(c.media) === 'a-roll' || chars(c) >= 6);
    if (withWords.some((c) => chars(c) > 0)) talking = withWords;
  }

  // ── 4. Decide what stays and in which order ────────────────────────────────
  emit('compose', 'เลือกช่วงและจัดจังหวะ', 85);
  const isMontage = talking.length === 0;
  const arranged =
    settings.groupInterviews && !script && !isMontage
      ? arrangeInterview(talking.map((clip) => ({ clip, phrases: clip.phrases })), fillers)
      : null;
  let blocks: Block<Analysed>[];
  if (arranged) {
    blocks = arranged.blocks;
    // Two people may give the same answer; only one person repeating a line is a retake.
    for (const b of blocks) markRetakes(b.phrases);
    decisions.push(
      `โหมดสัมภาษณ์: ${arranged.removed > 0 ? `ตัดคำถามซ้ำ ${arranged.removed} จุด ` : ''}เรียงคำตอบเด็ดขึ้นก่อน`,
    );
  } else {
    const lead = isMontage ? clips : dropRepeatedTakes(talking, Boolean(script) || !style.pacing.autoDropRetakes, decisions);
    blocks = lead.map((clip) => {
      if (style.pacing.autoDropRetakes && !script) markRetakes(clip.phrases);
      return { clip, phrases: clip.phrases, group: -1, question: [], score: 0 };
    });
  }
  const spokenIn = (b: Block<Analysed>) => {
    const asked = new Set(b.question);
    return b.clip.phrases.filter((p) => !p.dropped && (asked.has(p) || b.phrases.includes(p)));
  };

  // ── 5. Cut ─────────────────────────────────────────────────────────────────
  const segments: KeptSegment[] = [];
  blocks.forEach((b, block) => {
    const phrases = spokenIn(b);
    let windows = b.clip.phrases.length > 0 ? windowsFor(b.clip, phrases) : b.clip.windows;
    if (isMontage || (windows.length === 0 && b.clip.phrases.length === 0)) {
      // No speech: take the middle of the clip, where the action usually is.
      const dur = b.clip.media.durationSec || 4;
      const take = Math.min(dur, clips.length === 1 ? dur : 3);
      windows = [{ startSec: (dur - take) / 2, endSec: (dur + take) / 2 }];
    }
    windows.forEach((w, i) => segments.push({ clip: b.clip, ...w, block, firstOfBlock: i === 0 }));
  });
  if (segments.length === 0) throw new Error('ไม่พบช่วงที่ใช้ได้ในคลิป ลองเพิ่มคลิปอื่นหรือปิดการตัดเทคซ้ำครับ');

  const effects = style.transitionRules.preferredTypes.filter((t) => t !== 'cut');
  const aRollClips: ARollClip[] = [];
  const blockStart: number[] = [];
  let cursor = 0;
  let clipChanges = 0;
  segments.forEach((seg, i) => {
    const frames = Math.max(8, sec(seg.endSec - seg.startSec));
    if (seg.firstOfBlock) blockStart[seg.block] = cursor;
    // Jump cuts inside one take stay clean; effects mark a change of scene or person.
    const effect: TransitionType =
      seg.firstOfBlock && i > 0 && effects.length > 0 && clipChanges++ % 2 === 0
        ? effects[Math.floor(clipChanges / 2) % effects.length]
        : 'cut';
    aRollClips.push({
      id: clientGenerateId('aroll'),
      src: seg.clip.url,
      audioSrc: seg.clip.cleanUrl ?? undefined,
      sourceStartSec: seg.startSec,
      sourceEndSec: seg.endSec,
      timelineStartFrame: cursor,
      durationInFrames: frames,
      transitionIn: { type: effect, durationFrames: effect === 'cut' ? 0 : 8 },
    });
    cursor += frames;
  });
  const totalFrames = Math.max(30, cursor);

  /** Source time in a clip → timeline frame. Cut-out moments map to the next kept one. */
  const toFrame = (clip: Analysed, at: number): number => {
    let next = -1;
    let last = -1;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      if (s.clip !== clip) continue;
      if (at >= s.startSec && at <= s.endSec) {
        return aRollClips[i].timelineStartFrame + Math.min(aRollClips[i].durationInFrames, sec(at - s.startSec));
      }
      if (s.startSec > at && (next < 0 || s.startSec < segments[next].startSec)) next = i;
      if (s.endSec < at && (last < 0 || s.endSec > segments[last].endSec)) last = i;
    }
    if (next >= 0) return aRollClips[next].timelineStartFrame;
    return last >= 0 ? aRollClips[last].timelineStartFrame + aRollClips[last].durationInFrames : 0;
  };

  // ── 6. Captions: on screen exactly while the words are said ────────────────
  const captions: CaptionSegment[] = [];
  blocks.forEach((b) => {
    for (const p of spokenIn(b)) {
      const startFrame = Math.max(captions[captions.length - 1]?.endFrame ?? 0, toFrame(b.clip, p.startSec) - 1);
      const endFrame = Math.min(totalFrames, toFrame(b.clip, p.endSec - 0.01));
      if (endFrame - startFrame < 4) continue;
      const marks = pickHighlights(p.words.map((w) => w.text), captions.length);
      captions.push({
        id: clientGenerateId('cap'),
        startFrame,
        endFrame,
        text: p.text,
        ...(isUnsure(b.clip, p) ? { unsure: true } : {}),
        words: p.words.map((w, i) => {
          const from = Math.max(startFrame, Math.min(endFrame - 1, toFrame(b.clip, w.startSec)));
          return {
            word: w.text,
            startFrame: from,
            endFrame: Math.max(from + 1, Math.min(endFrame, toFrame(b.clip, w.endSec - 0.01))),
            isHighlight: marks[i],
            isFiller: false,
          };
        }),
      });
    }
  });
  const unsure = captions.filter((c) => c.unsure).length;
  if (unsure > 0) decisions.push(`มีซับ ${unsure} บรรทัดที่ AI ฟังไม่ชัด เช็คก่อนส่งได้ที่แก้ต่อ`);
  // Stay half a second longer to finish reading, and close gaps that would flicker.
  captions.forEach((c, i) => {
    const room = captions[i + 1]?.startFrame ?? totalFrames;
    const gap = room - c.endFrame;
    c.endFrame = gap <= 15 ? room : Math.max(c.endFrame + 12, Math.min(room, c.startFrame + 20));
  });

  // ── 7. Titles, chapters and notes ──────────────────────────────────────────
  const isCamt = style.captionStyle.preset === 'camt-brand';
  const popTexts: PopText[] = [];
  const chapters: number[] = [];
  const titleEnd = Math.min(totalFrames, sec(2.8));
  const headline = (
    project.headline?.trim() ||
    (arranged ? shortQuestion(arranged.questions[blocks.find((b) => b.group >= 0)?.group ?? 0] ?? '', 40) : '') ||
    openingLine(captions)
  ).slice(0, 80);
  if (headline) {
    popTexts.push({
      id: clientGenerateId('pop'),
      startFrame: 0,
      endFrame: titleEnd,
      text: headline,
      animation: 'camt-title',
      xPercent: 50,
      yPercent: 20,
    });
  }

  const tags: Array<{ startFrame: number; endFrame: number; text: string }> = [];
  if (arranged) {
    blocks.forEach((b, i) => {
      if (b.group < 0 || blockStart[i] === undefined) return;
      const text = shortQuestion(arranged.questions[b.group] ?? '', 36);
      const open = tags[tags.length - 1];
      const end = blockStart[i + 1] ?? totalFrames;
      if (open?.text === text) open.endFrame = end;
      else if (text) tags.push({ startFrame: blockStart[i], endFrame: end, text });
    });
  } else {
    captions.forEach((cap, i) => {
      const point = parseEnumeration(cap.text);
      if (!point) return;
      let rest = point.rest;
      if (visibleLength(rest) < 4) rest = captions[i + 1]?.text ?? '';
      if (!rest) return;
      const open = tags[tags.length - 1];
      if (open) open.endFrame = cap.startFrame;
      tags.push({ startFrame: cap.startFrame, endFrame: totalFrames, text: `#${point.n} ${shorten(rest, 24)}` });
    });
    // The last point has no successor to replace it, so it must not outstay its topic.
    const last = tags[tags.length - 1];
    if (last) last.endFrame = Math.min(last.endFrame, last.startFrame + sec(9));
  }
  for (const t of tags) {
    if (t.startFrame > FPS) chapters.push(t.startFrame);
    const startFrame = Math.max(t.startFrame, headline ? titleEnd : 0);
    if (t.endFrame - startFrame < 20) continue;
    popTexts.push({
      id: clientGenerateId('pop'),
      startFrame,
      endFrame: t.endFrame,
      text: t.text,
      animation: isCamt ? 'camt-pill' : 'spring-pop',
      xPercent: 50,
      yPercent: 17.5,
    });
  }

  const weightOf = (text: string) =>
    (STRONG_WORDS.test(text) ? 1.6 : 0) + (/(สำคัญ|ต้อง|ที่สุด|เลย|ฟรี|\d)/.test(text) ? 0.8 : 0) + (NEGATIVE.test(text) ? 1 : 0);
  const fxEvents: FxEvent[] = [];
  const fx = (kind: FxEvent['kind'], startFrame: number, endFrame: number) =>
    fxEvents.push({ id: clientGenerateId('fx'), kind, startFrame, endFrame: Math.min(totalFrames, endFrame) });

  if (isCamt) {
    let free = titleEnd + 20;
    let turn = 0;
    captions.forEach((cap, i) => {
      if (cap.unsure || cap.startFrame < free || weightOf(cap.text) < 1.5 || parseEnumeration(cap.text)) return;
      const key = keyPhrase(cap.words.map((w) => w.word));
      if (!key) return;
      const startFrame = key.from <= 1 ? cap.startFrame : cap.words[key.from].startFrame;
      const chapter = chapters.find((f) => f > startFrame) ?? totalFrames;
      const endFrame = Math.min(chapter, totalFrames, captions[i + 1]?.endFrame ?? cap.endFrame, startFrame + sec(3.2));
      if (endFrame - startFrame < 24) return;
      popTexts.push({
        id: clientGenerateId('pop'),
        startFrame,
        endFrame,
        text: key.text,
        animation: 'camt-note',
        tone: NEGATIVE.test(cap.text) ? 'red' : turn++ % 2 === 0 ? 'orange' : 'purple',
        xPercent: 50,
        yPercent: 66,
      });
      // The note carries the colour, so the small caption below stays plain.
      for (const c of captions) {
        if (c.startFrame < endFrame && c.endFrame > startFrame) for (const w of c.words) w.isHighlight = false;
      }
      free = startFrame + sec(5.5);
    });
    const doubt = captions.find((c) => c.startFrame > titleEnd && DOUBT.test(c.text));
    if (doubt) fx('mono', doubt.startFrame, Math.min(doubt.endFrame, doubt.startFrame + 50));
  }

  // ── 8. B-roll ──────────────────────────────────────────────────────────────
  const footage = isMontage ? [] : clips.filter((c) => !talking.includes(c));
  const bRollOverlays = style.brollRules.enabled
    ? placeBroll(footage, captions, aRollClips, headline ? titleEnd : 0, totalFrames, style)
    : [];

  // ── 9. Faces, colour and camera ────────────────────────────────────────────
  const looks = new Map<Analysed, ClipLook>();
  const used = clips.filter((c) => segments.some((s) => s.clip === c) || bRollOverlays.some((b) => b.src === c.url));
  for (let i = 0; i < used.length; i++) {
    throwIfAborted(signal);
    emit('compose', 'จัดกล้องและเกรดสี', 88 + (i / used.length) * 11, `${i + 1} / ${used.length}`);
    const c = used[i];
    const mids = segments.filter((s) => s.clip === c).map((s) => (s.startSec + s.endSec) / 2);
    const isSpeaker = mids.length > 0;
    const dur = c.media.durationSec || 2;
    const times = isSpeaker ? spaced(mids, 12) : [dur * 0.2, dur * 0.5, dur * 0.8];
    if (isSpeaker && times.length < 4) {
      for (const s of segments) if (s.clip === c) times.push(s.startSec + (s.endSec - s.startSec) * 0.2, s.startSec + (s.endSec - s.startSec) * 0.8);
      times.sort((a, b) => a - b);
    }
    const look = c.blob
      ? await inspectClip(c.blob, c.url, times, { faces: isSpeaker && style.cameraMotion.enableFaceReframe, grade: true }, signal)
      : null;
    if (look) looks.set(c, look);
  }
  throwIfAborted(signal);

  const isVertical = project.aspectRatio === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;
  const faceHeight = new Map<string, number>();
  const sharpness = new Map<string, number>();
  aRollClips.forEach((clip, i) => {
    const c = segments[i].clip;
    const look = looks.get(c);
    if (!look) return;
    clip.grade = look.grade;
    const srcW = c.media.width || look.width;
    const srcH = c.media.height || look.height;
    const box = coverBox(srcW, srcH, { x: 0, y: 0, w: width, h: height });
    sharpness.set(clip.id, srcW / box.w);
    if (look.faces.length === 0) return;
    const mid = (clip.sourceStartSec + clip.sourceEndSec) / 2;
    const near = look.faces.reduce((a, b) => (Math.abs(b.sec - mid) < Math.abs(a.sec - mid) ? b : a));
    const faces = look.faces;
    const med = (pick: (f: (typeof faces)[number]) => number) => faces.map(pick).sort((a, b) => a - b)[faces.length >> 1];
    // Someone standing still gets one steady frame instead of a slightly new one per cut.
    const steady = Math.hypot(near.x - med((f) => f.x), near.y - med((f) => f.y)) < 0.07;
    const x = steady ? med((f) => f.x) : near.x;
    const y = steady ? med((f) => f.y) : near.y;
    clip.focus = { xPercent: clampPercent(x * 100), yPercent: clampPercent(y * 100) };
    faceHeight.set(clip.id, (near.h * box.h) / height);
  });
  for (const b of bRollOverlays) {
    const c = clips.find((x) => x.url === b.src);
    if (c) b.grade = looks.get(c)?.grade;
  }

  const beats: Beat[] = captions.flatMap((c) => {
    const strong = c.words.find((w) => STRONG_WORDS.test(w.word) || NEGATIVE.test(w.word));
    const opens = TURNING.test(c.text);
    return [
      { frame: c.startFrame, weight: opens ? 1.2 : 0.4, opens },
      ...(strong ? [{ frame: strong.startFrame, weight: weightOf(c.text), opens: false }] : []),
    ];
  });
  if (beats.length === 0) for (const c of aRollClips) beats.push({ frame: c.timelineStartFrame, weight: 0.5, opens: false });
  const camera = planCamera({
    clips: aRollClips,
    beats,
    chapters,
    hidden: bRollOverlays
      .filter((b) => b.layout === 'fullscreen')
      .map((b) => [b.timelineStartFrame, b.timelineStartFrame + b.durationInFrames]),
    limits: (clip) => {
      const face = faceHeight.get(clip.id);
      const sharp = Math.max(1.3, Math.min(1.9, 1.5 * (sharpness.get(clip.id) ?? 1)));
      if (!face) return { base: 1, max: Math.min(1.4, sharp) };
      const base = Math.max(1, Math.min(1.18, 0.15 / face));
      return { base, max: Math.max(base * 1.08, Math.min(sharp, 0.44 / face)) };
    },
    style,
    totalFrames,
  });
  for (const clip of aRollClips) clip.camera = camera.cameras.get(clip.id);
  for (const a of camera.accents) if (a.kind === 'chapter' && isCamt) fx('speed-lines', a.frame, a.frame + 14);

  // ── 10. Stickers, sound effects, music ─────────────────────────────────────
  const stickers: StickerEvent[] = isCamt ? [] : placeStickers(captions, totalFrames);
  const sfxEvents = style.transitionRules.useSfxOnTransition
    ? placeSounds({ assets, style, headline: Boolean(headline), aRollClips, bRollOverlays, popTexts, stickers, accents: camera.accents, totalFrames })
    : [];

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

  const prev = project.timeline?.meta;
  const timeline = TimelineJSONSchema.parse({
    meta: {
      fps: FPS,
      width,
      height,
      durationInFrames: totalFrames,
      styleId: style.id,
      lutPath: prev?.lutPath ?? null,
      lutIntensity: style.colorStyle.lutIntensity,
      vocalPolish: style.audioRules.vocalPolishEnabled,
      captionStyle: style.captionStyle,
      bgRemoval: prev?.bgRemoval,
      cleanVoice: true,
      grading: { look: 'clean', intensity: 1, ...prev?.grading, enabled: settings.colorGrade },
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
    fxEvents,
    bgmTrack,
  } satisfies TimelineJSON | Record<string, unknown>);

  const media = project.media.map((m, i) => {
    const c = clips[i];
    if (userRole(m)) return m;
    const role = isMontage || talking.includes(c) ? ('a-roll' as const) : ('b-roll' as const);
    return { ...m, role, autoRole: true, speechRatio: Number(c.score.toFixed(2)) };
  });

  emit('compose', 'ตัดเสร็จแล้ว', 100);
  return {
    media,
    timeline,
    warning: warnings.length > 0 ? warnings.join(' · ') : null,
    summary: decisions.length > 0 ? decisions.join(' · ') : null,
  };
}

const clampPercent = (v: number) => Number(Math.max(0, Math.min(100, v)).toFixed(1));

/** At most `max` values, evenly picked. */
function spaced(values: number[], max: number): number[] {
  if (values.length <= max) return [...values];
  return Array.from({ length: max }, (_, i) => values[Math.round((i * (values.length - 1)) / (max - 1))]);
}

/** Cuts at a word so a label stays short enough to read at a glance. */
function shorten(text: string, maxChars: number): string {
  const words = segmentThaiWords(text.replace(/\n/g, ' '));
  const out: string[] = [];
  for (const w of words) {
    if (out.length > 0 && visibleLength(joinThaiWords([...out, w])) > maxChars) break;
    out.push(w);
  }
  return joinThaiWords(out).replace(/(ครับ|คะ|ค่ะ)$/, '').trim();
}

/** The same lines filmed twice as two files: the later take is normally the good one. */
function dropRepeatedTakes(talking: Analysed[], off: boolean, decisions: string[]): Analysed[] {
  if (off) return talking;
  const text = (c: Analysed) => c.phrases.map((p) => p.text).join(' ');
  const kept = talking.filter((c, i) => {
    const mine = text(c);
    if (visibleLength(mine) < 25) return true;
    return !talking.slice(i + 1).some((later) => similarity(mine, text(later)) >= 0.84);
  });
  const gone = talking.length - kept.length;
  if (gone > 0) decisions.push(`พบเทคซ้ำ ${gone} คลิป ใช้เทคล่าสุดให้แล้ว`);
  return kept;
}

/** First complete thought of the video, short enough for a two-line title. */
function openingLine(all: CaptionSegment[]): string {
  // A stray syllable from where the camera was started is not a title.
  const captions = all.filter((c, i) => i > 0 || visibleLength(c.text) >= 5);
  const first = captions[0];
  if (!first || first.startFrame > FPS * 3) return '';
  const second = captions[1];
  const joined = second ? joinThaiWords([first.text, second.text]) : first.text;
  const together = visibleLength(joined) <= 32 && second && second.startFrame - first.endFrame < 12;
  return together ? `${first.text}\n${second.text}` : first.text;
}

function placeStickers(captions: CaptionSegment[], totalFrames: number): StickerEvent[] {
  const stickers: StickerEvent[] = [];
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
  return stickers;
}

/** Sounds land with their loudest moment on the picture, and never pile up. */
function placeSounds(p: {
  assets: VaultAssetWithUrl[];
  style: StyleBlueprint;
  headline: boolean;
  aRollClips: ARollClip[];
  bRollOverlays: BRollOverlay[];
  popTexts: PopText[];
  stickers: StickerEvent[];
  accents: Array<{ frame: number; kind: 'in' | 'chapter' }>;
  totalFrames: number;
}): SfxEvent[] {
  const wanted: Array<{ cue: SfxCue; frame: number; rank: number }> = [];
  const want = (cue: SfxCue, frame: number, rank: number) => wanted.push({ cue, frame, rank });
  if (p.headline) want('opening', 13, 9);
  if (p.style.outroEnabled) want('outro', p.totalFrames + 3, 9);
  for (const a of p.accents) want(a.kind === 'chapter' ? 'chapter' : 'zoom', a.frame + (a.kind === 'in' ? 5 : 1), a.kind === 'chapter' ? 8 : 4);
  for (const c of p.aRollClips) if (c.transitionIn && c.transitionIn.type !== 'cut') want('transition', c.timelineStartFrame + 1, 7);
  for (const b of p.bRollOverlays) want('broll', b.timelineStartFrame + 2, 6);
  for (const t of p.popTexts) {
    if (t.animation === 'camt-note') want(t.tone === 'red' ? 'warning' : 'text', t.startFrame + 2, 5);
    else if (t.animation !== 'camt-title' && t.startFrame > 0) want('click', t.startFrame + 2, 3);
  }
  for (const s of p.stickers) want('text', s.startFrame + 2, 5);

  const own = p.assets.filter((a) => a.type === 'sfx' && !a.builtin);
  const scale = Math.pow(10, (p.style.audioRules.sfxVolumeDb + 12) / 20);
  const turns = new Map<SfxCue, number>();
  const taken: number[] = [];
  const events: SfxEvent[] = [];
  for (const w of wanted.sort((a, b) => b.rank - a.rank || a.frame - b.frame)) {
    if (taken.some((f) => Math.abs(f - w.frame) < 12)) continue;
    taken.push(w.frame);
    const turn = turns.get(w.cue) ?? 0;
    turns.set(w.cue, turn + 1);
    const sound = soundForCue(w.cue, turn);
    // A sound the user tagged for this moment wins over the pack.
    const mine = own.find((a) => a.tags.includes(w.cue));
    events.push({
      id: clientGenerateId('sfx'),
      assetId: (mine ?? sound.asset).id,
      src: (mine ?? sound.asset).url,
      startFrame: Math.max(0, w.frame - (mine ? 0 : sec(sound.hitSec))),
      volume: mine ? Number(Math.min(1, 0.3 * scale).toFixed(3)) : Number(Math.min(1, sound.volume * scale).toFixed(3)),
    });
  }
  return events.sort((a, b) => a.startFrame - b.startFrame);
}

function placeBroll(
  footage: Analysed[],
  captions: CaptionSegment[],
  shots: ARollClip[],
  titleEnd: number,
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
    const overTitle = startFrame < titleEnd;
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
