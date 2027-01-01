/** Finds where somebody is talking, and decides which clips are talking clips at all. */

export interface SpeechWindow {
  startSec: number;
  endSec: number;
}

export interface Envelope {
  /** Loudness in dBFS, one value per `hopSec`. */
  db: Float32Array;
  hopSec: number;
  durationSec: number;
}

const HOP = 0.02;

export function computeEnvelope(buffer: AudioBuffer): Envelope {
  const sr = buffer.sampleRate;
  const hop = Math.round(sr * HOP);
  const count = Math.floor(buffer.length / hop);
  const db = new Float32Array(count);
  const ch = buffer.getChannelData(0);
  // A gentle high-pass keeps traffic and air-conditioning rumble from counting as speech.
  const a = Math.exp((-2 * Math.PI * 140) / sr);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let j = 0; j < hop; j++) {
      const x = ch[i * hop + j];
      const y = a * (prevY + x - prevX);
      prevX = x;
      prevY = y;
      sum += y * y;
    }
    const rms = Math.sqrt(sum / hop);
    db[i] = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
  }
  return { db, hopSec: HOP, durationSec: buffer.duration };
}

function percentile(sorted: Float32Array, q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)))] ?? -100;
}

export interface SpeechOptions {
  thresholdDb: number;
  minSilenceSec: number;
}

/** Speech windows with the pauses between them removed. */
export function findSpeechWindows(env: Envelope, opts: SpeechOptions): SpeechWindow[] {
  const { db, hopSec, durationSec } = env;
  if (db.length === 0) return [];
  const sorted = Float32Array.from(db).sort();
  const loud = percentile(sorted, 0.92);
  const floor = percentile(sorted, 0.08);
  if (loud < -58) return [];
  // Sits between the room noise and the voice, so quiet and noisy recordings both work.
  const adaptive = floor + (loud - floor) * 0.36;
  const threshold = Math.max(loud - 34, Math.min(adaptive, opts.thresholdDb + 12, loud - 9));

  const minSilence = Math.max(2, Math.round(opts.minSilenceSec / hopSec));
  const lead = 0.07;
  const tail = 0.11;
  const raw: SpeechWindow[] = [];
  let start = -1;
  let lastLoud = -1;
  for (let i = 0; i <= db.length; i++) {
    const on = i < db.length && db[i] > threshold;
    if (on) {
      if (start < 0) start = i;
      lastLoud = i;
    } else if (start >= 0 && (i - lastLoud > minSilence || i === db.length)) {
      raw.push({
        startSec: Math.max(0, start * hopSec - lead),
        endSec: Math.min(durationSec, (lastLoud + 1) * hopSec + tail),
      });
      start = -1;
    }
  }

  // Padding can make neighbours touch; a cough or click on its own is not speech.
  const merged: SpeechWindow[] = [];
  for (const w of raw) {
    const prev = merged[merged.length - 1];
    if (prev && w.startSec - prev.endSec < 0.06) prev.endSec = w.endSec;
    else merged.push({ ...w });
  }
  return merged.filter((w) => w.endSec - w.startSec >= 0.34);
}

/**
 * 0..1 guess at "this clip is somebody talking". Speech rises and falls several
 * times a second; wind, music and room tone do not.
 */
export function speechScore(env: Envelope | null): number {
  if (!env || env.db.length < 50) return 0;
  const { db } = env;
  const sorted = Float32Array.from(db).sort();
  const loud = percentile(sorted, 0.92);
  const floor = percentile(sorted, 0.08);
  if (loud < -52) return 0;
  const range = Math.max(0, Math.min(1, (loud - floor - 7) / 18));

  const mid = (loud + floor) / 2;
  let crossings = 0;
  let above = false;
  let smooth = db[0];
  for (let i = 1; i < db.length; i++) {
    smooth += (db[i] - smooth) * 0.45;
    const now: boolean = above ? smooth > mid - 2 : smooth > mid + 2;
    if (now !== above) crossings++;
    above = now;
  }
  const perSec = crossings / 2 / env.durationSec;
  const rhythm = Math.max(0, Math.min(1, (perSec - 0.4) / 1.6));
  const level = Math.max(0, Math.min(1, (loud + 52) / 18));
  return range * 0.45 + rhythm * 0.4 + level * 0.15;
}

/** Quietest moment near `aroundSec`, so a split never lands in the middle of a word. */
export function quietestNear(env: Envelope, aroundSec: number, radiusSec: number): number {
  const { db, hopSec } = env;
  const from = Math.max(0, Math.round((aroundSec - radiusSec) / hopSec));
  const to = Math.min(db.length - 1, Math.round((aroundSec + radiusSec) / hopSec));
  let best = Math.round(aroundSec / hopSec);
  let bestScore = Infinity;
  for (let i = from; i <= to; i++) {
    const level = (db[Math.max(0, i - 1)] + db[i] + db[Math.min(db.length - 1, i + 1)]) / 3;
    const score = level + (Math.abs(i * hopSec - aroundSec) / radiusSec) * 6;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best * hopSec;
}

/**
 * Groups speech into pieces short enough to time accurately. The Thai models give
 * text without timestamps, so shorter pieces mean captions that stay in sync.
 */
export function groupForRecognition(
  windows: SpeechWindow[],
  env: Envelope,
  targetSec = 7,
  maxSec = 11,
): SpeechWindow[][] {
  const pieces: SpeechWindow[] = [];
  for (const w of windows) {
    let start = w.startSec;
    while (w.endSec - start > maxSec) {
      const cut = quietestNear(env, start + targetSec, 2);
      pieces.push({ startSec: start, endSec: cut });
      start = cut;
    }
    pieces.push({ startSec: start, endSec: w.endSec });
  }
  const groups: SpeechWindow[][] = [];
  let len = 0;
  for (const p of pieces) {
    const d = p.endSec - p.startSec;
    const cur = groups[groups.length - 1];
    const gap = cur ? p.startSec - cur[cur.length - 1].endSec : Infinity;
    if (cur && len + d <= maxSec && len < targetSec && gap < 1.2) {
      cur.push(p);
      len += d;
    } else {
      groups.push([p]);
      len = d;
    }
  }
  return groups;
}
