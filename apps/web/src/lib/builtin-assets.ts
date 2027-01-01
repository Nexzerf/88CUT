import type { AssetItem } from '@/types/timeline';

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

export const BUILTIN_SFX_ASSETS: BuiltinVaultAsset[] = [
  {
    id: 'builtin-sfx-whoosh',
    type: 'sfx',
    name: 'Whoosh Fast',
    filePath: '/audio/sfx/whoosh-fast.mp3',
    url: '/audio/sfx/whoosh-fast.mp3',
    durationSec: 0.42,
    tags: ['transition', 'whoosh', 'cut', 'whip-pan'],
    mood: 'energetic',
    builtin: true,
  },
  {
    id: 'builtin-sfx-swipe',
    type: 'sfx',
    name: 'Swipe Soft',
    filePath: '/audio/sfx/swipe-soft.mp3',
    url: '/audio/sfx/swipe-soft.mp3',
    durationSec: 0.28,
    tags: ['transition', 'swipe', 'broll', 'slide-up', 'wipe-left'],
    mood: 'clean',
    builtin: true,
  },
  {
    id: 'builtin-sfx-pop',
    type: 'sfx',
    name: 'Pop Bubble',
    filePath: '/audio/sfx/pop-bubble.mp3',
    url: '/audio/sfx/pop-bubble.mp3',
    durationSec: 0.14,
    tags: ['sticker', 'emoji', 'pop', 'caption'],
    mood: 'playful',
    builtin: true,
  },
  {
    id: 'builtin-sfx-ding',
    type: 'sfx',
    name: 'Ding Chime',
    filePath: '/audio/sfx/ding-chime.mp3',
    url: '/audio/sfx/ding-chime.mp3',
    durationSec: 0.55,
    tags: ['highlight', 'pill', 'tip', 'chime'],
    mood: 'bright',
    builtin: true,
  },
  {
    id: 'builtin-sfx-shutter',
    type: 'sfx',
    name: 'Camera Shutter',
    filePath: '/audio/sfx/camera-shutter.mp3',
    url: '/audio/sfx/camera-shutter.mp3',
    durationSec: 0.2,
    tags: ['flash', 'photo', 'light-leak'],
    mood: 'crisp',
    builtin: true,
  },
  {
    id: 'builtin-sfx-riser',
    type: 'sfx',
    name: 'Hook Riser + Hit',
    filePath: '/audio/sfx/riser-hook.mp3',
    url: '/audio/sfx/riser-hook.mp3',
    durationSec: 0.85,
    tags: ['hook', 'intro', 'riser'],
    mood: 'dramatic',
    builtin: true,
  },
  {
    id: 'builtin-sfx-impact',
    type: 'sfx',
    name: 'Sub Impact',
    filePath: '/audio/sfx/impact-sub.mp3',
    url: '/audio/sfx/impact-sub.mp3',
    durationSec: 0.36,
    tags: ['zoom-blur', 'glitch', 'punch', 'impact'],
    mood: 'bold',
    builtin: true,
  },
  {
    id: 'builtin-sfx-outro',
    type: 'sfx',
    name: 'Outro Sparkle',
    filePath: '/audio/sfx/outro-sparkle.mp3',
    url: '/audio/sfx/outro-sparkle.mp3',
    durationSec: 1.1,
    tags: ['outro', 'logo', 'ending'],
    mood: 'warm',
    builtin: true,
  },
];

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

export function pickBuiltinSfxByTag(tag: string): BuiltinVaultAsset {
  return (
    BUILTIN_SFX_ASSETS.find((a) => a.tags.includes(tag)) ?? BUILTIN_SFX_ASSETS[0]
  );
}
