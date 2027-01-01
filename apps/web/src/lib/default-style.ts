import type { StyleBlueprint } from '@/types/timeline';

export const DEFAULT_STYLE_ID = 'style-88cut-viral-clean';
export const DEFAULT_STYLE_SLUG = '88cut-viral-clean';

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
    fontFamily: 'IBM Plex Sans Thai',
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
