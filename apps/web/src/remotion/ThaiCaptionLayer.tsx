import React from 'react';
import { AbsoluteFill, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionSegment, CaptionWord, HookIntro, StyleBlueprint } from '@/types/timeline';

type CaptionStyleConfig = StyleBlueprint['captionStyle'];

const DEFAULT_CAPTION_STYLE: CaptionStyleConfig = {
  preset: 'pop-highlight',
  fontFamily: 'LINE Seed Sans TH',
  headlineFontFamily: 'CMU',
  fontSize: 56,
  primaryColor: '#FFFFFF',
  highlightColor: '#FFD60A',
  strokeColor: '#0A0A0C',
  positionYPercent: 74,
  maxWordsPerLine: 5,
};

/**
 * Uses Intl.Segmenter('th') when needed to ensure Thai words stay intact
 * and groups CaptionWords into balanced lines obeying maxWordsPerLine.
 */
function groupWordsIntoLines(words: CaptionWord[], maxWordsPerLine: number): CaptionWord[][] {
  if (words.length === 0) return [];
  const limit = Math.max(2, maxWordsPerLine);
  const lines: CaptionWord[][] = [];
  let currentLine: CaptionWord[] = [];
  let charCount = 0;

  for (const w of words) {
    const len = w.word.length;
    if (
      currentLine.length > 0 &&
      (currentLine.length >= limit || charCount + len > limit * 7)
    ) {
      lines.push(currentLine);
      currentLine = [];
      charCount = 0;
    }
    currentLine.push(w);
    charCount += len;
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines;
}

function segmentFallbackWords(segment: CaptionSegment): CaptionWord[] {
  if (segment.words.length > 0) return segment.words;
  const text = segment.text.trim();
  if (!text) return [];

  let tokens: string[] = [];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
    tokens = Array.from(segmenter.segment(text))
      .filter((s) => s.isWordLike)
      .map((s) => s.segment.trim())
      .filter(Boolean);
  } else {
    tokens = text.split(/\s+/).filter(Boolean);
  }

  if (tokens.length === 0) return [];
  const span = Math.max(1, segment.endFrame - segment.startFrame);
  const perWord = span / tokens.length;
  return tokens.map((word, idx) => ({
    word,
    startFrame: Math.round(segment.startFrame + idx * perWord),
    endFrame: Math.round(segment.startFrame + (idx + 1) * perWord),
    isHighlight: false,
    isFiller: false,
  }));
}

const CaptionSegmentView: React.FC<{
  segment: CaptionSegment;
  styleCfg: CaptionStyleConfig;
  hookOffsetFrames: number;
}> = ({ segment, styleCfg, hookOffsetFrames }) => {
  const globalFrame = useCurrentFrame();
  const { fps, width } = useVideoConfig();

  const timelineFrame = globalFrame - hookOffsetFrames;
  const words = React.useMemo(() => segmentFallbackWords(segment), [segment]);
  const lines = React.useMemo(
    () => groupWordsIntoLines(words, styleCfg.maxWordsPerLine),
    [words, styleCfg.maxWordsPerLine],
  );

  // Scale font size proportionally to composition width (base 1080px vertical / 1920px horizontal)
  const scaleFactor = width >= 1600 ? 0.92 : width / 1080;
  const fontSize = Math.round(styleCfg.fontSize * scaleFactor);
  const fontStack = `"${styleCfg.fontFamily}", "IBM Plex Sans Thai", -apple-system, BlinkMacSystemFont, sans-serif`;

  const entrySpring = spring({
    frame: Math.max(0, timelineFrame - segment.startFrame),
    fps,
    config: { damping: 16, stiffness: 260, mass: 0.5 },
  });

  if (styleCfg.preset === 'kinetic-word') {
    const activeWord =
      words.find((w) => timelineFrame >= w.startFrame && timelineFrame <= w.endFrame) ||
      words[words.length - 1];
    if (!activeWord) return null;
    const wordPop = spring({
      frame: Math.max(0, timelineFrame - activeWord.startFrame),
      fps,
      config: { damping: 12, stiffness: 320, mass: 0.45 },
    });
    return (
      <div
        style={{
          position: 'absolute',
          left: '6%',
          right: '6%',
          top: `${styleCfg.positionYPercent}%`,
          transform: `translateY(-50%) scale(${(0.88 + wordPop * 0.16).toFixed(3)})`,
          textAlign: 'center',
          fontFamily: fontStack,
          fontSize: Math.round(fontSize * 1.25),
          fontWeight: 700,
          lineHeight: 1.2,
          color: activeWord.isHighlight ? styleCfg.highlightColor : styleCfg.primaryColor,
          WebkitTextStroke: `3px ${styleCfg.strokeColor}`,
          paintOrder: 'stroke fill',
          textShadow: '0 6px 20px rgba(0,0,0,0.65)',
        }}
      >
        {activeWord.word}
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: '6%',
        right: '6%',
        top: `${styleCfg.positionYPercent}%`,
        transform: `translateY(-50%) scale(${(0.94 + entrySpring * 0.06).toFixed(3)})`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        fontFamily: fontStack,
      }}
    >
      {lines.map((line, lineIdx) => (
        <div
          key={lineIdx}
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'baseline',
            columnGap: 6,
            padding: styleCfg.preset === 'minimal-box' ? '6px 18px' : '2px 8px',
            borderRadius: styleCfg.preset === 'minimal-box' ? 12 : 0,
            backgroundColor:
              styleCfg.preset === 'minimal-box' ? 'rgba(13, 13, 15, 0.78)' : 'transparent',
            backdropFilter: styleCfg.preset === 'minimal-box' ? 'blur(8px)' : undefined,
          }}
        >
          {line.map((w, wIdx) => {
            const isActive = timelineFrame >= w.startFrame && timelineFrame <= w.endFrame;
            const pop = isActive
              ? spring({
                  frame: Math.max(0, timelineFrame - w.startFrame),
                  fps,
                  config: { damping: 14, stiffness: 300, mass: 0.4 },
                })
              : 0;

            const isEmphasized = isActive || w.isHighlight;
            const color = isEmphasized ? styleCfg.highlightColor : styleCfg.primaryColor;
            const scale = isActive && styleCfg.preset === 'pop-highlight' ? 1 + pop * 0.1 : 1;

            return (
              <span
                key={`${lineIdx}-${wIdx}`}
                style={{
                  display: 'inline-block',
                  fontSize,
                  fontWeight: styleCfg.preset === 'bold-stroke' ? 800 : 700,
                  lineHeight: 1.24,
                  color,
                  transform: `scale(${scale.toFixed(3)})`,
                  WebkitTextStroke:
                    styleCfg.preset === 'minimal-box'
                      ? undefined
                      : `${styleCfg.preset === 'bold-stroke' ? 4 : 3}px ${styleCfg.strokeColor}`,
                  paintOrder: 'stroke fill',
                  textShadow:
                    styleCfg.preset === 'minimal-box'
                      ? '0 2px 6px rgba(0,0,0,0.45)'
                      : '0 4px 16px rgba(0,0,0,0.75)',
                }}
              >
                {w.word}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

export const ThaiCaptionLayer: React.FC<{
  captions: CaptionSegment[];
  captionStyle?: CaptionStyleConfig;
  hookIntro: HookIntro | null;
  hookOffsetFrames: number;
}> = ({ captions, captionStyle, hookIntro, hookOffsetFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const styleCfg = captionStyle ?? DEFAULT_CAPTION_STYLE;

  const timelineFrame = frame - hookOffsetFrames;
  const activeSegment =
    timelineFrame >= 0
      ? captions.find(
          (c) => !c.isRetake && timelineFrame >= c.startFrame && timelineFrame <= c.endFrame,
        )
      : undefined;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {hookIntro && hookIntro.enabled && hookIntro.hookText && hookOffsetFrames > 0 ? (
        <Sequence from={0} durationInFrames={hookOffsetFrames} name="HookTitle">
          <div
            style={{
              position: 'absolute',
              left: '8%',
              right: '8%',
              top: '26%',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                padding: '12px 24px',
                borderRadius: 14,
                backgroundColor: 'rgba(13, 13, 15, 0.84)',
                border: '1px solid rgba(255,255,255,0.16)',
                color: '#F5F5F7',
                fontFamily: `"${styleCfg.headlineFontFamily || styleCfg.fontFamily}", "CMU", "LINE Seed Sans TH", "IBM Plex Sans Thai", sans-serif`,
                fontSize: Math.round(styleCfg.fontSize * 0.85),
                fontWeight: 700,
                textAlign: 'center',
                lineHeight: 1.25,
                transform: `scale(${(
                  0.92 +
                  spring({ frame, fps, config: { damping: 16, stiffness: 220 } }) * 0.08
                ).toFixed(3)})`,
              }}
            >
              {hookIntro.hookText}
            </div>
          </div>
        </Sequence>
      ) : null}

      {activeSegment ? (
        <CaptionSegmentView
          segment={activeSegment}
          styleCfg={styleCfg}
          hookOffsetFrames={hookOffsetFrames}
        />
      ) : null}
    </AbsoluteFill>
  );
};
