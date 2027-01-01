import type { TimelineJSON } from '@/types/timeline';
import { joinThaiWords } from './thai-text';
import { getHookFrames } from './timeline-math';

function formatSrtTime(totalSeconds: number): string {
  // Round once, in milliseconds, so 1.9996 s becomes 2,000 and never 1,1000.
  const ms = Math.max(0, Math.round(totalSeconds * 1000));
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

/**
 * Generates a UTF-8 SubRip (.srt) subtitle file from TimelineJSON.
 */
export function generateSrtFromTimeline(timeline: TimelineJSON): string {
  const fps = timeline.meta.fps || 30;
  const hookOffsetSec = getHookFrames(timeline.hookIntro, fps) / fps;

  const lines: string[] = [];
  let index = 1;

  if (timeline.hookIntro && timeline.hookIntro.enabled && timeline.hookIntro.hookText.trim()) {
    lines.push(
      `${index}`,
      `${formatSrtTime(0)} --> ${formatSrtTime(hookOffsetSec)}`,
      timeline.hookIntro.hookText.trim(),
      '',
    );
    index++;
  }

  for (const seg of timeline.captions) {
    if (seg.isRetake) continue;
    const text =
      seg.words.length > 0
        ? joinThaiWords(seg.words.filter((w) => !w.isFiller).map((w) => w.word))
        : seg.text.trim();
    if (!text) continue;

    const startSec = seg.startFrame / fps + hookOffsetSec;
    const endSec = Math.max(startSec + 0.1, seg.endFrame / fps + hookOffsetSec);
    lines.push(
      `${index}`,
      `${formatSrtTime(startSec)} --> ${formatSrtTime(endSec)}`,
      text,
      '',
    );
    index++;
  }

  return lines.join('\n');
}
