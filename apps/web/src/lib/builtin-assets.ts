import type { AssetItem } from '@/types/timeline';
import PACK_JSON from './sfx-pack.json';

export interface BuiltinVaultAsset extends AssetItem {
  url: string;
  builtin: true;
}

function makeBeatGrid(bpm: number, durationSec: number): number[] {
  const step = 60 / bpm;
  const beats: number[] = [];
  for (let t = 0; t < durationSec; t += step) {
    beats.push(Number(t.toFixed(3)));
  }
  return beats;
}

export const SFX_CATEGORIES: Record<string, string> = {
  numdays: 'NUMDAYS',
  whoosh: 'วูช · เปลี่ยนฉาก',
  pop: 'ป๊อป · คลิก',
  right: 'ถูก · ผิด · ติ๊ง',
  hit: 'กระแทก · ตบมุก',
  funny: 'ตลก · เสียงคน',
  drama: 'ลุ้น · ดราม่า',
  game: 'เกม · มีม',
  glitch: 'กลิตช์',
};

interface PackSound {
  id: number;
  name: string;
  sec: number;
  /** Loudest moment; it should land on the cut or the word. */
  hit: number;
  /** Loudness of the loud part, in dBFS. */
  db: number;
  cat: string;
}

const PACK = PACK_JSON as PackSound[];

/** The team's own sound-effect pack (every file of it). */
export const BUILTIN_SFX_ASSETS: BuiltinVaultAsset[] = PACK.map((s) => {
  const url = `/audio/sfx/pack/${String(s.id).padStart(3, '0')}.mp3`;
  return {
    id: `sfx-pack-${s.id}`,
    type: 'sfx',
    name: s.name,
    filePath: url,
    url,
    durationSec: s.sec,
    tags: [s.cat],
    builtin: true,
  };
});

/**
 * Which sound the editor uses where. The numbered ones are the sounds heard in the
 * finished CAMT clips; joke and meme sounds are only ever added by hand.
 * `level` is how loud the hit should be in the mix, in dBFS.
 */
const CUES = {
  opening: { names: ['NUMDAYS 58'], level: -15 },
  transition: { names: ['NUMDAYS 58', 'Whoosh 4', 'Whoosh 5'], level: -18 },
  zoom: { names: ['NUMDAYS 48', 'NUMDAYS 40'], level: -21 },
  chapter: { names: ['NUMDAYS 42'], level: -20 },
  text: { names: ['NUMDAYS 53'], level: -20 },
  click: { names: ['NUMDAYS 52'], level: -28 },
  broll: { names: ['NUMDAYS 37', 'Whoosh 5'], level: -21 },
  warning: { names: ['Duck'], level: -21 },
  outro: { names: ['NUMDAYS 35'], level: -19 },
} satisfies Record<string, { names: string[]; level: number }>;

export type SfxCue = keyof typeof CUES;

export interface CueSound {
  asset: BuiltinVaultAsset;
  hitSec: number;
  volume: number;
}

/** Sound for a moment in the edit; `turn` rotates through the alternatives. */
export function soundForCue(cue: SfxCue, turn = 0): CueSound {
  const { names, level } = CUES[cue];
  const at = PACK.findIndex((s) => s.name === names[turn % names.length]);
  const s = PACK[at];
  return {
    asset: BUILTIN_SFX_ASSETS[at],
    hitSec: s.hit,
    volume: Number(Math.min(1, Math.pow(10, (level - s.db) / 20)).toFixed(3)),
  };
}

export const BUILTIN_BGM_ASSETS: BuiltinVaultAsset[] = [
  {
    id: 'builtin-bgm-campus',
    type: 'bgm',
    name: 'Campus Upbeat Pop (118 BPM)',
    filePath: '/audio/bgm/campus-upbeat-118bpm.mp3',
    url: '/audio/bgm/campus-upbeat-118bpm.mp3',
    durationSec: 16.27,
    bpm: 118,
    beatTimesSec: makeBeatGrid(118, 120),
    tags: ['camt', 'upbeat', 'vlog', 'pop'],
    mood: 'upbeat',
    builtin: true,
  },
  {
    id: 'builtin-bgm-lofi',
    type: 'bgm',
    name: 'Lo-Fi Study Chill (92 BPM)',
    filePath: '/audio/bgm/lofi-chill-92bpm.mp3',
    url: '/audio/bgm/lofi-chill-92bpm.mp3',
    durationSec: 20.87,
    bpm: 92,
    beatTimesSec: makeBeatGrid(92, 120),
    tags: ['chill', 'study', 'talk', 'lofi'],
    mood: 'chill',
    builtin: true,
  },
  {
    id: 'builtin-bgm-tech',
    type: 'bgm',
    name: 'Tech Pulse Vlog (126 BPM)',
    filePath: '/audio/bgm/tech-pulse-126bpm.mp3',
    url: '/audio/bgm/tech-pulse-126bpm.mp3',
    durationSec: 15.24,
    bpm: 126,
    beatTimesSec: makeBeatGrid(126, 120),
    tags: ['tech', 'fast', 'showcase', 'modern'],
    mood: 'energetic',
    builtin: true,
  },
];

export const ALL_BUILTIN_ASSETS: BuiltinVaultAsset[] = [
  ...BUILTIN_SFX_ASSETS,
  ...BUILTIN_BGM_ASSETS,
];

const byId = new Map(PACK.map((s) => [`sfx-pack-${s.id}`, s]));

/** An even, comfortable volume for a sound the user adds by hand. */
export function handVolume(assetId: string): number {
  const s = byId.get(assetId);
  return s ? Number(Math.max(0.05, Math.min(1, Math.pow(10, (-19 - s.db) / 20))).toFixed(2)) : 0.5;
}
