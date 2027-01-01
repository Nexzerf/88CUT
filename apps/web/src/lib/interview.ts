import type { Envelope } from './speech-analysis';
import { STRONG_WORDS, similarity } from './thai-phrases';
import { visibleLength } from './thai-text';
import type { TimedWord } from './timed-text';

/**
 * Street-interview clips: several people get the same question. The finished video
 * asks it once and then plays the answers, the punchiest one first.
 */

export interface Phrase {
  startSec: number;
  endSec: number;
  words: TimedWord[];
  text: string;
  dropped: boolean;
}

/** One stretch of a clip that stays together when the order changes. */
export interface Block<C> {
  clip: C;
  phrases: Phrase[];
  /** Number of the question this answers, or -1. */
  group: number;
  /** The question, when this block is the one that asks it. */
  question: Phrase[];
  score: number;
}

const QUESTION_END =
  /(ไหม|มั้ย|ไม๊|มั๊ย|หรือเปล่า|รึเปล่า|หรือยัง|รึยัง|หรือไม่|อะไร|ยังไง|อย่างไร|ทำไม|ที่ไหน|ตรงไหน|ไหน|ใคร|เท่าไหร่|เท่าไร|เมื่อไหร่|เมื่อไร|กี่\S{1,6}|เพราะอะไร)(บ้าง|ดี|กัน|ล่ะ|เอ่ย|อะ|อ่ะ|เหรอ|หรอ)?(ครับ|คะ|ค่ะ|ครับผม|จ๊ะ|นะ)*$/;
const QUESTION_START = /^(ทำไม|ถ้าให้|ถ้าเลือกได้|อะไรคือ|อะไรที่|ใครคือ|คิดว่า|คิดยังไง|รู้สึกยังไง)/;
/** A pause this long usually means the other person starts talking. */
const TURN_SEC = 0.32;
const SAME_QUESTION = 0.58;

interface Turn {
  from: number;
  to: number;
  text: string;
}

/** Runs of phrases without a real pause. A question mark word also ends a run. */
function turnsOf(phrases: Phrase[]): Turn[] {
  const turns: Turn[] = [];
  let from = 0;
  for (let i = 0; i < phrases.length; i++) {
    const next = phrases[i + 1];
    const asked = QUESTION_END.test(clean(phrases[i].text));
    if (next && next.startSec - phrases[i].endSec < TURN_SEC && !asked) continue;
    turns.push({ from, to: i, text: phrases.slice(from, i + 1).map((p) => p.text).join(' ') });
    from = i + 1;
  }
  return turns;
}

const clean = (t: string) => t.replace(/[\s?!.,]+/g, '');

function isQuestion(text: string): boolean {
  const t = clean(text);
  const len = visibleLength(t);
  if (len < 6 || len > 90) return false;
  return QUESTION_END.test(t) || (QUESTION_START.test(t) && len < 50 && /(อะไร|ยังไง|ไหน|ใคร|ไหม|มั้ย)/.test(t));
}

interface Found {
  clip: number;
  turn: Turn;
  group: number;
}

/** Groups questions that were asked more than once. */
function repeatedQuestions(clips: Phrase[][]): Found[] {
  const asked: Found[] = [];
  clips.forEach((phrases, clip) => {
    for (const turn of turnsOf(phrases)) if (isQuestion(turn.text)) asked.push({ clip, turn, group: -1 });
  });
  const leaders: Found[] = [];
  for (const q of asked) {
    const same = leaders.find((l) => similarity(l.turn.text, q.turn.text) >= SAME_QUESTION);
    if (same) q.group = same.group;
    else {
      q.group = leaders.length;
      leaders.push(q);
    }
  }
  const count = new Map<number, number>();
  asked.forEach((q) => count.set(q.group, (count.get(q.group) ?? 0) + 1));
  return asked.filter((q) => (count.get(q.group) ?? 0) >= 2);
}

const PUNCHY =
  /(ที่สุด|สุดๆ|มากๆ|จริงๆ|โคตร|ปัง|เปลี่ยน|ชีวิต|ความฝัน|กล้า|ไม่เหมือน|ที่เดียว|ครั้งแรก|อันดับ|รัก|เกลียด|กลัว|ตกใจ|เซอร์ไพรส์|สนุก|ชอบ|ล้าน|แสน|ไม่เคย|ห้าม|ต้อง|แน่นอน|เลยครับ|เลยค่ะ|เชื่อ|ภูมิใจ|อนาคต)/g;
const HEDGES = /(ไม่รู้|ไม่แน่ใจ|คิดว่านะ|ประมาณว่า|อะไรแบบนี้|ก็แบบ|น่าจะ|มั้ง|เฉยๆ|ไม่มี(?:ครับ|ค่ะ)?$)/g;

/**
 * 0..1 estimate of how well an answer grabs attention: strong words early, lively
 * voice, short and to the point, not what everybody else said.
 */
export function punchScore(phrases: Phrase[], env: Envelope | null, others: string[], fillers: Set<string>): number {
  const text = phrases.map((p) => p.text).join(' ');
  const chars = visibleLength(text.replace(/\s/g, ''));
  if (chars < 4) return 0;
  const words = phrases.flatMap((p) => p.words.map((w) => w.text.trim()));
  const sec = phrases.reduce((a, p) => a + p.endSec - p.startSec, 0);
  const hits = (t: string) => (t.match(PUNCHY)?.length ?? 0) + (STRONG_WORDS.test(t) ? 0.5 : 0) + (/\d/.test(t) ? 0.5 : 0);

  const strong = Math.min(1, (hits(text) / Math.max(1, chars / 22)) * 0.7);
  const opening = Math.min(1, hits(phrases[0].text) * 0.6 + (visibleLength(phrases[0].text) <= 18 ? 0.25 : 0));
  const length = sec < 1 ? sec * 0.5 : sec <= 9 ? 1 : Math.max(0.15, 1 - (sec - 9) / 14);
  const pace = Math.max(0, Math.min(1, (chars / Math.max(0.5, sec) - 7) / 8));
  const hesitation = Math.min(
    1,
    (words.filter((w) => fillers.has(w.toLowerCase())).length * 2 + (text.match(HEDGES)?.length ?? 0) * 2) /
      Math.max(3, words.length / 2),
  );
  const fresh = others.length === 0 ? 0.5 : 1 - Math.max(...others.map((o) => similarity(o, text)));
  return Math.max(
    0,
    0.28 * strong + 0.17 * opening + 0.17 * length + 0.12 * pace + 0.14 * liveliness(phrases, env) + 0.12 * fresh - 0.2 * hesitation,
  );
}

/** Ups and downs of the voice: a flat mumble is 0, an excited speaker is 1. */
function liveliness(phrases: Phrase[], env: Envelope | null): number {
  if (!env) return 0.5;
  const db: number[] = [];
  for (const p of phrases) {
    for (let i = Math.floor(p.startSec / env.hopSec); i < p.endSec / env.hopSec && i < env.db.length; i++) db.push(env.db[i]);
  }
  if (db.length < 20) return 0.5;
  db.sort((a, b) => a - b);
  const q = (x: number) => db[Math.floor(x * (db.length - 1))];
  // How far the loudest moments rise above ordinary speech, independent of the microphone.
  return Math.max(0, Math.min(1, (q(0.97) - q(0.6) - 3) / 7));
}

/**
 * Splits clips at repeated questions, keeps each question once and puts the best
 * answer first. Returns null when nothing was asked twice, i.e. not an interview.
 */
export function arrangeInterview<C extends { env: Envelope | null }>(
  clips: Array<{ clip: C; phrases: Phrase[] }>,
  fillers: Set<string>,
): { blocks: Block<C>[]; questions: string[]; removed: number } | null {
  const spoken = clips.map((c) => c.phrases.filter((p) => !p.dropped));
  const found = repeatedQuestions(spoken);
  if (found.length === 0) return null;

  const intro: Block<C>[] = [];
  const answers: Block<C>[] = [];
  let lastGroup = -1;
  clips.forEach(({ clip }, ci) => {
    const phrases = spoken[ci];
    const here = found.filter((q) => q.clip === ci);
    if (here.length === 0) {
      // Its question was not recorded or not recognised: an answer to the previous one.
      const list = lastGroup >= 0 ? answers : intro;
      if (phrases.length > 0) list.push({ clip, phrases, group: lastGroup, question: [], score: 0 });
      return;
    }
    here.forEach((q, k) => {
      const end = here[k + 1]?.turn.from ?? phrases.length;
      const before = k === 0 ? phrases.slice(0, q.turn.from) : [];
      const after = phrases.slice(q.turn.to + 1, end);
      answers.push({
        clip,
        phrases: [...before, ...after],
        group: q.group,
        question: phrases.slice(q.turn.from, q.turn.to + 1),
        score: 0,
      });
      lastGroup = q.group;
    });
  });

  const groups = [...new Set(answers.map((b) => b.group))];
  const blocks: Block<C>[] = [...intro];
  const questions: string[] = [];
  let removed = 0;
  for (const g of groups) {
    const mine = answers.filter((b) => b.group === g);
    const text = (b: Block<C>) => b.phrases.map((p) => p.text).join(' ');
    for (const b of mine) {
      b.score = punchScore(b.phrases, b.clip.env, mine.filter((o) => o !== b).map(text), fillers);
    }
    const real = mine.filter((b) => b.phrases.length > 0).sort((a, b) => b.score - a.score);
    const withQuestion = mine.filter((b) => b.question.length > 0);
    // Asking and answering in one take looks most natural, so prefer the best answer's own question.
    const asker = real[0]?.question.length ? real[0] : withQuestion[0];
    if (!asker) {
      blocks.push(...real);
      continue;
    }
    removed += withQuestion.length - 1;
    questions[g] = asker.question.map((p) => p.text).join(' ');
    if (asker !== real[0]) blocks.push({ ...asker, phrases: [] });
    for (const b of real) blocks.push(b === asker ? b : { ...b, question: [] });
  }
  return { blocks, questions, removed };
}
