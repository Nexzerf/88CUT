import type { StyleBlueprint } from '@/types/timeline';

export const DEFAULT_STYLE_ID = 'style-88cut-viral-clean';
export const DEFAULT_STYLE_SLUG = '88cut-viral-clean';

export const CAMT_CMU_STYLE_ID = 'style-camt-cmu';
export const CAMT_CMU_STYLE_SLUG = 'camt-cmu';

export const CAMT_CMU_STYLE_BLUEPRINT: StyleBlueprint = {
  id: CAMT_CMU_STYLE_ID,
  slug: CAMT_CMU_STYLE_SLUG,
  name: 'CAMT CMU (CMU + LINE Seed)',
  description:
    'CAMT CMU TikTok vertical preset pairing official CMU Font (headlines & pop-text) with LINE Seed Sans TH (crisp Thai subtitles), punchy jump cuts, and whip-pan B-roll cutaways.',
  aspectRatio: '9:16',
  pacing: {
    removeSilenceThresholdDb: -34,
    minSilenceDurationSec: 0.3,
    jumpCutTightness: 'tight',
    snapToBeat: true,
    autoDropRetakes: true,
  },
  cameraMotion: {
    punchInZoomScale: 1.12,
    punchInFrequency: 'high',
    enableFaceReframe: true,
  },
  captionStyle: {
    preset: 'pop-highlight',
    fontFamily: 'LINE Seed Sans TH',
    headlineFontFamily: 'CMU',
    fontSize: 54,
    primaryColor: '#FFFFFF',
    highlightColor: '#FFD60A',
    strokeColor: '#1E112A',
    positionYPercent: 74,
    maxWordsPerLine: 5,
  },
  brollRules: {
    enabled: true,
    minMatchScore: 0.24,
    overlayDurationSec: [1.8, 3.5],
    brollTransition: 'whip-pan',
  },
  transitionRules: {
    preferredTypes: ['cut', 'whip-pan', 'zoom-blur'],
    useSfxOnTransition: true,
  },
  audioRules: {
    bgmVolumeDb: -18,
    duckedBgmVolumeDb: -28,
    sfxVolumeDb: -8,
    vocalPolishEnabled: true,
  },
  colorStyle: {
    lutAssetId: null,
    lutIntensity: 0.75,
  },
};

export const DEFAULT_STYLE_BLUEPRINT: StyleBlueprint = {
  id: DEFAULT_STYLE_ID,
  slug: DEFAULT_STYLE_SLUG,
  name: '88CUT Viral Clean',
  description:
    'Tight Thai talking-head pacing with beat-snapped cuts, punch-in emphasis, semantic B-roll overlays, and crisp pop-highlight subtitles.',
  aspectRatio: '9:16',
  pacing: {
    removeSilenceThresholdDb: -34,
    minSilenceDurationSec: 0.32,
    jumpCutTightness: 'tight',
    snapToBeat: true,
    autoDropRetakes: true,
  },
  cameraMotion: {
    punchInZoomScale: 1.12,
    punchInFrequency: 'medium',
    enableFaceReframe: true,
  },
  captionStyle: {
    preset: 'pop-highlight',
    fontFamily: 'LINE Seed Sans TH',
    headlineFontFamily: 'CMU',
    fontSize: 56,
    primaryColor: '#FFFFFF',
    highlightColor: '#FFD60A',
    strokeColor: '#0A0A0C',
    positionYPercent: 74,
    maxWordsPerLine: 5,
  },
  brollRules: {
    enabled: true,
    minMatchScore: 0.24,
    overlayDurationSec: [2.0, 4.0],
    brollTransition: 'cross-dissolve',
  },
  transitionRules: {
    preferredTypes: ['cut', 'whip-pan', 'zoom-blur'],
    useSfxOnTransition: true,
  },
  audioRules: {
    bgmVolumeDb: -18,
    duckedBgmVolumeDb: -28,
    sfxVolumeDb: -8,
    vocalPolishEnabled: true,
  },
  colorStyle: {
    lutAssetId: null,
    lutIntensity: 0.75,
  },
};

export const BUILTIN_STYLES: Array<{ blueprint: StyleBlueprint; isDefault: boolean }> = [
  { blueprint: CAMT_CMU_STYLE_BLUEPRINT, isDefault: true },
  { blueprint: DEFAULT_STYLE_BLUEPRINT, isDefault: false },
];
