import { joinThaiWords, segmentThaiWords, visibleLength } from './thai-text';

/** Turns recognised speech into the short one-line phrases the CAMT captions use. */

/** Words a new caption likes to start with. */
const STARTERS = new Set(
  ('ถ้า แต่ และ ส่วน เพราะ ให้ ตาม ทั้ง ข้อ แล้ว ซึ่ง โดย จน หรือ ลอง เรา พี่ น้องๆ ทำให้ ไม่ ไม่ต้อง ไม่จำเป็น เพื่อ เมื่อ ตอน หลังจาก ' +
    'สุดท้าย อย่า เปิด เช็ก เช็ค เลือก ใคร วันนี้ สวัสดี แค่ พวกเรา').split(' '),
);

/** Words that must not be left hanging at the end of a caption. */
const DANGLERS = new Set(
  ('ที่ ของ ใน ให้ จะ ต้อง ไม่ การ ความ เป็น กับ และ หรือ แต่ ถ้า เพราะ จาก โดย มี คือ ว่า ด้าน สาย สาขา ข้อ เพื่อ ทั้ง ตาม ส่วน ได้รับ น่า ยัง กำลัง อยาก ' +
    'แต่ละ หลาย ทุก บาง อีก ช่วย เรื่อง ตรง เฉพาะ ถึง ต่อ เหมาะ the a an of to in for and or').split(' '),
);

/** Words that open a new clause. Breaking anywhere else near them reads badly. */
const JOINTS = new Set('แต่ เพราะ ถ้า ส่วน และ แล้วก็ แต่ว่า ซึ่ง เพราะว่า'.split(' '));

/** Words that usually finish a sentence. */
const ENDERS = new Set('ยังไง ไหนดี ไหม มั้ย ครับ ค่ะ คะ นะครับ นะคะ เลย ด้วย กัน'.split(' '));

const IDEAL = 20;
const MAX = 29;

/** Splits text into phrases, choosing the breaks that read best overall. */
export function splitIntoPhrases(text: string): string[][] {
  const words = segmentThaiWords(text);
  return groupWords(words).map(([a, b]) => words.slice(a, b));
}

/**
 * Same, for words with known timing: `pauses[i]` is the silence after word i in seconds.
 * A caption may run over a short breath but never over a real stop.
 */
export function groupWords(words: string[], pauses?: number[], ideal = IDEAL, max = MAX): Array<[number, number]> {
  if (words.length === 0) return [];
  const len = words.map((w) => visibleLength(w) + (w.endsWith(' ') ? 1 : 0));
  const n = words.length;
  const cost = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(0);
  cost[0] = 0;
  for (let end = 1; end <= n; end++) {
    let chars = 0;
    for (let start = end - 1; start >= 0; start--) {
      chars += len[start];
      if (chars > max && start < end - 1) break;
      if (start < end - 1 && (pauses?.[start] ?? 0) > 0.55) break;
      const off = (chars - ideal) / ideal;
      let c = off * off * (chars < ideal ? 1.6 : 1.2) + 0.15;
      if (end < n) {
        const last = words[end - 1];
        const pause = pauses?.[end - 1] ?? 0;
        if (pause > 0.12) c -= Math.min(1.1, pause * 3);
        else if (!last.endsWith(' ')) c += 0.7;
        if (STARTERS.has(words[end].trim())) c -= 0.45;
        if (JOINTS.has(words[end].trim())) c -= 0.5;
        if (DANGLERS.has(last.trim())) c += 1.1;
        if (ENDERS.has(last.trim())) c -= 0.6;
        // A numbered point always opens its own caption.
        if (words[end].trim() === 'ข้อ' || words[end].trim() === 'อันดับ') c -= 2;
        if (/^\d/.test(words[end]) || words[end].trim() === 'ๆ') c += 0.8;
      }
      if (cost[start] + c < cost[end]) {
        cost[end] = cost[start] + c;
        from[end] = start;
      }
    }
  }
  const phrases: Array<[number, number]> = [];
  for (let end = n; end > 0; end = from[end]) phrases.unshift([from[end], end]);
  return phrases;
}

const STOPWORDS = new Set(
  ('ที่ ของ ใน ให้ จะ ต้อง ไม่ การ ความ เป็น กับ และ หรือ แต่ ถ้า เพราะ จาก โดย มี คือ ว่า ได้ ไป มา อยู่ แล้ว ก็ นี้ นั้น ครับ ค่ะ คะ นะ นะคะ นะครับ เลย ' +
    'เรา พี่ น้อง น้องๆ เขา มัน ผม หนู ฉัน คุณ ทุกคน ยังไง อะไร ไหน ไหม มั้ย ทำให้ ตาม ทั้ง ส่วน เพื่อ เมื่อ ตอน ซึ่ง เลือก ลอง อยาก ทำ ดู แบบ อย่าง เอา ใช้ ' +
    'เอ่อ อ่า อืม แบบว่า คือแบบ เยอะ มาก ขึ้น ลง ออก เข้า กัน ด้วย อีก สวัสดี วันนี้').split(' '),
);

/** Things worth colouring whenever they are said in a CAMT clip. */
export const STRONG_WORDS =
  /(camt|แคมป์|มช|cmu|เชียงใหม่|พอร์ต|portfolio|tcas|dek|สาขา|คณะ|หลักสูตร|โครงการ|ทุน|เกรด|ผลงาน|รางวัล|แข่ง|สมัคร|รับสมัคร|ฟรี|ai|เอไอ|animation|แอนิเมชัน|เกม|ซอฟต์แวร์|software|digital|ดิจิทัล|influencer|esport|อีสปอร์ต|mmit|dii|dg|se|ห้าม|อย่า|สำคัญ|แนะนำ|เทคนิค|ทริก|ทริค|อันดับ|อาชีพ|เงินเดือน|อนาคต|สุดท้าย|ที่สุด|\d)/i;

/**
 * Picks the words to colour. Like the references, the colour usually takes the
 * second half of a sentence, and plenty of captions stay plain white.
 */
export function pickHighlights(words: string[], index: number): boolean[] {
  const plain = words.map(() => false);
  if (words.length === 0) return plain;
  const score = words.map((w) => {
    const t = w.trim();
    if (STOPWORDS.has(t)) return 0;
    const l = visibleLength(t);
    return (STRONG_WORDS.test(t) ? 3 : 0) + (l >= 3 ? Math.min(2, l / 4) : 0);
  });
  const best = Math.max(...score);
  if (best < 1.4) return plain;

  const total = visibleLength(joinThaiWords(words));
  if (index % 3 === 1 && words.length >= 4 && total >= 14) {
    // Colour the tail, starting at a natural joint about half-way through.
    let pick = -1;
    let bestCost = Infinity;
    for (let i = 1; i < words.length; i++) {
      const head = visibleLength(joinThaiWords(words.slice(0, i))) / total;
      if (head < 0.28 || head > 0.68) continue;
      let c = Math.abs(head - 0.45) * 2;
      if (words[i - 1].endsWith(' ')) c -= 0.5;
      if (STARTERS.has(words[i].trim())) c -= 0.25;
      if (DANGLERS.has(words[i - 1].trim())) c += 0.6;
      if (/^(และ|หรือ|แต่|กับ)$/.test(words[i].trim())) c += 0.8;
      if (c < bestCost) {
        bestCost = c;
        pick = i;
      }
    }
    if (pick > 0) return words.map((_, i) => i >= pick);
  }
  if (best < 3 || index % 3 === 2) return plain;
  const at = score.indexOf(best);
  // Keep a short follow-on ("สาขา SE") in the same colour as its keyword.
  return words.map((_, i) => i === at || (i === at + 1 && score[i] >= 1 && !words[at].endsWith(' ')));
}

/** The few words of a caption worth showing large, or null if it has no clear core. */
export function keyPhrase(words: string[]): { from: number; text: string } | null {
  let from = 0;
  let to = words.length;
  const filler = (w: string) => /^(แต่|และ|ก็|คือ|ว่า|แล้ว|ให้|ที่|เป็น|ก็คือ|ครับ|ค่ะ|คะ|นะ|นะครับ|นะคะ|เลย|ด้วย|จะ|มี)$/.test(w.trim());
  while (from < to && filler(words[from])) from++;
  while (to > from && filler(words[to - 1])) to--;
  const size = (a: number, b: number) => visibleLength(joinThaiWords(words.slice(a, b)));
  const phraseMax = 26;
  const strong = words.findIndex((w, i) => i >= from && i < to && STRONG_WORDS.test(w));
  // Trim from the side that is further from the keyword until it can be read at a glance.
  const limit = size(from, to) <= phraseMax ? phraseMax : 20;
  while (size(from, to) > limit && to - from > 1) {
    if (strong >= 0 && strong - from > to - 1 - strong) from++;
    else if (strong >= 0 && to - 1 > strong) to--;
    else from++;
  }
  while (from < to && filler(words[from])) from++;
  while (to > from && (filler(words[to - 1]) || DANGLERS.has(words[to - 1].trim()))) to--;
  const chars = size(from, to);
  return chars >= 3 && chars <= phraseMax ? { from, text: joinThaiWords(words.slice(from, to)) } : null;
}

const NUMBER_WORDS: Record<string, number> = {
  แรก: 1, หนึ่ง: 1, สอง: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9, สิบ: 10,
};

/** Detects "ข้อ 2 …", "อันดับแรก …" and returns the number plus what follows it. */
export function parseEnumeration(text: string): { n: number; rest: string } | null {
  const m = text
    .trim()
    .match(/^(?:และ|แล้วก็|ส่วน)?\s*(?:ข้อ|อันดับ|อย่าง|ขั้นตอน|เรื่อง|สเต็ป|วิธี|แบบ)\s*(?:ที่)?\s*(\d{1,2}|แรก|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)\s*(?:คือ|ก็คือ|เลย)?\s*(.*)$/);
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]];
  return n >= 1 && n <= 20 ? { n, rest: m[2].trim() } : null;
}

/** Recognisers repeat themselves or invent text over music; such output is dropped. */
export function isPlausibleSpeech(text: string, speechSec: number): boolean {
  const t = text.replace(/\s+/g, '');
  if (visibleLength(t) < 2) return false;
  if (!/[\u0E00-\u0E7Fa-z0-9]/i.test(t)) return false;
  if (visibleLength(t) / Math.max(0.3, speechSec) > 30) return false;
  const grams = new Map<string, number>();
  const size = 6;
  for (let i = 0; i + size <= t.length; i++) {
    const g = t.slice(i, i + size);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  const unique = grams.size;
  const total = Math.max(1, t.length - size + 1);
  return total < 24 || unique / total > 0.45;
}

export function similarity(a: string, b: string): number {
  const norm = (s: string) => s.replace(/[\s\p{P}]+/gu, '').toLowerCase();
  const x = norm(a);
  const y = norm(b);
  if (x.length < 6 || y.length < 6) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) {
    const g = x.slice(i, i + 2);
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const g = y.slice(i, i + 2);
    const c = counts.get(g) ?? 0;
    if (c > 0) {
      hit++;
      counts.set(g, c - 1);
    }
  }
  return (2 * hit) / (x.length + y.length - 2);
}
