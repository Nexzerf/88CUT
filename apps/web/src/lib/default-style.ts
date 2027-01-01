import type { StyleBlueprint } from '@/types/timeline';

export const DEFAULT_STYLE_ID = 'style-88cut-viral-clean';
export const DEFAULT_STYLE_SLUG = '88cut-viral-clean';

export const CAMT_CMU_STYLE_ID = 'style-camt-cmu';
export const CAMT_CMU_STYLE_SLUG = 'camt-cmu';

/**
 * Measured from the @camtcmu reference clips (18 finished videos, 9:16 at 30 fps):
 * - White single-line captions with a black outline around 77% of the height
 * - Keywords filled orange or purple inside a white outline with a hard black shadow
 * - Two-line orange/purple headline over the first seconds, flat orange chapter tags
 * - Tight jump cuts with punch-ins, few effects, B-roll on the top half or full screen
 * - White end card with the CAMT logo
 */
export const CAMT_CMU_STYLE_BLUEPRINT: StyleBlueprint = {
  id: CAMT_CMU_STYLE_ID,
  slug: CAMT_CMU_STYLE_SLUG,
  name: 'CAMT CMU',
  description:
    'ตัดตามคลิป @camtcmu: ซับขาวขอบดำ คำสำคัญสีส้ม/ม่วง หัวข้อ 2 บรรทัด ป้ายส้ม B-roll ครึ่งจอ และปิดท้ายด้วยโลโก้ CAMT',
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
    fontFamily: 'CMU',
    headlineFontFamily: 'CMU',
    fontSize: 50,
    primaryColor: '#FFFFFF',
    highlightColor: '#8566FF',
    strokeColor: '#FF6600',
    positionYPercent: 79,
    maxWordsPerLine: 7,
  },
  brollRules: {
    enabled: true,
    minMatchScore: 0.24,
    overlayDurationSec: [1.8, 3.2],
    brollTransition: 'whip-pan',
    brollLayout: 'mixed',
  },
  transitionRules: {
    preferredTypes: ['flash', 'zoom-blur', 'whip-pan'],
    useSfxOnTransition: true,
  },
  audioRules: {
    bgmVolumeDb: -17,
    duckedBgmVolumeDb: -25,
    sfxVolumeDb: -12,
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
    'คลิปพูดหน้ากล้องจังหวะเร็ว ซับไฮไลต์เหลืองทีละคำ พร้อมสติกเกอร์',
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
