import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { generateStructuredJson, type ResolvedAiProvider } from './ai-provider';
import { generateId, getSettings, saveStyle } from './db';
import { DEFAULT_STYLE_BLUEPRINT } from './default-style';
import { probeMediaFile } from './ffprobe';
import { resolveStoragePath, sanitizeFilename } from './paths';
import { workerAudioStats, type WorkerAudioStatsResponse } from './worker-client';
import { StyleBlueprintSchema, type StyleBlueprint } from '@/types/timeline';

const execFileAsync = promisify(execFile);

const PartialStyleExtractionSchema = z.object({
  description: z.string().optional(),
  aspectRatio: z.enum(['9:16', '16:9']).optional(),
  pacing: StyleBlueprintSchema.shape.pacing.partial().optional(),
  cameraMotion: StyleBlueprintSchema.shape.cameraMotion.partial().optional(),
  captionStyle: StyleBlueprintSchema.shape.captionStyle.partial().optional(),
  brollRules: StyleBlueprintSchema.shape.brollRules.partial().optional(),
  transitionRules: StyleBlueprintSchema.shape.transitionRules.partial().optional(),
  audioRules: StyleBlueprintSchema.shape.audioRules.partial().optional(),
});

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || `style-${Date.now()}`
  );
}

async function create480pProxy(inputPath: string, proxyPath: string): Promise<string> {
  await fs.mkdir(path.dirname(proxyPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-t',
      '45', // analyze up to 45s for fast proxy creation
      '-vf',
      "scale='min(480,iw)':-2",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-movflags',
      '+faststart',
      proxyPath,
    ],
    { timeout: 120_000 },
  );
  return proxyPath;
}

export async function extractStyleFromReferenceVideos(params: {
  files: Array<{ name: string; buffer: Buffer }>;
  styleName?: string;
}): Promise<{
  style: StyleBlueprint;
  provider: ResolvedAiProvider;
  stats: WorkerAudioStatsResponse;
  warning?: string;
}> {
  if (params.files.length === 0) {
    throw new Error('Please upload 1–2 reference videos to extract a style.');
  }

  const batchId = generateId('ref');
  const savedRefs: string[] = [];
  const proxies: string[] = [];

  try {
    for (let i = 0; i < Math.min(2, params.files.length); i++) {
      const f = params.files[i];
      const safeName = sanitizeFilename(f.name);
      const refAbs = resolveStoragePath(`proxies/${batchId}_src_${i}_${safeName}`);
      await fs.mkdir(path.dirname(refAbs), { recursive: true });
      await fs.writeFile(refAbs, f.buffer);
      savedRefs.push(refAbs);

      const proxyAbs = resolveStoragePath(`proxies/${batchId}_480p_${i}.mp4`);
      try {
        await create480pProxy(refAbs, proxyAbs);
        proxies.push(proxyAbs);
      } catch {
        proxies.push(refAbs);
      }
    }

    const primaryRef = savedRefs[0];
    const primaryProxy = proxies[0];
    const probe = await probeMediaFile(primaryRef);
    const detectedAspect: '9:16' | '16:9' = probe.height > probe.width ? '9:16' : '16:9';

    let stats: WorkerAudioStatsResponse = {
      duration_sec: probe.durationSec,
      mean_volume_db: -18,
      max_volume_db: -1.5,
      silence_count: 3,
      speech_ratio: 0.78,
      estimated_cuts_per_min: 18,
    };

    try {
      stats = await workerAudioStats(primaryProxy);
    } catch {
      // Fallback to probe-derived baseline if Python worker is not running
    }

    const derivedTightness: 'tight' | 'natural' | 'relaxed' =
      stats.estimated_cuts_per_min >= 16 || stats.speech_ratio >= 0.8
        ? 'tight'
        : stats.estimated_cuts_per_min >= 8
          ? 'natural'
          : 'relaxed';

    const derivedPunchFreq: 'low' | 'medium' | 'high' =
      stats.estimated_cuts_per_min >= 20
        ? 'high'
        : stats.estimated_cuts_per_min >= 10
          ? 'medium'
          : 'low';

    const settings = getSettings();
    const aiResult = await generateStructuredJson({
      settings,
      videoFilePath: primaryProxy,
      systemPrompt: `You are an expert video editing analyst for 88CUT. Analyze the reference video and audio pacing stats and output ONLY valid JSON describing a StyleBlueprint override with keys: description, aspectRatio ("9:16"|"16:9"), pacing { removeSilenceThresholdDb, minSilenceDurationSec, jumpCutTightness, snapToBeat, autoDropRetakes }, cameraMotion { punchInZoomScale, punchInFrequency, enableFaceReframe }, captionStyle { preset ("pop-highlight"|"minimal-box"|"bold-stroke"|"kinetic-word"), fontSize, primaryColor, highlightColor, strokeColor, positionYPercent, maxWordsPerLine }, brollRules { enabled, minMatchScore, overlayDurationSec: [min,max], brollTransition }, transitionRules { preferredTypes, useSfxOnTransition }, audioRules { bgmVolumeDb, duckedBgmVolumeDb, sfxVolumeDb, vocalPolishEnabled }.`,
      userPrompt: JSON.stringify({
        referenceFileNames: params.files.map((f) => f.name),
        detectedAspect,
        stats,
      }),
      validate: (raw) => PartialStyleExtractionSchema.parse(raw),
    });

    const baseName =
      params.styleName?.trim() ||
      path.basename(params.files[0].name, path.extname(params.files[0].name)).replace(/[_-]+/g, ' ');
    const styleId = generateId('style');
    const slug = slugify(`${baseName}-${styleId.slice(-4)}`);

    const ai = aiResult.data;
    const blueprint: StyleBlueprint = StyleBlueprintSchema.parse({
      ...DEFAULT_STYLE_BLUEPRINT,
      id: styleId,
      slug,
      name: baseName || 'Extracted Style',
      description:
        ai?.description ||
        `Extracted from ${params.files.map((f) => f.name).join(', ')} (${stats.estimated_cuts_per_min} cuts/min, ${Math.round(stats.speech_ratio * 100)}% speech density).`,
      aspectRatio: ai?.aspectRatio ?? detectedAspect,
      pacing: {
        ...DEFAULT_STYLE_BLUEPRINT.pacing,
        jumpCutTightness: derivedTightness,
        minSilenceDurationSec: derivedTightness === 'tight' ? 0.28 : 0.42,
        ...ai?.pacing,
      },
      cameraMotion: {
        ...DEFAULT_STYLE_BLUEPRINT.cameraMotion,
        punchInFrequency: derivedPunchFreq,
        ...ai?.cameraMotion,
      },
      captionStyle: {
        ...DEFAULT_STYLE_BLUEPRINT.captionStyle,
        ...ai?.captionStyle,
      },
      brollRules: {
        ...DEFAULT_STYLE_BLUEPRINT.brollRules,
        ...ai?.brollRules,
      },
      transitionRules: {
        ...DEFAULT_STYLE_BLUEPRINT.transitionRules,
        ...ai?.transitionRules,
      },
      audioRules: {
        ...DEFAULT_STYLE_BLUEPRINT.audioRules,
        ...ai?.audioRules,
      },
      colorStyle: {
        ...DEFAULT_STYLE_BLUEPRINT.colorStyle,
      },
    });

    const saved = saveStyle(blueprint, false);
    return {
      style: saved,
      provider: aiResult.provider,
      stats,
      warning: aiResult.warning,
    };
  } finally {
    // Cleanup temporary reference source files while keeping proxy storage tidy
    for (const p of [...savedRefs, ...proxies]) {
      await fs.unlink(p).catch(() => {});
    }
  }
}
