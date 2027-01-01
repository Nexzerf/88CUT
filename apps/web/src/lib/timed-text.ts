import type { SpeechWindow } from './speech-analysis';
import type { SpokenToken } from './speech.worker';
import { segmentThaiWords } from './thai-text';

/** Text where every character knows when it was spoken, in seconds of the source clip. */
export interface TimedText {
  text: string;
  at: number[];
}

export interface TimedWord {
  /** As in `segmentThaiWords`: a trailing space marks a pause in the sentence. */
  text: string;
  startSec: number;
  endSec: number;
}

/** Longest stretch one syllable is assumed to fill when nothing follows it. */
const MAX_TOKEN_SEC = 0.28;

export function tokensToText(tokens: SpokenToken[], offsetSec: number): TimedText {
  let text = '';
  const at: number[] = [];
  tokens.forEach((t, i) => {
    const s = t.text.replace(/▁/g, ' ').replace(/<[^>]*>/g, '');
    const next = tokens[i + 1]?.at ?? t.at + MAX_TOKEN_SEC;
    const len = Math.min(MAX_TOKEN_SEC, Math.max(0.02, next - t.at));
    for (let c = 0; c < s.length; c++) {
      if (s[c] === ' ' && (text === '' || text.endsWith(' '))) continue;
      text += s[c];
      at.push(offsetSec + t.at + (c / s.length) * len);
    }
  });
  return { text, at };
}

export function joinTimed(parts: TimedText[]): TimedText {
  const out: TimedText = { text: '', at: [] };
  for (const p of parts) {
    if (!p.text) continue;
    if (out.text && !out.text.endsWith(' ') && !p.text.startsWith(' ')) {
      out.text += ' ';
      out.at.push(p.at[0]);
    }
    out.text += p.text;
    out.at.push(...p.at);
  }
  return out;
}

const plain = (c: string) => c.toLowerCase();

/** For each character of `target`, the matching character of `heard`, or -1. */
function alignCharacters(heard: string, target: string): Int32Array {
  const n = heard.length;
  const m = target.length;
  const a = Array.from({ length: n }, (_, i) => plain(heard[i]));
  const b = Array.from({ length: m }, (_, i) => plain(target[i]));
  const move = new Uint8Array((n + 1) * (m + 1));
  let prev = Int32Array.from({ length: m + 1 }, (_, j) => -j);
  let row = new Int32Array(m + 1);
  for (let j = 1; j <= m; j++) move[j] = 2;
  for (let i = 1; i <= n; i++) {
    row[0] = -i;
    move[i * (m + 1)] = 1;
    for (let j = 1; j <= m; j++) {
      const diag = prev[j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1);
      const up = prev[j] - 1;
      const left = row[j - 1] - 1;
      const best = Math.max(diag, up, left);
      row[j] = best;
      move[i * (m + 1) + j] = best === diag ? 0 : best === up ? 1 : 2;
    }
    [prev, row] = [row, prev];
  }
  const map = new Int32Array(m).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const step = move[i * (m + 1) + j];
    if (step === 0 && i > 0 && j > 0) {
      i--;
      j--;
      if (a[i] === b[j] && a[i] !== ' ') map[j] = i;
    } else if (step === 1 && i > 0) i--;
    else j--;
  }
  // A single matching letter between mismatches is usually chance.
  for (let k = 0; k < m; k++) {
    if (map[k] < 0) continue;
    const joined =
      (k > 0 && map[k - 1] === map[k] - 1 && map[k] > 0) || (k + 1 < m && map[k + 1] === map[k] + 1);
    if (!joined) map[k] = -1;
  }
  return map;
}

/**
 * Gives `target` (better text, or the user's own script) the times of what was heard.
 * `matched` says, per character, whether the time is real or filled in between two real ones.
 */
export function transferTimes(heard: TimedText, target: string): TimedText & { matched: boolean[] } {
  const text = target.replace(/ํา/g, 'ำ').replace(/\s+/g, ' ').trim();
  const map = alignCharacters(heard.text, text);
  const at = new Array<number>(text.length).fill(NaN);
  for (let j = 0; j < text.length; j++) if (map[j] >= 0) at[j] = heard.at[map[j]];
  const first = heard.at[0] ?? 0;
  const last = (heard.at[heard.at.length - 1] ?? 0) + 0.1;
  let j = 0;
  while (j < text.length) {
    if (!Number.isNaN(at[j])) {
      j++;
      continue;
    }
    let end = j;
    while (end < text.length && Number.isNaN(at[end])) end++;
    const from = j > 0 ? at[j - 1] : first;
    const to = end < text.length ? at[end] : last;
    const steps = end - j + (j > 0 ? 1 : 0);
    for (let k = j; k < end; k++) at[k] = from + ((k - j + (j > 0 ? 1 : 0)) / Math.max(1, steps)) * (to - from);
    j = end;
  }
  return { text, at, matched: Array.from(map, (v) => v >= 0) };
}

/** Replaces part of the text; the new characters share the time of the old ones. */
export function replaceRange(t: TimedText, from: number, to: number, insert: string): TimedText {
  const start = t.at[from];
  const end = t.at[to] ?? t.at[to - 1] + 0.1;
  const times = Array.from(insert, (_, i) => start + (i / insert.length) * (end - start));
  return { text: t.text.slice(0, from) + insert + t.text.slice(to), at: [...t.at.slice(0, from), ...times, ...t.at.slice(to)] };
}

export function toTimedWords(t: TimedText): TimedWord[] {
  const words: TimedWord[] = [];
  let at = 0;
  for (const word of segmentThaiWords(t.text)) {
    const core = word.trim();
    while (at < t.text.length && t.text[at] === ' ') at++;
    const startSec = t.at[at] ?? t.at[t.at.length - 1] ?? 0;
    at += core.length;
    const endSec = t.at[at] ?? (t.at[t.at.length - 1] ?? startSec) + 0.16;
    words.push({ text: word, startSec, endSec: Math.max(endSec, startSec + 0.04) });
  }
  return words;
}

/**
 * Pulls word edges onto the real starts and ends of the voice. The recogniser is right
 * to about a tenth of a second; the sound itself is right to a fiftieth.
 */
export function snapToVoice(words: TimedWord[], windows: SpeechWindow[], leadSec: number, tailSec: number): TimedWord[] {
  if (words.length === 0 || windows.length === 0) return words;
  const out = words.map((w) => ({ ...w }));
  const voiceStart = (w: SpeechWindow) => w.startSec + leadSec;
  const voiceEnd = (w: SpeechWindow) => w.endSec - tailSec;
  out[0].startSec = nearest(out[0].startSec, windows.map(voiceStart), 0.45);
  const last = out[out.length - 1];
  last.endSec = Math.max(last.startSec + 0.1, nearest(Math.max(last.endSec, last.startSec + 0.1), windows.map(voiceEnd), 0.8));

  for (let g = 0; g + 1 < windows.length; g++) {
    const gapStart = voiceEnd(windows[g]);
    const gapEnd = voiceStart(windows[g + 1]);
    // The word break that belongs to this pause is the one whose next word starts closest to its end.
    let best = -1;
    let bestOff = 0.38;
    for (let i = 1; i < out.length; i++) {
      const s = words[i].startSec;
      const off = s > gapEnd ? s - gapEnd : s < gapStart ? gapStart - s + 0.05 : Math.max(0, gapEnd - s) * 0.4;
      if (off < bestOff) {
        bestOff = off;
        best = i;
      }
    }
    if (best < 1) continue;
    out[best - 1].endSec = Math.max(out[best - 1].startSec + 0.06, gapStart);
    out[best].startSec = gapEnd;
    out[best].endSec = Math.max(out[best].endSec, gapEnd + 0.06);
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i].startSec < out[i - 1].startSec) out[i].startSec = out[i - 1].startSec + 0.02;
    if (out[i - 1].endSec > out[i].startSec) out[i - 1].endSec = Math.max(out[i - 1].startSec + 0.02, out[i].startSec);
    out[i].endSec = Math.max(out[i].endSec, out[i].startSec + 0.04);
  }
  return out;
}

function nearest(t: number, options: number[], within: number): number {
  let best = t;
  let off = within;
  for (const o of options) {
    if (Math.abs(o - t) < off) {
      off = Math.abs(o - t);
      best = o;
    }
  }
  return best;
}
