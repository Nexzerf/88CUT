import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getProjectById, getSettings, updateProject } from './db';
import { isDriveConfigured, uploadFileToDrive } from './drive';
import { checkFfmpegAvailable } from './ffprobe';
import {
  fromMediaApiUrl,
  resolveStoragePath,
  sanitizeFilename,
  toMediaApiUrl,
  toRelativeStoragePath,
} from './paths';
import { generateSrtFromTimeline } from './srt';
import { workerPolishVocal } from './worker-client';
import type { TimelineJSON } from '@/types/timeline';

const execFileAsync = promisify(execFile);

const STUDIO_VOCAL_CHAIN =
  'highpass=f=80,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=5:release=60:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=11';

const globalForRemotion = globalThis as unknown as {
  __88cutRemotionServeUrl?: string;
};

export type RenderProgressCallback = (event: {
  stage: string;
  progress: number;
  detail?: string;
}) => void;

async function polishAudioDirectFfmpeg(inputPath: string, outputPath: string): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'copy',
      '-af',
      STUDIO_VOCAL_CHAIN,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      outputPath,
    ],
    { timeout: 300_000 },
  );
}

async function applyCubeLutPass(params: {
  inputMp4: string;
  outputMp4: string;
  lutAbsPath: string;
  intensity: number;
}): Promise<void> {
  const { hasNvenc } = await checkFfmpegAvailable();
  const safeLutPath = params.lutAbsPath.replace(/\\/g, '/').replace(/:/g, '\\:');
  const intensity = Math.max(0.05, Math.min(1, params.intensity));

  // Blend original with lut3d output when intensity < 0.99
  const filterComplex =
    intensity >= 0.99
      ? `lut3d=file='${safeLutPath}'`
      : `[0:v]split[orig][lut];[lut]lut3d=file='${safeLutPath}'[graded];[graded][orig]blend=all_expr='A*${intensity.toFixed(2)}+B*${(1 - intensity).toFixed(2)}'`;

  const videoCodecArgs = hasNvenc
    ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18'];

  const filterArgs =
    intensity >= 0.99
      ? ['-vf', filterComplex]
      : ['-filter_complex', filterComplex];

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      params.inputMp4,
      ...filterArgs,
      ...videoCodecArgs,
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      params.outputMp4,
    ],
    { timeout: 600_000 },
  );
}

async function loadOptionalModule(pkgName: string): Promise<Record<string, unknown>> {
  const loader = new Function('p', 'return import(p)') as (p: string) => Promise<Record<string, unknown>>;
  return loader(pkgName);
}

async function getOrCreateRemotionBundle(): Promise<string> {
  if (globalForRemotion.__88cutRemotionServeUrl) {
    return globalForRemotion.__88cutRemotionServeUrl;
  }

  const mod = await loadOptionalModule('@remotion/bundler');
  const bundle = mod.bundle as (opts: Record<string, unknown>) => Promise<string>;
  const entryPoint = path.resolve(process.cwd(), 'src', 'remotion', 'index.ts');

  const serveUrl = await bundle({
    entryPoint,
    webpackOverride: (config: { resolve?: { alias?: Record<string, string> } }) => ({
      ...config,
      resolve: {
        ...config.resolve,
        alias: {
          ...(config.resolve?.alias ?? {}),
          '@': path.resolve(process.cwd(), 'src'),
        },
      },
    }),
  });

  globalForRemotion.__88cutRemotionServeUrl = serveUrl;
  return serveUrl;
}

function absolutizeMediaUrl(src: string, baseUrl: string): string {
  if (!src) return src;
  if (src.startsWith('http://') || src.startsWith('https://')) return src;
  if (src.startsWith('/')) return `${baseUrl}${src}`;
  return `${baseUrl}${toMediaApiUrl(src)}`;
}

export interface RenderProjectResult {
  mp4RelPath: string;
  mp4AbsPath: string;
  srtRelPath: string;
  srtAbsPath: string;
  mp4Url: string;
  srtUrl: string;
  driveUrl: string | null;
  fileName: string;
}

export async function renderProjectToMp4(params: {
  projectId: string;
  baseUrl?: string;
  uploadToDrive?: boolean;
  onProgress?: RenderProgressCallback;
}): Promise<RenderProjectResult> {
  const emit = (stage: string, progress: number, detail?: string) => {
    params.onProgress?.({ stage, progress, detail });
  };

  const project = getProjectById(params.projectId);
  if (!project) {
    throw new Error(`Project not found: ${params.projectId}`);
  }
  if (!project.timeline || project.timeline.aRollClips.length === 0) {
    throw new Error('Timeline is empty. Run Auto-Edit before rendering.');
  }

  const settings = getSettings();
  const baseUrl = (
    params.baseUrl || `http://127.0.0.1:${process.env.PORT || '3000'}`
  ).replace(/\/+$/, '');

  updateProject(project.id, { status: 'rendering' });

  const tempFilesToClean: string[] = [];

  try {
    const timeline: TimelineJSON = structuredClone(project.timeline);
    const today = new Date().toISOString().slice(0, 10);
    const safeProjectName = sanitizeFilename(project.name).replace(/\.[^.]+$/, '');
    const baseOutputName = `88CUT_${safeProjectName}_${today}`;

    const finalMp4Rel = `renders/${baseOutputName}.mp4`;
    const finalSrtRel = `renders/${baseOutputName}.srt`;
    const finalMp4Abs = resolveStoragePath(finalMp4Rel);
    const finalSrtAbs = resolveStoragePath(finalSrtRel);
    await fs.mkdir(path.dirname(finalMp4Abs), { recursive: true });

    // Step 1: Studio Vocal Polish on A-Roll clips (when enabled)
    if (timeline.meta.vocalPolish) {
      emit('Polishing Vocals', 8, 'Applying highpass + afftdn + acompressor + loudnorm');
      const polishedMap = new Map<string, string>();
      const uniqueSrcs = Array.from(new Set(timeline.aRollClips.map((c) => c.src)));

      for (let i = 0; i < uniqueSrcs.length; i++) {
        const src = uniqueSrcs[i];
        const rel = fromMediaApiUrl(src);
        try {
          const inputAbs = resolveStoragePath(rel);
          const polishedRel = `proxies/polished_${project.id}_${i}_${Date.now()}.mp4`;
          const polishedAbs = resolveStoragePath(polishedRel);
          try {
            await workerPolishVocal(inputAbs, polishedAbs);
          } catch {
            await polishAudioDirectFfmpeg(inputAbs, polishedAbs);
          }
          polishedMap.set(src, toMediaApiUrl(polishedRel));
          tempFilesToClean.push(polishedAbs);
        } catch {
          // Keep original audio if polish fails on a single clip
        }
      }

      for (const clip of timeline.aRollClips) {
        const replacement = polishedMap.get(clip.src);
        if (replacement) clip.src = replacement;
      }
      if (timeline.hookIntro?.sourceClipSrc && polishedMap.has(timeline.hookIntro.sourceClipSrc)) {
        timeline.hookIntro.sourceClipSrc = polishedMap.get(timeline.hookIntro.sourceClipSrc);
      }
    }

    // Rewrite media URLs to absolute local URLs for Remotion renderer
    const renderTimeline: TimelineJSON = {
      ...timeline,
      meta: {
        ...timeline.meta,
        fontBaseUrl: baseUrl,
      },
      hookIntro: timeline.hookIntro
        ? {
            ...timeline.hookIntro,
            sourceClipSrc: timeline.hookIntro.sourceClipSrc
              ? absolutizeMediaUrl(timeline.hookIntro.sourceClipSrc, baseUrl)
              : undefined,
          }
        : null,
      aRollClips: timeline.aRollClips.map((c) => ({
        ...c,
        src: absolutizeMediaUrl(c.src, baseUrl),
      })),
      bRollOverlays: timeline.bRollOverlays.map((b) => ({
        ...b,
        src: absolutizeMediaUrl(b.src, baseUrl),
      })),
      sfxEvents: timeline.sfxEvents.map((s) => ({
        ...s,
        src: absolutizeMediaUrl(s.src, baseUrl),
      })),
      bgmTrack: timeline.bgmTrack
        ? {
            ...timeline.bgmTrack,
            src: absolutizeMediaUrl(timeline.bgmTrack.src, baseUrl),
          }
        : null,
    };

    // Step 2: Export .srt immediately
    emit('Generating Subtitles', 16, `Writing ${baseOutputName}.srt`);
    const srtContent = generateSrtFromTimeline(timeline);
    await fs.writeFile(finalSrtAbs, srtContent, 'utf8');

    // Step 3: Ensure Remotion Headless Chromium & Bundle
    emit('Preparing Render Engine', 20, 'Checking Remotion Chromium runtime');
    const rendererMod = await loadOptionalModule('@remotion/renderer');
    const ensureBrowser = rendererMod.ensureBrowser as (opts: Record<string, unknown>) => Promise<void>;
    const selectComposition = rendererMod.selectComposition as (
      opts: Record<string, unknown>,
    ) => Promise<{ width: number; height: number; fps: number } & Record<string, unknown>>;
    const renderMedia = rendererMod.renderMedia as (opts: Record<string, unknown>) => Promise<void>;

    await ensureBrowser({
      onBrowserDownload: () => ({
        version: null,
        onProgress: ({ percent }: { percent: number }) => {
          const pct = Math.round(20 + percent * 5);
          emit(
            'Preparing Render Engine',
            pct,
            `First-time Chromium setup ${Math.round(percent * 100)}%`,
          );
        },
      }),
    });

    emit('Bundling Remotion', 25, 'Preparing composition bundle');
    const serveUrl = await getOrCreateRemotionBundle();

    const inputProps = {
      timeline: renderTimeline,
      showSafeZone: false,
      previewLut: false,
    };

    const composition = await selectComposition({
      serveUrl,
      id: 'MainComposition',
      inputProps,
    });

    const hasLut = Boolean(timeline.meta.lutPath);
    const rawRenderAbs = hasLut
      ? resolveStoragePath(`proxies/raw_render_${project.id}_${Date.now()}.mp4`)
      : finalMp4Abs;
    if (hasLut) tempFilesToClean.push(rawRenderAbs);

    emit('Rendering Video', 28, `0% · ${composition.width}x${composition.height} @ ${composition.fps}fps`);
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: rawRenderAbs,
      inputProps,
      onProgress: ({ progress }: { progress: number }) => {
        const pct = Math.round(28 + progress * (hasLut ? 50 : 60));
        emit('Rendering Video', pct, `${Math.round(progress * 100)}% rendered`);
      },
    });

    // Step 4: Optional .cube LUT pass via FFmpeg lut3d
    if (hasLut && timeline.meta.lutPath) {
      emit('Applying Color LUT', 82, 'Running FFmpeg lut3d color grade pass');
      const lutAbsPath = resolveStoragePath(fromMediaApiUrl(timeline.meta.lutPath));
      await applyCubeLutPass({
        inputMp4: rawRenderAbs,
        outputMp4: finalMp4Abs,
        lutAbsPath,
        intensity: timeline.meta.lutIntensity ?? 0.75,
      });
    }

    // Step 5: Optional Google Drive resumable upload
    let driveUrl: string | null = null;
    const shouldUpload =
      params.uploadToDrive !== undefined ? params.uploadToDrive : settings.driveAutoUpload;

    if (shouldUpload && isDriveConfigured()) {
      emit('Uploading to Drive', 90, 'Resumable OAuth2 upload to Google Drive');
      const mp4Upload = await uploadFileToDrive({
        filePath: finalMp4Abs,
        fileName: `${baseOutputName}.mp4`,
        mimeType: 'video/mp4',
        onProgress: (pct) => {
          emit('Uploading to Drive', Math.round(90 + pct * 0.08), `MP4 ${pct}%`);
        },
      });
      driveUrl = mp4Upload.webViewLink;

      // Also upload matching .srt sidecar
      await uploadFileToDrive({
        filePath: finalSrtAbs,
        fileName: `${baseOutputName}.srt`,
        mimeType: 'text/plain',
      }).catch(() => {});
    }

    updateProject(project.id, { status: 'completed' });
    emit('Completed', 100, driveUrl ? 'Rendered & uploaded to Drive' : 'Local MP4 + SRT ready');

    return {
      mp4RelPath: toRelativeStoragePath(finalMp4Abs),
      mp4AbsPath: finalMp4Abs,
      srtRelPath: toRelativeStoragePath(finalSrtAbs),
      srtAbsPath: finalSrtAbs,
      mp4Url: toMediaApiUrl(finalMp4Rel),
      srtUrl: toMediaApiUrl(finalSrtRel),
      driveUrl,
      fileName: `${baseOutputName}.mp4`,
    };
  } catch (err) {
    updateProject(project.id, { status: 'failed' });
    throw err;
  } finally {
    for (const tmp of tempFilesToClean) {
      await fs.unlink(tmp).catch(() => {});
    }
  }
}
