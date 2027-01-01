import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  hasVideo: boolean;
}

export async function probeMediaFile(absPath: string): Promise<MediaProbeInfo> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_format',
        '-show_streams',
        '-print_format',
        'json',
        absPath,
      ],
      { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 },
    );

    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        avg_frame_rate?: string;
        duration?: string;
      }>;
    };

    const streams = parsed.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');

    const rawDuration =
      Number(parsed.format?.duration) ||
      Number(videoStream?.duration) ||
      Number(audioStream?.duration) ||
      0;

    let fps = 30;
    const rateStr = videoStream?.avg_frame_rate || videoStream?.r_frame_rate;
    if (rateStr && rateStr.includes('/')) {
      const [num, den] = rateStr.split('/').map(Number);
      if (num > 0 && den > 0) {
        const computed = num / den;
        if (computed >= 1 && computed <= 240) {
          fps = Math.round(computed * 100) / 100;
        }
      }
    }

    return {
      durationSec: Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0,
      width: videoStream?.width ?? 1920,
      height: videoStream?.height ?? 1080,
      fps,
      hasAudio: Boolean(audioStream),
      hasVideo: Boolean(videoStream),
    };
  } catch {
    return {
      durationSec: 0,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: false,
      hasVideo: false,
    };
  }
}

export async function checkFfmpegAvailable(): Promise<{
  available: boolean;
  hasNvenc: boolean;
  version: string;
}> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    const firstLine = stdout.split(/\r?\n/)[0] || '';
    let hasNvenc = false;
    try {
      const enc = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 5000 });
      hasNvenc = enc.stdout.includes('h264_nvenc');
    } catch {
      hasNvenc = false;
    }
    return { available: true, hasNvenc, version: firstLine };
  } catch {
    return { available: false, hasNvenc: false, version: '' };
  }
}
