import type { Phrase } from './interview';
import type { SpeechWindow } from './speech-analysis';
import { groupWords, similarity } from './thai-phrases';
import { joinThaiWords, visibleLength } from './thai-text';
import { applyGlossary, polishWords } from './thai-correct';
import { snapToVoice, toTimedWords, transferTimes, type TimedText, type TimedWord } from './timed-text';

/** From recognised characters with times to captions, and deciding which parts to cut. */

/** Padding that `findSpeechWindows` puts around the voice. */
const LEAD_SEC = 0.07;
const TAIL_SEC = 0.11;

/** Spreads text evenly over the speech. Only used when nothing could be recognised. */
export function spreadText(text: string, windows: SpeechWindow[]): TimedText {
  const clean = text.replace(/\s+/g, ' ').trim();
  const total = windows.reduce((a, w) => a + w.endSec - w.startSec, 0);
  const at = Array.from(clean, (_, i) => {
    let left = (i / clean.length) * total;
    for (const w of windows) {
      const d = w.endSec - w.startSec;
      if (left <= d) return w.startSec + left;
      left -= d;
    }
    return windows[windows.length - 1]?.endSec ?? 0;
  });
  return { text: clean, at };
}

/** Beyond this the alignment table would need more memory than a phone has to spare. */
const MAX_ALIGN = 40_000_000;
const CLIP_STRIDE = 100_000;

/**
 * Gives every clip its part of the user's script, by matching the script against
 * what was heard, and times it by the recognised speech.
 */
export function scriptForClips(script: string, heard: TimedText[], windows: SpeechWindow[][]): TimedText[] {
  const all: TimedText = { text: '', at: [] };
  heard.forEach((h, i) => {
    all.text += h.text;
    all.at.push(...h.at.map((t) => i * CLIP_STRIDE + t));
  });
  const clean = script.replace(/ํา/g, 'ำ').replace(/\s+/g, ' ').trim();
  const aligned = all.text.length > 4 && all.text.length * clean.length < MAX_ALIGN ? transferTimes(all, clean) : null;
  const share = aligned ? aligned.matched.filter(Boolean).length / clean.length : 0;

  const cuts: number[] = [0];
  if (aligned && share > 0.3) {
    for (let c = 1; c < heard.length; c++) {
      let last = cuts[c - 1];
      let first = clean.length;
      for (let i = 0; i < clean.length; i++) {
        if (!aligned.matched[i]) continue;
        if (aligned.at[i] < c * CLIP_STRIDE) last = i + 1;
        else {
          first = i;
          break;
        }
      }
      // Hand over at a space between the two clips, where a sentence ends.
      const gap = clean.indexOf(' ', last);
      cuts.push(Math.max(last, gap >= 0 && gap <= first ? gap : first));
    }
  } else {
    const sec = windows.map((ws) => ws.reduce((a, w) => a + w.endSec - w.startSec, 0));
    const sum = sec.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    for (let c = 1; c < heard.length; c++) {
      acc += sec[c - 1];
      const aim = Math.round((acc / sum) * clean.length);
      const gap = clean.indexOf(' ', aim);
      cuts.push(gap >= 0 && gap - aim < 40 ? gap : aim);
    }
  }
  cuts.push(clean.length);

  return heard.map((h, c) => {
    const part = clean.slice(cuts[c], cuts[c + 1]).trim();
    if (!part) return { text: '', at: [] };
    return h.text.length > 4 && share > 0.3 && h.text.length * part.length < MAX_ALIGN
      ? transferTimes(h, part)
      : spreadText(part, windows[c]);
  });
}

export interface Transcript {
  phrases: Phrase[];
  /** Hesitations that stand on their own and can be cut out of the picture. */
  fillerCuts: SpeechWindow[];
}

export function buildTranscript(
  heard: TimedText,
  windows: SpeechWindow[],
  opts: { glossary: string[]; fillers: Set<string>; isScript: boolean },
): Transcript {
  const fixed = opts.isScript ? heard : applyGlossary(heard, opts.glossary);
  const all = snapToVoice(opts.isScript ? toTimedWords(fixed) : polishWords(toTimedWords(fixed)), windows, LEAD_SEC, TAIL_SEC);
  const { words, fillerCuts } = opts.isScript ? { words: all, fillerCuts: [] } : removeFillers(all, opts.fillers);
  const pauses = words.map((w, i) => (i + 1 < words.length ? words[i + 1].startSec - w.endSec : 0));
  const phrases = groupWords(words.map((w) => w.text), pauses).map(([a, b]): Phrase => {
    const part = words.slice(a, b);
    return {
      words: part,
      text: joinThaiWords(part.map((w) => w.text)),
      startSec: part[0].startSec,
      endSec: part[part.length - 1].endSec,
      dropped: false,
    };
  });
  return { phrases, fillerCuts };
}

function removeFillers(words: TimedWord[], fillers: Set<string>): { words: TimedWord[]; fillerCuts: SpeechWindow[] } {
  const kept: TimedWord[] = [];
  const fillerCuts: SpeechWindow[] = [];
  for (let i = 0; i < words.length; ) {
    let run = 0;
    for (let n = 3; n >= 1 && run === 0; n--) {
      const joined = words.slice(i, i + n).map((w) => w.text.trim()).join('').toLowerCase().replace(/ๆ$/, '');
      if (i + n <= words.length && fillers.has(joined)) run = n;
    }
    if (run === 0) {
      kept.push(words[i++]);
      continue;
    }
    const first = words[i];
    const last = words[i + run - 1];
    const before = first.startSec - (words[i - 1]?.endSec ?? -1);
    const after = (words[i + run]?.startSec ?? Infinity) - last.endSec;
    // Glued to its neighbours it stays in the sound, or the cut would clip a word.
    if (last.endSec - first.startSec > 0.1 && (before > 0.08 || after > 0.08)) {
      fillerCuts.push({
        startSec: first.startSec - Math.min(0.06, Math.max(0, before / 2)),
        endSec: last.endSec + Math.min(0.06, Math.max(0, after / 2)),
      });
    }
    i += run;
  }
  return { words: kept, fillerCuts };
}

/** Keeps the last try of a line that was said again, and drops the earlier ones. */
export function markRetakes(phrases: Phrase[]): number {
  let dropped = 0;
  for (let i = 0; i < phrases.length; i++) {
    if (phrases[i].dropped) continue;
    const text = phrases[i].text.replace(/\s/g, '');
    for (let j = i + 1; j < phrases.length && phrases[j].startSec - phrases[i].endSec < 12; j++) {
      const again = phrases[j].text.replace(/\s/g, '');
      // A false start is the beginning of the next try: "เกรดดี… เกรดดี มีรางวัล".
      const falseStart = j === i + 1 && visibleLength(text) >= 5 && again.length > text.length && again.startsWith(text);
      if (!falseStart && similarity(text, again) < 0.8) continue;
      // Everything between the two tries belongs to the abandoned one.
      for (let k = i; k < j; k++) {
        if (!phrases[k].dropped) dropped++;
        phrases[k].dropped = true;
      }
      break;
    }
  }
  return dropped;
}
