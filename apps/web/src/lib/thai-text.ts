/** Thai text helpers shared by captions, titles, SRT and the editor UI. */

const COMBINING = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;
const THAI = /[\u0E00-\u0E7F]/;

/** Everyday compounds that dictionaries split, which would let a colour start mid-word. */
const COMPOUNDS = new Set(
  'ผลงาน นักเรียน นักศึกษา นักแข่ง กรรมการ โครงการ ความสามารถ ความสนใจ ความมั่นใจ ผลการเรียน ไม่จำเป็น ดีที่สุด รับสมัคร'.split(' '),
);

/** Number of glyph cells, ignoring Thai vowels/tone marks that stack on a consonant. */
export function visibleLength(text: string): number {
  return text.replace(COMBINING, '').trim().length;
}

/**
 * Splits into words. A space that existed in the source is kept as a trailing
 * space on the word before it, so joining never invents or loses a pause.
 */
export function segmentThaiWords(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const raw: string[] = [];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('th', { granularity: 'word' });
    for (const part of seg.segment(clean)) raw.push(part.segment);
  } else {
    raw.push(...clean.split(/(\s+)/));
  }

  const out: string[] = [];
  for (const token of raw) {
    if (!token) continue;
    if (/^\s+$/.test(token)) {
      if (out.length > 0 && !out[out.length - 1].endsWith(' ')) out[out.length - 1] += ' ';
    } else if (out.length > 0 && /^[\p{P}\p{S}ๆฯ]+$/u.test(token) && !out[out.length - 1].endsWith(' ')) {
      // Punctuation and ๆ stay attached to the word they follow.
      out[out.length - 1] += token;
    } else if (out.length > 0 && COMPOUNDS.has(out[out.length - 1] + token)) {
      out[out.length - 1] += token;
    } else {
      out.push(token);
    }
  }
  return out;
}

/** Joins words without adding spaces between Thai words, but keeps Latin readable. */
export function joinThaiWords(words: string[]): string {
  let out = '';
  for (const w of words) {
    if (!w) continue;
    if (out && !out.endsWith(' ') && !w.startsWith(' ')) {
      const prevThai = THAI.test(out[out.length - 1]);
      const nextThai = THAI.test(w[0]);
      if (!prevThai || !nextThai) {
        if (/[\p{L}\p{N}]$/u.test(out) && /^[\p{L}\p{N}#@]/u.test(w)) out += ' ';
      }
    }
    out += w;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Splits a headline into at most two balanced lines at a word boundary. */
export function splitHeadline(text: string, singleLineMax = 15): [string, string] {
  const words = segmentThaiWords(text);
  const total = visibleLength(text);
  if (words.length < 2 || total <= singleLineMax) return [text.trim(), ''];
  let best = 1;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = visibleLength(joinThaiWords(words.slice(0, i)));
    const score = Math.abs(a - total * 0.48) - (words[i - 1].endsWith(' ') ? 4 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return [joinThaiWords(words.slice(0, best)), joinThaiWords(words.slice(best))];
}
