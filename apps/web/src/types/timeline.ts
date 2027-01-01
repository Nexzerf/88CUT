import { z } from 'zod';

export const AspectRatioSchema = z.enum(['9:16', '16:9']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const AssetTypeSchema = z.enum(['sfx', 'bgm', 'font', 'lut']);
export type AssetType = z.infer<typeof AssetTypeSchema>;

export const AssetItemSchema = z.object({
  id: z.string().min(1),
  type: AssetTypeSchema,
  name: z.string().min(1),
  filePath: z.string().min(1), // Relative path inside storage/, e.g. assets/bgm/track.mp3
  durationSec: z.number().nonnegative().optional(),
  bpm: z.number().positive().optional(),
  beatTimesSec: z.array(z.number().nonnegative()).optional(),
  tags: z.array(z.string()).default([]),
  mood: z.string().optional(),
  createdAt: z.string().optional(),
});
export type AssetItem = z.infer<typeof AssetItemSchema>;

export const TransitionTypeSchema = z.enum([
  'cut',
  'whip-pan',
  'zoom-blur',
  'flash',
  'cross-dissolve',
  'slide-up',
  'glitch',
  'wipe-left',
]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const BRollTransitionTypeSchema = TransitionTypeSchema;
export type BRollTransitionType = TransitionType;

export const BackgroundRemovalModeSchema = z.enum([
  'blur',
  'gradient-camt',
  'gradient-studio',
  'solid',
  'green-screen',
  'custom-image',
]);
export type BackgroundRemovalMode = z.infer<typeof BackgroundRemovalModeSchema>;

export const BackgroundRemovalConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: BackgroundRemovalModeSchema.default('gradient-camt'),
  blurAmount: z.number().min(2).max(36).default(14),
  solidColor: z.string().default('#141418'),
  customBgUrl: z.string().nullable().default(null),
  edgeSoftness: z.number().min(0).max(8).default(2),
});
export type BackgroundRemovalConfig = z.infer<typeof BackgroundRemovalConfigSchema>;

export const StickerAnimationSchema = z.enum([
  'pop-bounce',
  'wiggle',
  'float',
  'spin-in',
  'stamp',
]);
export type StickerAnimation = z.infer<typeof StickerAnimationSchema>;

export const StickerEventSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['emoji', 'badge']).default('emoji'),
  content: z.string().min(1),
  sublabel: z.string().optional(),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().positive(),
  xPercent: z.number().min(8).max(92).default(80),
  yPercent: z.number().min(10).max(88).default(26),
  scale: z.number().min(0.4).max(2.5).default(1.0),
  rotation: z.number().min(-45).max(45).default(0),
  animation: StickerAnimationSchema.default('pop-bounce'),
  color: z.string().optional(),
});
export type StickerEvent = z.infer<typeof StickerEventSchema>;

export const CaptionPresetSchema = z.enum([
  'camt-brand',
  'pop-highlight',
  'minimal-box',
  'bold-stroke',
  'kinetic-word',
]);
export type CaptionPreset = z.infer<typeof CaptionPresetSchema>;

export const BRollLayoutSchema = z.enum(['fullscreen', 'split-top']);
export type BRollLayout = z.infer<typeof BRollLayoutSchema>;

export const StyleBlueprintSchema = z.object({
  id: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  name: z.string().min(1),
  description: z.string().default(''),
  aspectRatio: AspectRatioSchema.default('9:16'),
  pacing: z.object({
    removeSilenceThresholdDb: z.number().min(-60).max(-10).default(-35),
    minSilenceDurationSec: z.number().min(0.1).max(3).default(0.35),
    jumpCutTightness: z.enum(['tight', 'natural', 'relaxed']).default('tight'),
    snapToBeat: z.boolean().default(true),
    autoDropRetakes: z.boolean().default(true),
  }),
  cameraMotion: z.object({
    punchInZoomScale: z.number().min(1.0).max(1.35).default(1.12),
    punchInFrequency: z.enum(['low', 'medium', 'high']).default('medium'),
    enableFaceReframe: z.boolean().default(true),
  }),
  captionStyle: z.object({
    preset: CaptionPresetSchema.default('pop-highlight'),
    fontFamily: z.string().default('LINE Seed Sans TH'),
    headlineFontFamily: z.string().default('CMU'),
    fontSize: z.number().min(20).max(120).default(56),
    primaryColor: z.string().default('#FFFFFF'),
    highlightColor: z.string().default('#FFD60A'),
    strokeColor: z.string().default('#000000'),
    positionYPercent: z.number().min(10).max(92).default(74),
    maxWordsPerLine: z.number().int().min(2).max(10).default(5),
  }),
  brollRules: z.object({
    enabled: z.boolean().default(true),
    minMatchScore: z.number().min(0).max(1).default(0.24),
    overlayDurationSec: z.tuple([z.number().min(0.5), z.number().max(15)]).default([2.0, 4.0]),
    brollTransition: BRollTransitionTypeSchema.default('cross-dissolve'),
    brollLayout: z.enum(['fullscreen', 'split-top', 'mixed']).default('fullscreen'),
  }),
  transitionRules: z.object({
    preferredTypes: z.array(TransitionTypeSchema).min(1).default(['cut', 'whip-pan', 'zoom-blur']),
    useSfxOnTransition: z.boolean().default(true),
  }),
  audioRules: z.object({
    bgmVolumeDb: z.number().min(-40).max(0).default(-18),
    duckedBgmVolumeDb: z.number().min(-50).max(-6).default(-28),
    sfxVolumeDb: z.number().min(-30).max(6).default(-8),
    vocalPolishEnabled: z.boolean().default(true),
  }),
  colorStyle: z.object({
    lutAssetId: z.string().nullable().default(null),
    lutIntensity: z.number().min(0).max(1).default(0.75),
  }),
  outroEnabled: z.boolean().default(false),
});
export type StyleBlueprint = z.infer<typeof StyleBlueprintSchema>;

export const FaceTrackKeyframeSchema = z.object({
  frame: z.number().int().nonnegative(),
  centerXPercent: z.number().min(0).max(100),
});
export type FaceTrackKeyframe = z.infer<typeof FaceTrackKeyframeSchema>;

export const TransitionInSchema = z.object({
  type: TransitionTypeSchema,
  durationFrames: z.number().int().min(0).max(45),
});
export type TransitionIn = z.infer<typeof TransitionInSchema>;

/** A camera operator's moves on one shot: where it starts, then pushes in and pulls out. */
export const CameraSchema = z.object({
  from: z.number().min(1).max(2),
  moves: z
    .array(
      z.object({
        atFrame: z.number().int().nonnegative(),
        durationFrames: z.number().int().min(1).max(240),
        toScale: z.number().min(1).max(2),
      }),
    )
    .default([]),
});
export type Camera = z.infer<typeof CameraSchema>;

/** Colour correction worked out for one clip. Values are on the 0..1 display scale. */
export const ClipGradeSchema = z.object({
  red: z.number().min(0.6).max(1.6).default(1),
  green: z.number().min(0.6).max(1.6).default(1),
  blue: z.number().min(0.6).max(1.6).default(1),
  black: z.number().min(-0.1).max(0.2).default(0),
  white: z.number().min(0.6).max(1.2).default(1),
  gamma: z.number().min(0.5).max(1.6).default(1),
  contrast: z.number().min(-0.5).max(1).default(0),
  saturation: z.number().min(0.5).max(1.6).default(1),
});
export type ClipGrade = z.infer<typeof ClipGradeSchema>;

export const ColorLookSchema = z.enum(['clean', 'warm', 'cinema']);
export type ColorLook = z.infer<typeof ColorLookSchema>;

export const ARollClipSchema = z.object({
  id: z.string().min(1),
  src: z.string().min(1),
  /** Cleaned voice that replaces the clip's own sound. Same length as the clip. */
  audioSrc: z.string().optional(),
  camera: CameraSchema.optional(),
  /** Where the speaker's face is in the source picture. */
  focus: z.object({ xPercent: z.number().min(0).max(100), yPercent: z.number().min(0).max(100) }).optional(),
  grade: ClipGradeSchema.optional(),
  sourceStartSec: z.number().nonnegative(),
  sourceEndSec: z.number().positive(),
  timelineStartFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  zoomKeyframe: z
    .object({
      fromScale: z.number().min(1.0).max(1.6),
      toScale: z.number().min(1.0).max(1.6),
    })
    .optional(),
  faceTrackKeyframes: z.array(FaceTrackKeyframeSchema).optional(),
  transitionIn: TransitionInSchema.optional(),
});
export type ARollClip = z.infer<typeof ARollClipSchema>;

export const BRollOverlaySchema = z.object({
  id: z.string().min(1),
  src: z.string().min(1),
  sourceStartSec: z.number().nonnegative(),
  sourceEndSec: z.number().positive(),
  timelineStartFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  matchReason: z.string().default(''),
  matchScore: z.number().min(0).max(1).default(0.5),
  layout: BRollLayoutSchema.default('fullscreen'),
  transitionIn: TransitionInSchema.optional(),
  grade: ClipGradeSchema.optional(),
});
export type BRollOverlay = z.infer<typeof BRollOverlaySchema>;

export const CaptionWordSchema = z.object({
  word: z.string(),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
  isHighlight: z.boolean().default(false),
  isFiller: z.boolean().default(false),
});
export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const CaptionSegmentSchema = z.object({
  id: z.string().min(1),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
  text: z.string(),
  isRetake: z.boolean().optional(),
  /** The recogniser was not sure of these words, so a person should read them. */
  unsure: z.boolean().optional(),
  words: z.array(CaptionWordSchema),
});
export type CaptionSegment = z.infer<typeof CaptionSegmentSchema>;

export const PopTextSchema = z.object({
  id: z.string().min(1),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
  text: z.string().min(1),
  animation: z.enum(['spring-pop', 'slide-up', 'stamp', 'camt-pill', 'camt-title', 'camt-note']).default('spring-pop'),
  tone: z.enum(['orange', 'purple', 'red']).optional(),
  xPercent: z.number().min(5).max(95).default(50),
  yPercent: z.number().min(10).max(90).default(28),
});
export type PopText = z.infer<typeof PopTextSchema>;

export const SfxEventSchema = z.object({
  id: z.string().min(1),
  assetId: z.string().min(1),
  src: z.string().min(1),
  startFrame: z.number().int().nonnegative(),
  volume: z.number().min(0).max(2).default(0.6),
});
export type SfxEvent = z.infer<typeof SfxEventSchema>;

/** Full-picture accents: radial speed lines, or a short black-and-white spell. */
export const FxEventSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['speed-lines', 'mono']),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
});
export type FxEvent = z.infer<typeof FxEventSchema>;

export const BgmTrackSchema = z.object({
  assetId: z.string().min(1),
  src: z.string().min(1),
  volume: z.number().min(0).max(1.5).default(0.16),
  duckedVolume: z.number().min(0).max(1).optional(),
  bpm: z.number().positive().optional(),
  beatFrames: z.array(z.number().int().nonnegative()).default([]),
  duckingWindows: z
    .array(
      z.object({
        startFrame: z.number().int().nonnegative(),
        endFrame: z.number().int().nonnegative(),
      }),
    )
    .default([]),
});
export type BgmTrack = z.infer<typeof BgmTrackSchema>;

export const HookIntroSchema = z.object({
  enabled: z.boolean(),
  sourceClipId: z.string().min(1),
  sourceClipSrc: z.string().optional(),
  sourceStartSec: z.number().nonnegative(),
  sourceEndSec: z.number().positive(),
  hookText: z.string().default(''),
  sfxAssetId: z.string().optional(),
});
export type HookIntro = z.infer<typeof HookIntroSchema>;

export const OutroCardSchema = z.object({
  enabled: z.boolean().default(false),
  durationFrames: z.number().int().min(15).max(150).default(54),
  imageSrc: z.string().default('/brand/camt-logo.png'),
});
export type OutroCard = z.infer<typeof OutroCardSchema>;

export const TimelineJSONSchema = z.object({
  meta: z.object({
    fps: z.number().int().positive().default(30),
    width: z.number().int().positive().default(1080),
    height: z.number().int().positive().default(1920),
    durationInFrames: z.number().int().positive().default(30),
    styleId: z.string().default('style-camt-cmu'),
    lutPath: z.string().nullable().optional(),
    lutIntensity: z.number().min(0).max(1).optional(),
    vocalPolish: z.boolean().default(true),
    fontBaseUrl: z.string().optional(),
    captionStyle: StyleBlueprintSchema.shape.captionStyle.optional(),
    bgRemoval: BackgroundRemovalConfigSchema.optional(),
    /** Plays the cleaned voice. Turn off to hear the original recording. */
    cleanVoice: z.boolean().optional(),
    grading: z
      .object({
        enabled: z.boolean().default(true),
        look: ColorLookSchema.default('clean'),
        intensity: z.number().min(0).max(1).default(1),
      })
      .optional(),
  }),
  hookIntro: HookIntroSchema.nullable().default(null),
  outroCard: OutroCardSchema.nullable().optional().default(null),
  aRollClips: z.array(ARollClipSchema).default([]),
  bRollOverlays: z.array(BRollOverlaySchema).default([]),
  captions: z.array(CaptionSegmentSchema).default([]),
  popTexts: z.array(PopTextSchema).default([]),
  stickers: z.array(StickerEventSchema).optional().default([]),
  sfxEvents: z.array(SfxEventSchema).default([]),
  fxEvents: z.array(FxEventSchema).default([]),
  bgmTrack: BgmTrackSchema.nullable().default(null),
});
export type TimelineJSON = z.infer<typeof TimelineJSONSchema>;

export const ProjectMediaItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  filePath: z.string().min(1), // Relative to storage/ or idb://<id>
  mediaUrl: z.string().optional(), // Browser blob: URL or /api/media/... URL
  role: z.enum(['a-roll', 'b-roll', 'unclassified']).default('unclassified'),
  durationSec: z.number().nonnegative().default(0),
  width: z.number().int().nonnegative().default(1920),
  height: z.number().int().nonnegative().default(1080),
  fps: z.number().positive().default(30),
  hasAudio: z.boolean().default(true),
  speechRatio: z.number().min(0).max(1).optional(),
  faceRatio: z.number().min(0).max(1).optional(),
  sizeBytes: z.number().int().nonnegative().default(0),
  // True while the role was guessed by the editor rather than picked by the user.
  autoRole: z.boolean().optional(),
});
export type ProjectMediaItem = z.infer<typeof ProjectMediaItemSchema>;

export const ProjectStatusSchema = z.enum([
  'draft',
  'analyzing',
  'ready',
  'awaiting_review',
  'rendering',
  'completed',
  'failed',
]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const ProjectRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  styleId: z.string(),
  aspectRatio: AspectRatioSchema,
  // Optional headline shown over the opening seconds; blank = taken from the speech.
  headline: z.string().optional(),
  media: z.array(ProjectMediaItemSchema),
  timeline: TimelineJSONSchema.nullable(),
  status: ProjectStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectRecord = z.infer<typeof ProjectRecordSchema>;

export const AutomationModeSchema = z.enum(['full_auto', 'draft_only']);
export type AutomationMode = z.infer<typeof AutomationModeSchema>;

export const BatchJobStatusSchema = z.enum([
  'queued',
  'processing',
  'awaiting_review',
  'rendering',
  'uploading',
  'completed',
  'failed',
  'cancelled',
]);
export type BatchJobStatus = z.infer<typeof BatchJobStatusSchema>;

export const BatchJobRecordSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  styleId: z.string(),
  sourcePath: z.string(),
  automationMode: AutomationModeSchema,
  status: BatchJobStatusSchema,
  stage: z.string(),
  progress: z.number().min(0).max(100),
  retryCount: z.number().int().nonnegative(),
  maxRetries: z.number().int().positive(),
  errorMessage: z.string().nullable(),
  outputMp4Path: z.string().nullable(),
  outputSrtPath: z.string().nullable(),
  driveUrl: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BatchJobRecord = z.infer<typeof BatchJobRecordSchema>;

export const AsrEngineSchema = z.enum([
  'auto',
  'typhoon-edge',
  'openthaigpt-2.1',
  'whisper-th-fast',
  'thonburian-whisper',
  'faster-whisper',
  'sherpa-onnx-zipformer',
]);
export type AsrEngine = z.infer<typeof AsrEngineSchema>;

export const AiProviderModeSchema = z.enum(['offline', 'hybrid-free']);
export type AiProviderMode = z.infer<typeof AiProviderModeSchema>;

export const AppSettingsSchema = z.object({
  asrEngine: AsrEngineSchema.default('auto'),
  aiProviderMode: AiProviderModeSchema.default('offline'),
  geminiApiKey: z.string().default(''),
  geminiModel: z.string().default('gemini-2.5-flash'),
  ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
  ollamaModel: z.string().default('qwen2.5:7b'),
  driveAutoUpload: z.boolean().default(false),
  googleClientId: z.string().default(''),
  googleClientSecret: z.string().default(''),
  googleRefreshToken: z.string().default(''),
  googleDriveFolderId: z.string().default(''),
  watchFolderEnabled: z.boolean().default(true),
  queuePaused: z.boolean().default(false),
  automationMode: AutomationModeSchema.default('draft_only'),
  webhookUrl: z.string().default(''),
  thaiFillers: z
    .array(z.string())
    .default(['เอ่อ', 'อ่า', 'อืม', 'แบบว่า', 'คือแบบ', 'เอ้อ', 'อื้อ']),
  /** Lines of "what it sounds like = how to write it". Empty = the built-in CAMT list. */
  glossary: z.array(z.string()).optional(),
  /** Automatic finishing steps of the web editor. */
  cleanVoice: z.boolean().default(true),
  colorGrade: z.boolean().default(true),
  groupInterviews: z.boolean().default(true),
  /** Pressing "ส่งงาน" also puts the finished clip on the user's Google Drive. */
  sendToDrive: z.boolean().default(true),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export function createEmptyTimeline(
  aspectRatio: AspectRatio = '9:16',
  styleId = 'style-camt-cmu',
): TimelineJSON {
  const isVertical = aspectRatio === '9:16';
  return {
    meta: {
      fps: 30,
      width: isVertical ? 1080 : 1920,
      height: isVertical ? 1920 : 1080,
      durationInFrames: 150,
      styleId,
      lutPath: null,
      lutIntensity: 0.75,
      vocalPolish: true,
      bgRemoval: {
        enabled: false,
        mode: 'gradient-camt',
        blurAmount: 14,
        solidColor: '#141418',
        customBgUrl: null,
        edgeSoftness: 2,
      },
    },
    hookIntro: null,
    outroCard: null,
    aRollClips: [],
    bRollOverlays: [],
    captions: [],
    popTexts: [],
    stickers: [],
    sfxEvents: [],
    fxEvents: [],
    bgmTrack: null,
  };
}
