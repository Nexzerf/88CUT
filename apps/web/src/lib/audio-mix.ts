'use client';

import type { TimelineJSON } from '@/types/timeline';
import { MIX_SAMPLE_RATE, extractAudio } from './audio-extract';
import { applyGainAndLimit, dbToGain, measureLufs } from './loudness';
import { computeBgmVolume, getTimelineSpan } from './timeline-math';

/** Every voice is brought to this level first, so quiet clips do not disappear. */
const VOICE_LUFS = -17;
/** Final level: loud enough for a phone speaker, without audible limiting. */
const TARGET_LUFS = -13;

async function fetchBuffer(url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await new OfflineAudioContext(2, 1, MIX_SAMPLE_RATE).decodeAudioData(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** Mixes speech, sound effects and ducked music into the finished soundtrack. */
export async function renderSoundtrack(
  timeline: TimelineJSON,
  getBlob: (src: string) => Promise<Blob | null>,
): Promise<AudioBuffer> {
  const { fps, hookFrames, totalFrames, outroStart } = getTimelineSpan(timeline);
  const totalSec = totalFrames / fps;
  const ctx = new OfflineAudioContext(2, Math.ceil(totalSec * MIX_SAMPLE_RATE), MIX_SAMPLE_RATE);

  const voice = ctx.createGain();
  if (timeline.meta.vocalPolish) {
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 85;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3400;
    presence.Q.value = 0.8;
    presence.gain.value = 2;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.006;
    comp.release.value = 0.16;
    voice.connect(highpass).connect(presence).connect(comp).connect(ctx.destination);
  } else {
    voice.connect(ctx.destination);
  }

  interface Part {
    from: number;
    dur: number;
    at: number;
  }
  const bySrc = new Map<string, Part[]>();
  const add = (src: string | undefined, part: Part) => {
    if (src) bySrc.set(src, [...(bySrc.get(src) ?? []), part]);
  };
  const hook = timeline.hookIntro;
  if (hook && hookFrames > 0) {
    add(hook.sourceClipSrc ?? timeline.aRollClips[0]?.src, { from: hook.sourceStartSec, dur: hookFrames / fps, at: 0 });
  }
  for (const c of timeline.aRollClips) {
    add((timeline.meta.cleanVoice !== false && c.audioSrc) || c.src, {
      from: c.sourceStartSec,
      dur: c.durationInFrames / fps,
      at: (c.timelineStartFrame + hookFrames) / fps,
    });
  }

  for (const [src, parts] of bySrc) {
    const blob = await getBlob(src);
    const buffer = blob ? await extractAudio(blob) : null;
    if (!buffer) continue;
    const level = measureLufs(buffer, parts.map((p) => [p.from, p.from + p.dur]));
    // Room noise in a silent clip must not be amplified into a roar.
    const gain = level > -50 ? dbToGain(Math.max(-14, Math.min(20, VOICE_LUFS - level))) : 1;
    for (const p of parts) {
      const dur = Math.min(p.dur, buffer.duration - p.from);
      if (dur <= 0.02) continue;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      // A few milliseconds of fade on both sides keeps jump cuts from clicking.
      const edge = ctx.createGain();
      const fade = Math.min(0.008, dur / 4);
      edge.gain.setValueAtTime(0, p.at);
      edge.gain.linearRampToValueAtTime(gain, p.at + fade);
      edge.gain.setValueAtTime(gain, p.at + dur - fade);
      edge.gain.linearRampToValueAtTime(0, p.at + dur);
      node.connect(edge).connect(voice);
      node.start(p.at, p.from, dur);
    }
  }

  const effects = new Map<string, Promise<AudioBuffer | null>>();
  for (const sfx of timeline.sfxEvents) {
    if (!effects.has(sfx.src)) effects.set(sfx.src, fetchBuffer(sfx.src));
    const buffer = await effects.get(sfx.src);
    const at = (sfx.startFrame + hookFrames) / fps;
    if (!buffer || at >= totalSec) continue;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, sfx.volume));
    node.connect(gain).connect(ctx.destination);
    node.start(at);
  }

  const bgm = timeline.bgmTrack;
  const music = bgm?.src ? await fetchBuffer(bgm.src) : null;
  if (bgm && music) {
    const node = ctx.createBufferSource();
    node.buffer = music;
    node.loop = true;
    const gain = ctx.createGain();
    // Same curve as the preview, one value per frame.
    const curve = new Float32Array(totalFrames);
    for (let f = 0; f < totalFrames; f++) curve[f] = computeBgmVolume(bgm, f, hookFrames, totalFrames);
    gain.gain.setValueCurveAtTime(curve, 0, totalSec);
    node.connect(gain).connect(ctx.destination);
    node.start(0);
  }

  const mix = await ctx.startRendering();
  const level = measureLufs(mix, [[0, outroStart / fps]]);
  if (Number.isFinite(level) && level > -45) {
    applyGainAndLimit(mix, dbToGain(Math.max(-12, Math.min(18, TARGET_LUFS - level))));
  }
  return mix;
}
