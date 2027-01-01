import { replaceRange, type TimedText, type TimedWord } from './timed-text';

/**
 * Repairs what Thai recognisers predictably get wrong: names of the faculty and its
 * programmes, English loan words, repeated words, and long numbers read aloud.
 */

/** "what it sounds like = how to write it", editable in Settings. */
export const DEFAULT_GLOSSARY = [
  'แคมป์ = CAMT',
  'แชมป์ = CAMT',
  'แค้มป์ = CAMT',
  'พอร์ตโฟลิโอ = Portfolio',
  'พอร์ต Folio = Portfolio',
  'อินฟลูเอนเซอร์ = Influencer',
  'อีสปอร์ต = E-sport',
  'กิฟต์เต็ด = Gifted',
  'พอฟิโร่ = Portfolio',
  'กิฟเซ็ต = Gifted',
  'กิตเตอร์สคูล = Gifted School',
  'กิฟเตอร์สคูล = Gifted School',
  'ด้านไทยที = ด้าน IT',
  'กิฟเซสคู = Gifted School',
  'ทีแคส = TCAS',
  'ซีเอ็มยู = CMU',
  'ดีไอไอ = DII',
  'เอ็มเอ็มไอที = MMIT',
  'ไอที = IT',
  'เอไอ = AI',
  'คิวอาร์โค้ด = QR Code',
  'พีดีเอฟ = PDF',
  'เอสโอพี = SOP',
];

interface Entry {
  heard: string;
  write: string;
  loose: boolean;
}

function parseGlossary(lines: string[]): Entry[] {
  return lines
    .map((l) => l.split('=').map((x) => x.trim()))
    .filter((p) => p.length === 2 && p[0] && p[1])
    .map(([heard, write]) => ({ heard: heard.toLowerCase(), write, loose: /^[ก-๙]+$/.test(heard) && heard.length >= 8 }))
    .sort((a, b) => b.heard.length - a.heard.length);
}

const COMBINING = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;
/** Vowels written before their consonant; a word can never end with one. */
const LEADING = /[เแโใไ]/;

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    prev = row;
  }
  return prev[b.length];
}

/** Best stretch of `text` that sounds like `heard`, allowing about a third to be wrong. */
function findLoose(text: string, heard: string, from: number): [number, number] | null {
  let best: [number, number] | null = null;
  let bestCost = heard.length * 0.34;
  for (let i = from; i < text.length; i++) {
    // The first consonant must agree; that keeps ordinary words from being swallowed.
    if (text[i] !== heard[0]) continue;
    for (let len = heard.length - 3; len <= heard.length + 3 && i + len <= text.length; len++) {
      const next = text[i + len];
      if (next && COMBINING.test(next)) continue;
      const piece = text.slice(i, i + len);
      if (piece.includes(' ') || LEADING.test(piece[piece.length - 1])) continue;
      const cost = editDistance(piece, heard);
      if (cost < bestCost) {
        bestCost = cost;
        best = [i, i + len];
      }
    }
  }
  return best;
}

export function applyGlossary(input: TimedText, lines: string[]): TimedText {
  let t: TimedText = { text: input.text.replace(/ํา/g, 'ำ'), at: input.at };
  if (t.text.length !== input.text.length) t = input;
  for (const e of parseGlossary(lines)) {
    for (let from = 0; from < t.text.length; ) {
      const lower = t.text.toLowerCase();
      let hit: [number, number] | null = null;
      const i = lower.indexOf(e.heard, from);
      if (i >= 0) {
        const before = lower[i - 1] ?? ' ';
        const after = lower[i + e.heard.length] ?? ' ';
        const latin = /^[a-z0-9]/.test(e.heard);
        const whole = !COMBINING.test(after) && (!latin || (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)));
        if (!whole) {
          from = i + 1;
          continue;
        }
        hit = [i, i + e.heard.length];
      } else if (e.loose) hit = findLoose(lower, e.heard, from);
      if (!hit) break;
      // Latin words need air around them inside Thai text.
      const pre = t.text[hit[0] - 1];
      const post = t.text[hit[1]];
      const write = /^[a-z0-9]/i.test(e.write)
        ? `${pre && pre !== ' ' ? ' ' : ''}${e.write}${post && post !== ' ' ? ' ' : ''}`
        : e.write;
      t = replaceRange(t, hit[0], hit[1], write);
      from = hit[0] + write.length;
    }
  }
  // "รอบ Portfolio" is said in most clips and misheard in most ways ("คอร์ดวิดีโอ", "คอบเฟดิโอ").
  if (lines.some((l) => /=\s*portfolio\s*$/i.test(l))) {
    const m = /รอบ((?:คอ|พอ|ฟอ|คลอ)[ก-๙]{2,11}?(?:โอ|โร))(?![ก-๙]*[ัิีึืุู็่้๊๋์])?/.exec(t.text);
    if (m) t = replaceRange(t, m.index + 3, m.index + 3 + m[1].length, ' Portfolio ');
  }
  return t;
}

/** Words that stumble rather than repeat for emphasis: "แต่แต่เช็คให้ดี". */
const STUTTER = new Set('แต่ ที่ ก็ และ ว่า คือ ของ ให้ จะ ใน เรา มัน กับ หรือ ถ้า แล้ว'.split(' '));

const DIGITS: Record<string, number> = {
  ศูนย์: 0, หนึ่ง: 1, เอ็ด: 1, สอง: 2, ยี่: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9,
};
const UNITS: Record<string, number> = { สิบ: 10, ร้อย: 100, พัน: 1000, หมื่น: 10000, แสน: 100000, ล้าน: 1000000 };
const NUMBER = /^(?:ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น|แสน|ล้าน)+$/;
const PART = /ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น|แสน|ล้าน/g;

function readNumber(spoken: string): string | null {
  const parts = spoken.match(PART) ?? [];
  // "สองศูนย์สองหก" is a year read digit by digit.
  if (parts.length >= 3 && parts.every((p) => p in DIGITS)) return parts.map((p) => DIGITS[p]).join('');
  if (!parts.some((p) => p in UNITS)) return null;
  let total = 0;
  let digit: number | null = null;
  for (const p of parts) {
    if (p in DIGITS) {
      if (digit !== null) return null;
      digit = DIGITS[p];
    } else {
      total += (digit ?? 1) * UNITS[p];
      digit = null;
    }
  }
  total += digit ?? 0;
  // Small numbers read better as words, and "สิบ" is often part of an idiom.
  return total > 10 ? String(total) : null;
}

export function polishWords(input: TimedWord[]): TimedWord[] {
  const words: TimedWord[] = [];
  for (let i = 0; i < input.length; i++) {
    const w = input[i];
    const core = w.text.trim();
    if (NUMBER.test(core)) {
      let j = i;
      let spoken = '';
      while (j < input.length && NUMBER.test(input[j].text.trim())) spoken += input[j++].text.trim();
      const n = readNumber(spoken);
      if (n) {
        const last = input[j - 1];
        words.push({ text: last.text.endsWith(' ') ? `${n} ` : n, startSec: w.startSec, endSec: last.endSec });
        i = j - 1;
        continue;
      }
    }
    const prev = words[words.length - 1];
    const prevCore = prev?.text.trim();
    if (prev && /^[ก-๙]{2,}$/.test(core) && !NUMBER.test(core) && (prevCore === core || prevCore === `${core}ๆ`)) {
      prev.endSec = w.endSec;
      prev.text = `${STUTTER.has(core) ? core : `${core}ๆ`}${w.text.endsWith(' ') ? ' ' : ''}`;
      continue;
    }
    words.push({ ...w });
  }
  return words;
}
