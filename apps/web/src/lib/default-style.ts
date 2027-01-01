import type { StyleBlueprint } from '@/types/timeline';

export const DEFAULT_STYLE_ID = 'style-88cut-viral-clean';
export const DEFAULT_STYLE_SLUG = '88cut-viral-clean';

export const CAMT_CMU_STYLE_ID = 'style-camt-cmu';
export const CAMT_CMU_STYLE_SLUG = 'camt-cmu';

/**
 * Calibrated directly from the user's @camtcmu Google Drive reference videos:
 * - 9:16 30fps vertical, 98-100% speech density (tight 0.22s silence cut)
 * - White text with warm CAMT Copper-Orange (#EA580C) outer stroke + CMU Royal Purple (#6D28D9) emphasis stroke
 * - Dual bundled fonts: CMU Font (2025) for Hook headlines & chapter callouts + LINE Seed Sans TH for Thai subtitles
 * - Mixed split-top (46% top-half B-Roll over talking head) & fullscreen B-Roll cutaways
 * - Warm light-leak flash / whip-pan transitions + official 1.5s CAMT CMU white end-card outro
 */
export const CAMT_CMU_STYLE_BLUEPRINT: StyleBlueprint = {
  id: CAMT_CMU_STYLE_ID,
  slug: CAMT_CMU_STYLE_SLUG,
  name: 'CAMT CMU (Ref Calibrated)',
  description:
    'Calibrated from @camtcmu refs: CMU + LINE Seed Sans TH dual fonts, white text with CAMT Orange (#EA580C) & CMU Purple (#6D28D9) stroke, split-top B-roll, orange chapter pills, light-leak flash, and CAMT end-card outro.',
  aspectRatio: '9:16',
  pacing: {
    removeSilenceThresholdDb: -34,
    minSilenceDurationSec: 0.22,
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
    preset: 'camt-brand',
    fontFamily: 'LINE Seed Sans TH',
    headlineFontFamily: 'CMU',
    fontSize: 54,
    primaryColor: '#FFFFFF',
    highlightColor: '#6D28D9',
    strokeColor: '#EA580C',
    positionYPercent: 75,
    maxWordsPerLine: 5,
  },
  brollRules: {
    enabled: true,
    minMatchScore: 0.24,
    overlayDurationSec: [1.8, 3.2],
    brollTransition: 'whip-pan',
    brollLayout: 'mixed',
  },
  transitionRules: {
    preferredTypes: ['whip-pan', 'flash', 'zoom-blur', 'slide-up', 'wipe-left', 'cross-dissolve'],
    useSfxOnTransition: true,
  },
  audioRules: {
    bgmVolumeDb: -16,
    duckedBgmVolumeDb: -26,
    sfxVolumeDb: -7,
    vocalPolishEnabled: true,
  },
  colorStyle: {
    lutAssetId: null,
    lutIntensity: 0.75,
  },
  outroEnabled: true,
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
    brollLayout: 'fullscreen',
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
  outroEnabled: false,
};

export const BUILTIN_STYLES: Array<{ blueprint: StyleBlueprint; isDefault: boolean }> = [
  { blueprint: CAMT_CMU_STYLE_BLUEPRINT, isDefault: true },
  { blueprint: DEFAULT_STYLE_BLUEPRINT, isDefault: false },
];
