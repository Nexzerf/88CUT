import { z } from 'zod';
import {
  buildDirectorPrompt,
  generateStructuredJson,
  type DirectorCreativePlan,
  type ResolvedAiProvider,
} from './ai-provider';
import {
  generateId,
  getDefaultStyle,
  getProjectById,
  getSettings,
  getStyleById,
  listAssets,
  updateProject,
} from './db';
import { probeMediaFile } from './ffprobe';
import { resolveStoragePath, toMediaApiUrl } from './paths';
import {
  workerAnalyzeBRoll,
  workerDetectSilence,
  workerFaceTrack,
  workerTranscribe,
  type WorkerAsrSegment,
} from './worker-client';
import {
  TimelineJSONSchema,
  type ARollClip,
  type AssetItem,
  type BRollOverlay,
  type BgmTrack,
  type CaptionSegment,
  type HookIntro,
  type PopText,
  type ProjectMediaItem,
  type ProjectRecord,
  type SfxEvent,
  type StyleBlueprint,
  type TimelineJSON,
} from '@/types/timeline';

export type AutoEditProgressCallback = (event: {
  stage: string;
  progress: number;
  detail?: string;
}) => void;

const DirectorPlanSchema = z.object({
  hookSegmentIndex: z.number().int().nonnegative().optional(),
  hookText: z.string().optional(),
  highlightWords: z.array(z.string()).default([]),
  popTexts: z
    .array(
      z.object({
        segmentIndex: z.number().int().nonnegative(),
        text: z.string().min(1),
        animation: z.enum(['spring-pop', 'slide-up', 'stamp']).default('spring-pop'),
      }),
    )
    .default([]),
  preferredBgmAssetId: z.string().nullable().optional(),
  transitionSfxAssetId: z.string().nullable().optional(),
});

function dbToLinear(db: number): number {
  return Math.max(0.01, Math.min(1.5, Math.pow(10, db / 20)));
}

function snapFrameToBeat(frame: number, beatFrames: number[], maxDriftFrames = 6): number {
  if (beatFrames.length === 0) return frame;
  let nearest = frame;
  let bestDist = maxDriftFrames + 1;
  for (const bf of beatFrames) {
    const dist = Math.abs(bf - frame);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = bf;
    }
  }
  return bestDist <= maxDriftFrames ? nearest : frame;
}

interface CutSegment {
  clip: ProjectMediaItem;
  sourceStartSec: number;
  sourceEndSec: number;
  timelineStartFrame: number;
  durationInFrames: number;
  asrSegment?: WorkerAsrSegment;
}

export async function runAutoEditPipeline(
  projectId: string,
  onProgress?: AutoEditProgressCallback,
): Promise<{
  project: ProjectRecord;
  timeline: TimelineJSON;
  provider: ResolvedAiProvider;
  warnings: string[];
}> {
  const emit = (stage: string, progress: number, detail?: string) => {
    onProgress?.({ stage, progress, detail });
  };

  const project = getProjectById(projectId);
  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }
  if (project.media.length === 0) {
    throw new Error('No media clips uploaded to project yet.');
  }

  const style: StyleBlueprint = getStyleById(project.styleId) ?? getDefaultStyle();
  const settings = getSettings();
  const warnings: string[] = [];
  const fps = 30;

  updateProject(projectId, { status: 'analyzing' });

  try {
    // Stage 1: Ingesting Media
    emit('Ingesting Media', 10, `Inspecting ${project.media.length} clip(s)`);
    const refreshedMedia: ProjectMediaItem[] = [];
    for (const item of project.media) {
      const absPath = resolveStoragePath(item.filePath);
      const probe = await probeMediaFile(absPath);
      refreshedMedia.push({
        ...item,
        durationSec: probe.durationSec > 0 ? probe.durationSec : Math.max(1, item.durationSec),
        width: probe.width || item.width,
        height: probe.height || item.height,
        fps: probe.fps || item.fps,
        hasAudio: probe.hasAudio,
      });
    }

    // Stage 2: Initial A-Roll / B-Roll classification via Python worker
    emit('Ingesting Media', 20, 'Classifying A-Roll and B-Roll clips');
    let workingMedia = [...refreshedMedia];
    try {
      const clsRes = await workerAnalyzeBRoll({
        clips: workingMedia.map((m) => ({
          id: m.id,
          file_path: resolveStoragePath(m.filePath),
          hint_role: m.role === 'unclassified' ? undefined : m.role,
        })),
        transcriptChunks: [],
        minMatchScore: style.brollRules.minMatchScore,
      });
      warnings.push(...clsRes.warnings);
      const clsMap = new Map(clsRes.classifications.map((c) => [c.id, c]));
      workingMedia = workingMedia.map((m) => {
        const found = clsMap.get(m.id);
        if (!found) return m;
        return {
          ...m,
          role: m.role === 'unclassified' ? found.role : m.role,
          faceRatio: found.face_ratio,
          speechRatio: found.speech_ratio,
        };
      });
    } catch (err) {
      warnings.push(
        `Clip classifier offline (${err instanceof Error ? err.message : 'worker unreachable'}); using audio heuristic.`,
      );
      workingMedia = workingMedia.map((m, idx) => ({
        ...m,
        role:
          m.role !== 'unclassified'
            ? m.role
            : m.hasAudio && idx === 0
              ? 'a-roll'
              : m.hasAudio
                ? 'a-roll'
                : 'b-roll',
      }));
    }

    // Guarantee at least one A-Roll clip
    let aRollMedia = workingMedia.filter((m) => m.role === 'a-roll');
    let bRollMedia = workingMedia.filter((m) => m.role === 'b-roll');
    if (aRollMedia.length === 0) {
      aRollMedia = [workingMedia[0]];
      bRollMedia = workingMedia.slice(1);
      workingMedia[0] = { ...workingMedia[0], role: 'a-roll' };
    }

    // Stage 3: Thai Offline ASR on A-Roll clips
    emit('Thai Offline ASR', 36, `Transcribing with ${settings.asrEngine}`);
    const asrByClip = new Map<string, WorkerAsrSegment[]>();
    for (const clip of aRollMedia) {
      const absPath = resolveStoragePath(clip.filePath);
      try {
        const asrRes = await workerTranscribe({
          filePath: absPath,
          engine: settings.asrEngine === 'auto' ? 'thonburian-whisper' : settings.asrEngine,
          language: 'th',
          fillers: settings.thaiFillers,
          detectRetakes: style.pacing.autoDropRetakes,
        });
        warnings.push(...asrRes.warnings);
        asrByClip.set(clip.id, asrRes.segments);
      } catch (err) {
        warnings.push(
          `Offline ASR unavailable for ${clip.name} (${err instanceof Error ? err.message : 'worker offline'}); using silence segments.`,
        );
        asrByClip.set(clip.id, []);
      }
    }

    // Stage 4: Detecting Retakes & Fillers + Tightening Silence Cuts
    emit('Detecting Retakes & Fillers', 52, 'Removing silences and keeping clean final takes');
    const padSec =
      style.pacing.jumpCutTightness === 'tight'
        ? 0.06
        : style.pacing.jumpCutTightness === 'natural'
          ? 0.14
          : 0.24;

    const cutSegments: CutSegment[] = [];
    let cursorFrame = 0;

    for (const clip of aRollMedia) {
      const clipDur = Math.max(0.5, clip.durationSec);
      const rawAsr = asrByClip.get(clip.id) ?? [];
      const keptAsr = style.pacing.autoDropRetakes
        ? rawAsr.filter((s) => !s.is_retake)
        : rawAsr;

      if (keptAsr.length > 0) {
        for (const seg of keptAsr) {
          const sStart = Math.max(0, seg.start_sec - padSec);
          const sEnd = Math.min(clipDur, seg.end_sec + padSec);
          if (sEnd - sStart < 0.2) continue;
          const durFrames = Math.max(8, Math.round((sEnd - sStart) * fps));
          cutSegments.push({
            clip,
            sourceStartSec: Number(sStart.toFixed(3)),
            sourceEndSec: Number(sEnd.toFixed(3)),
            timelineStartFrame: cursorFrame,
            durationInFrames: durFrames,
            asrSegment: seg,
          });
          cursorFrame += durFrames;
        }
      } else {
        // Fallback to FFmpeg silence detection when ASR produced no segments
        let intervals: Array<{ start_sec: number; end_sec: number }> = [
          { start_sec: 0, end_sec: clipDur },
        ];
        try {
          const silRes = await workerDetectSilence({
            filePath: resolveStoragePath(clip.filePath),
            thresholdDb: style.pacing.removeSilenceThresholdDb,
            minSilenceDurationSec: style.pacing.minSilenceDurationSec,
          });
          if (silRes.speech_segments.length > 0) {
            intervals = silRes.speech_segments;
          }
        } catch {
          // Keep full clip interval
        }

        for (const iv of intervals) {
          const sStart = Math.max(0, iv.start_sec - padSec);
          const sEnd = Math.min(clipDur, iv.end_sec + padSec);
          if (sEnd - sStart < 0.25) continue;
          const durFrames = Math.max(10, Math.round((sEnd - sStart) * fps));
          cutSegments.push({
            clip,
            sourceStartSec: Number(sStart.toFixed(3)),
            sourceEndSec: Number(sEnd.toFixed(3)),
            timelineStartFrame: cursorFrame,
            durationInFrames: durFrames,
          });
          cursorFrame += durFrames;
        }
      }
    }

    if (cutSegments.length === 0) {
      const first = aRollMedia[0];
      const durSec = Math.max(1, first.durationSec);
      const durFrames = Math.max(30, Math.round(durSec * fps));
      cutSegments.push({
        clip: first,
        sourceStartSec: 0,
        sourceEndSec: durSec,
        timelineStartFrame: 0,
        durationInFrames: durFrames,
      });
      cursorFrame = durFrames;
    }

    const totalFrames = Math.max(30, cursorFrame);

    // Stage 5: Matching B-Roll & Face-Track + Loading Vault Assets
    emit('Matching B-Roll & Face-Track', 70, 'Semantic B-Roll matching & face tracking');
    const allAssets = listAssets();
    const bgmAssets = allAssets.filter((a) => a.type === 'bgm');
    const sfxAssets = allAssets.filter((a) => a.type === 'sfx');
    const lutAssets = allAssets.filter((a) => a.type === 'lut');

    // Face-Track keyframes per unique A-Roll clip (when enabled)
    const faceTrackMap = new Map<string, Array<{ frame: number; centerXPercent: number }>>();
    if (style.cameraMotion.enableFaceReframe) {
      for (const clip of aRollMedia) {
        try {
          const ft = await workerFaceTrack({
            filePath: resolveStoragePath(clip.filePath),
            sampleFps: 5.0,
            targetFps: fps,
          });
          faceTrackMap.set(
            clip.id,
            ft.keyframes.map((k) => ({
              frame: k.frame,
              centerXPercent: k.center_x_percent,
            })),
          );
        } catch {
          // Graceful center crop fallback
        }
      }
    }

    // Semantic B-Roll matching via Multilingual CLIP
    const brollMatches: Array<{
      chunkIndex: number;
      clipId: string;
      sourceStartSec: number;
      sourceEndSec: number;
      score: number;
      reason: string;
    }> = [];

    if (style.brollRules.enabled && bRollMedia.length > 0) {
      const chunks = cutSegments.map((seg, idx) => ({
        id: `chunk_${idx}`,
        start_sec: seg.timelineStartFrame / fps,
        end_sec: (seg.timelineStartFrame + seg.durationInFrames) / fps,
        text: seg.asrSegment?.text || `segment ${idx + 1}`,
      }));

      try {
        const matchRes = await workerAnalyzeBRoll({
          clips: bRollMedia.map((b) => ({
            id: b.id,
            file_path: resolveStoragePath(b.filePath),
            hint_role: 'b-roll',
          })),
          transcriptChunks: chunks,
          minMatchScore: style.brollRules.minMatchScore,
        });
        warnings.push(...matchRes.warnings);
        for (const m of matchRes.matches) {
          const idx = Number(m.chunk_id.replace('chunk_', ''));
          if (Number.isInteger(idx) && idx >= 0 && idx < cutSegments.length) {
            brollMatches.push({
              chunkIndex: idx,
              clipId: m.clip_id,
              sourceStartSec: m.source_start_sec,
              sourceEndSec: m.source_end_sec,
              score: m.score,
              reason: m.reason,
            });
          }
        }
      } catch {
        // Deterministic B-Roll placement fallback
        for (let idx = 1; idx < cutSegments.length; idx += 3) {
          const bClip = bRollMedia[idx % bRollMedia.length];
          const dur = Math.min(style.brollRules.overlayDurationSec[1], Math.max(1.5, bClip.durationSec));
          brollMatches.push({
            chunkIndex: idx,
            clipId: bClip.id,
            sourceStartSec: 0,
            sourceEndSec: Math.min(bClip.durationSec, dur),
            score: 0.4,
            reason: `Cutaway B-Roll (${bClip.name})`,
          });
        }
      }
    }

    // Stage 6: Directing Beat-Synced Timeline (Gemini -> Ollama -> Deterministic)
    emit('Directing Beat-Synced Timeline', 85, 'Synthesizing hooks, captions, SFX & beat grid');
    const promptSegments = cutSegments.map((seg, idx) => ({
      index: idx,
      startSec: Number((seg.timelineStartFrame / fps).toFixed(2)),
      endSec: Number(((seg.timelineStartFrame + seg.durationInFrames) / fps).toFixed(2)),
      text: seg.asrSegment?.text || '',
    }));

    const { systemPrompt, userPrompt } = buildDirectorPrompt({
      style,
      segments: promptSegments,
      availableBgm: bgmAssets.map((b) => ({ id: b.id, name: b.name, bpm: b.bpm, mood: b.mood })),
      availableSfx: sfxAssets.map((s) => ({ id: s.id, name: s.name, tags: s.tags })),
    });

    const aiDir = await generateStructuredJson<DirectorCreativePlan>({
      settings,
      systemPrompt,
      userPrompt,
      validate: (raw) => DirectorPlanSchema.parse(raw),
    });
    if (aiDir.warning) warnings.push(aiDir.warning);

    const plan: DirectorCreativePlan = aiDir.data ?? {
      hookSegmentIndex: cutSegments.length > 1 ? 0 : undefined,
      hookText: cutSegments[0]?.asrSegment?.text?.slice(0, 34) || '',
      highlightWords: [],
      popTexts: [],
      preferredBgmAssetId: bgmAssets[0]?.id ?? null,
      transitionSfxAssetId: sfxAssets[0]?.id ?? null,
    };

    // Resolve validated Vault BGM & beat frames
    const selectedBgm: AssetItem | null =
      bgmAssets.find((b) => b.id === plan.preferredBgmAssetId) ?? bgmAssets[0] ?? null;

    const totalSec = totalFrames / fps;
    let beatFrames: number[] = [];
    if (selectedBgm?.beatTimesSec && selectedBgm.beatTimesSec.length > 0) {
      const bgmLen = Math.max(1, selectedBgm.durationSec || selectedBgm.beatTimesSec[selectedBgm.beatTimesSec.length - 1]);
      for (let loopOffset = 0; loopOffset < totalSec; loopOffset += bgmLen) {
        for (const t of selectedBgm.beatTimesSec) {
          const absT = loopOffset + t;
          if (absT <= totalSec) {
            beatFrames.push(Math.round(absT * fps));
          }
        }
      }
    } else if (style.pacing.snapToBeat) {
      // Default 120 BPM beat grid if no BGM uploaded yet
      const stepFrames = Math.round((60 / 120) * fps);
      for (let f = 0; f < totalFrames; f += stepFrames) {
        beatFrames.push(f);
      }
    }

    // Build A-Roll Clips with punch-in zooms, local face-track keyframes, and transitions
    const punchInterval =
      style.cameraMotion.punchInFrequency === 'high'
        ? 2
        : style.cameraMotion.punchInFrequency === 'medium'
          ? 3
          : 5;

    const aRollClips: ARollClip[] = cutSegments.map((seg, idx) => {
      const clipFaceKfs = faceTrackMap.get(seg.clip.id);
      const localFaceKfs = clipFaceKfs
        ? clipFaceKfs
            .filter(
              (kf) =>
                kf.frame >= Math.floor(seg.sourceStartSec * fps) &&
                kf.frame <= Math.ceil(seg.sourceEndSec * fps),
            )
            .map((kf) => ({
              frame: Math.max(0, kf.frame - Math.floor(seg.sourceStartSec * fps)),
              centerXPercent: kf.centerXPercent,
            }))
        : undefined;

      const doPunch = idx > 0 && idx % punchInterval === 0;
      const prefTypes = style.transitionRules.preferredTypes;
      const trType =
        idx === 0
          ? 'cut'
          : idx % 4 === 0 && prefTypes.length > 0
            ? prefTypes[idx % prefTypes.length]
            : 'cut';

      return {
        id: generateId('aroll'),
        src: toMediaApiUrl(seg.clip.filePath),
        sourceStartSec: seg.sourceStartSec,
        sourceEndSec: seg.sourceEndSec,
        timelineStartFrame: seg.timelineStartFrame,
        durationInFrames: seg.durationInFrames,
        zoomKeyframe: doPunch
          ? { fromScale: 1.0, toScale: style.cameraMotion.punchInZoomScale }
          : undefined,
        faceTrackKeyframes: localFaceKfs && localFaceKfs.length > 0 ? localFaceKfs : undefined,
        transitionIn:
          trType !== 'cut' ? { type: trType, durationFrames: 8 } : { type: 'cut', durationFrames: 0 },
      };
    });

    // Build B-Roll Overlays (non-overlapping, beat-snapped, duration-clamped)
    const bRollById = new Map(bRollMedia.map((b) => [b.id, b]));
    const bRollOverlays: BRollOverlay[] = [];
    let lastBRollEndFrame = 0;
    const [minBRollSec, maxBRollSec] = style.brollRules.overlayDurationSec;

    for (const match of brollMatches) {
      const bClip = bRollById.get(match.clipId);
      const seg = cutSegments[match.chunkIndex];
      if (!bClip || !seg) continue;

      let startFrame = seg.timelineStartFrame;
      if (style.pacing.snapToBeat) {
        startFrame = snapFrameToBeat(startFrame, beatFrames, 6);
      }
      if (startFrame < lastBRollEndFrame + 15) continue;

      const maxAvailSec = Math.max(0.5, bClip.durationSec - match.sourceStartSec);
      const targetSec = Math.min(
        maxAvailSec,
        maxBRollSec,
        Math.max(minBRollSec, match.sourceEndSec - match.sourceStartSec),
      );
      const durFrames = Math.min(
        Math.max(15, Math.round(targetSec * fps)),
        Math.max(15, totalFrames - startFrame),
      );
      if (durFrames < 15) continue;

      const clampedStart = Math.max(0, Math.min(match.sourceStartSec, Math.max(0, bClip.durationSec - 0.5)));
      const clampedEnd = Math.min(bClip.durationSec, clampedStart + durFrames / fps);
      if (clampedEnd <= clampedStart + 0.1) continue;

      const layout =
        style.brollRules.brollLayout === 'split-top'
          ? 'split-top'
          : style.brollRules.brollLayout === 'mixed'
            ? bRollOverlays.length % 2 === 0
              ? 'split-top'
              : 'fullscreen'
            : 'fullscreen';

      bRollOverlays.push({
        id: generateId('broll'),
        src: toMediaApiUrl(bClip.filePath),
        sourceStartSec: Number(clampedStart.toFixed(3)),
        sourceEndSec: Number(clampedEnd.toFixed(3)),
        timelineStartFrame: startFrame,
        durationInFrames: durFrames,
        matchReason: match.reason,
        matchScore: match.score,
        layout,
        transitionIn: {
          type: style.brollRules.brollTransition,
          durationFrames: style.brollRules.brollTransition === 'cut' ? 0 : 8,
        },
      });
      lastBRollEndFrame = startFrame + durFrames;
    }

    // Build Thai Captions synced precisely to cut timeline frames
    const highlightSet = new Set(plan.highlightWords.map((w) => w.trim().toLowerCase()).filter(Boolean));
    const captions: CaptionSegment[] = [];

    for (const seg of cutSegments) {
      if (!seg.asrSegment || !seg.asrSegment.text.trim()) continue;
      const segStart = seg.timelineStartFrame;
      const segEnd = seg.timelineStartFrame + seg.durationInFrames;

      const words = seg.asrSegment.words.map((w, idx) => {
        const relStart = Math.max(0, w.start_sec - seg.sourceStartSec);
        const relEnd = Math.max(relStart + 0.04, w.end_sec - seg.sourceStartSec);
        const wStartFrame = Math.min(segEnd - 1, segStart + Math.round(relStart * fps));
        const wEndFrame = Math.min(segEnd, Math.max(wStartFrame + 1, segStart + Math.round(relEnd * fps)));
        const norm = w.word.trim().toLowerCase();
        const isHighlight =
          highlightSet.has(norm) || (highlightSet.size === 0 && idx === 0 && w.word.length >= 4);

        return {
          word: w.word,
          startFrame: wStartFrame,
          endFrame: wEndFrame,
          isHighlight,
          isFiller: w.is_filler,
        };
      });

      captions.push({
        id: generateId('cap'),
        startFrame: segStart,
        endFrame: segEnd,
        text: seg.asrSegment.text,
        isRetake: seg.asrSegment.is_retake,
        words,
      });
    }

    // Build Pop-Texts (uses camt-pill orange chapter banners for camt-brand style)
    const isCamtStyle = style.captionStyle.preset === 'camt-brand';
    const popTexts: PopText[] = [];
    for (const pt of plan.popTexts.slice(0, 6)) {
      const seg = cutSegments[pt.segmentIndex];
      if (!seg) continue;
      const startF = seg.timelineStartFrame + 2;
      const endF = Math.min(totalFrames, startF + Math.min(seg.durationInFrames, 60));
      if (endF - startF < 12) continue;
      popTexts.push({
        id: generateId('pop'),
        startFrame: startF,
        endFrame: endF,
        text: pt.text.slice(0, 36),
        animation: isCamtStyle ? 'camt-pill' : pt.animation,
        xPercent: 50,
        yPercent: isCamtStyle ? 17 : 26,
      });
    }

    // Build SFX events (strictly validated against Vault Asset IDs)
    const sfxEvents: SfxEvent[] = [];
    const primarySfx =
      sfxAssets.find((s) => s.id === plan.transitionSfxAssetId) ?? sfxAssets[0] ?? null;

    if (style.transitionRules.useSfxOnTransition && primarySfx) {
      const sfxVol = dbToLinear(style.audioRules.sfxVolumeDb);
      for (const br of bRollOverlays) {
        sfxEvents.push({
          id: generateId('sfx'),
          assetId: primarySfx.id,
          src: toMediaApiUrl(primarySfx.filePath),
          startFrame: Math.max(0, br.timelineStartFrame - 2),
          volume: Number(sfxVol.toFixed(3)),
        });
      }
      for (const pt of popTexts) {
        const popSfx = sfxAssets[1] ?? primarySfx;
        sfxEvents.push({
          id: generateId('sfx'),
          assetId: popSfx.id,
          src: toMediaApiUrl(popSfx.filePath),
          startFrame: pt.startFrame,
          volume: Number((sfxVol * 0.85).toFixed(3)),
        });
      }
    }

    // Build BGM track with speech ducking windows
    const duckingWindows = cutSegments.map((seg) => ({
      startFrame: seg.timelineStartFrame,
      endFrame: seg.timelineStartFrame + seg.durationInFrames,
    }));

    const bgmTrack: BgmTrack | null = selectedBgm
      ? {
          assetId: selectedBgm.id,
          src: toMediaApiUrl(selectedBgm.filePath),
          volume: Number(dbToLinear(style.audioRules.bgmVolumeDb).toFixed(3)),
          duckedVolume: Number(dbToLinear(style.audioRules.duckedBgmVolumeDb).toFixed(3)),
          bpm: selectedBgm.bpm,
          beatFrames,
          duckingWindows,
        }
      : null;

    // Build Cold-Open Hook (default disabled unless user toggles on, or enabled when > 12s & multi-segment)
    const hookSeg =
      cutSegments[
        Math.min(cutSegments.length - 1, Math.max(0, plan.hookSegmentIndex ?? 0))
      ] ?? cutSegments[0];
    const hookDurSec = Math.min(2.6, Math.max(1.2, hookSeg.sourceEndSec - hookSeg.sourceStartSec));
    const hookIntro: HookIntro | null =
      totalFrames >= fps * 8
        ? {
            enabled: false,
            sourceClipId: aRollClips[0]?.id ?? hookSeg.clip.id,
            sourceClipSrc: toMediaApiUrl(hookSeg.clip.filePath),
            sourceStartSec: hookSeg.sourceStartSec,
            sourceEndSec: Number((hookSeg.sourceStartSec + hookDurSec).toFixed(3)),
            hookText:
              plan.hookText?.trim() ||
              hookSeg.asrSegment?.text?.slice(0, 34) ||
              project.name,
            sfxAssetId: primarySfx?.id,
          }
        : null;

    const outroCard = {
      enabled: Boolean(style.outroEnabled),
      durationFrames: 45,
      imageSrc: '/brand/camt-logo.png',
    };

    // Validate LUT path from Vault
    const selectedLut = style.colorStyle.lutAssetId
      ? lutAssets.find((l) => l.id === style.colorStyle.lutAssetId) ?? null
      : null;

    const isVertical = project.aspectRatio === '9:16';
    const timeline: TimelineJSON = TimelineJSONSchema.parse({
      meta: {
        fps,
        width: isVertical ? 1080 : 1920,
        height: isVertical ? 1920 : 1080,
        durationInFrames: totalFrames,
        styleId: style.id,
        lutPath: selectedLut ? selectedLut.filePath : null,
        lutIntensity: style.colorStyle.lutIntensity,
        vocalPolish: style.audioRules.vocalPolishEnabled,
        captionStyle: style.captionStyle,
      },
      hookIntro,
      outroCard,
      aRollClips,
      bRollOverlays,
      captions,
      popTexts,
      sfxEvents,
      bgmTrack,
    });

    const updated = updateProject(projectId, {
      media: workingMedia,
      timeline,
      status: 'ready',
    })!;

    emit('Ready', 100, `Timeline directed (${aiDir.provider})`);
    return {
      project: updated,
      timeline,
      provider: aiDir.provider,
      warnings,
    };
  } catch (err) {
    updateProject(projectId, { status: 'failed' });
    throw err;
  }
}
