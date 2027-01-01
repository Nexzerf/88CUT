import type { TimelineJSON } from '@/types/timeline';

function formatSrtTime(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const millis = Math.round((safe - Math.floor(safe)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, n)).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(millis)}`;
}

/**
 * Generates a UTF-8 SubRip (.srt) subtitle file from TimelineJSON.
 */
export function generateSrtFromTimeline(timeline: TimelineJSON): string {
  const fps = timeline.meta.fps || 30;
  const hookOffsetSec =
    timeline.hookIntro && timeline.hookIntro.enabled
      ? Math.max(0.5, timeline.hookIntro.sourceEndSec - timeline.hookIntro.sourceStartSec)
      : 0;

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
        ? seg.words
            .filter((w) => !w.isFiller)
            .map((w) => w.word)
            .join(' ')
            .trim()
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
