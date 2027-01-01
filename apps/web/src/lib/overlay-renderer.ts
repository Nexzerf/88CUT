import type {
  CaptionSegment,
  CaptionWord,
  PopText,
  StickerEvent,
  StyleBlueprint,
  TimelineJSON,
} from '@/types/timeline';
import { joinThaiWords, splitHeadline } from './thai-text';
import { getTimelineSpan, springValue } from './timeline-math';

/**
 * Draws every graphic that sits on top of the footage: captions, titles, chapter
 * tags, stickers and the end card. Preview and export both call `drawOverlays`,
 * so the two can never disagree.
 *
 * The look is measured from the CAMT reference clips: white captions with a black
 * outline, keywords filled orange or purple inside a white outline, and a hard
 * black drop shadow down and to the right of everything.
 */

type CaptionStyle = StyleBlueprint['captionStyle'];

export const CAMT_ORANGE = '#FF6600';
export const CAMT_PURPLE = '#8566FF';
export const CAMT_RED = '#F0232B';
export const TONES = { orange: CAMT_ORANGE, purple: CAMT_PURPLE, red: CAMT_RED };

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  preset: 'camt-brand',
  fontFamily: 'CMU',
  headlineFontFamily: 'CMU',
  fontSize: 50,
  primaryColor: '#FFFFFF',
  highlightColor: CAMT_PURPLE,
  strokeColor: CAMT_ORANGE,
  positionYPercent: 79,
  maxWordsPerLine: 7,
};

export interface OverlayAssets {
  outroLogo?: CanvasImageSource & { width: number; height: number };
}

type Ctx = CanvasRenderingContext2D;

const EMOJI_STACK = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function fontStack(primary: string): string {
  return `"${primary}", "LINE Seed Sans TH", "CMU", -apple-system, "Noto Sans Thai", "Thonburi", sans-serif`;
}

function setFont(ctx: Ctx, sizePx: number, family: string, weight = 700) {
  ctx.font = `${weight} ${Math.max(1, sizePx).toFixed(2)}px ${fontStack(family)}`;
}

/** Fonts must be loaded explicitly: a canvas silently uses a fallback otherwise. */
export async function ensureOverlayFonts(timeline: TimelineJSON): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const style = timeline.meta.captionStyle ?? DEFAULT_CAPTION_STYLE;
  const families = new Set([style.fontFamily, style.headlineFontFamily, 'CMU', 'LINE Seed Sans TH']);
  await Promise.all(
    Array.from(families).flatMap((f) =>
      [700, 800].map((w) => document.fonts.load(`${w} 48px "${f}"`, 'กขABCที่นี้').catch(() => [])),
    ),
  );
}

interface TextPaint {
  fill: string;
  outline?: string;
  outlineWidth?: number;
  shadow?: { dx: number; dy: number; color: string };
}

/** Outlined text with a hard offset shadow, the signature of the reference clips. */
function paintText(ctx: Ctx, text: string, x: number, y: number, paint: TextPaint) {
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const lw = (paint.outlineWidth ?? 0) * 2;
  if (paint.shadow) {
    ctx.fillStyle = paint.shadow.color;
    ctx.strokeStyle = paint.shadow.color;
    if (lw > 0) {
      ctx.lineWidth = lw;
      ctx.strokeText(text, x + paint.shadow.dx, y + paint.shadow.dy);
    }
    ctx.fillText(text, x + paint.shadow.dx, y + paint.shadow.dy);
  }
  if (paint.outline && lw > 0) {
    ctx.strokeStyle = paint.outline;
    ctx.lineWidth = lw;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = paint.fill;
  ctx.fillText(text, x, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

interface CaptionRun {
  text: string;
  words: CaptionWord[];
  highlight: boolean;
  width: number;
  size: number;
}

interface CaptionLine {
  runs: CaptionRun[];
  width: number;
  size: number;
}

function captionWords(segment: CaptionSegment): CaptionWord[] {
  if (segment.words.length > 0) return segment.words.filter((w) => !w.isFiller && w.word.trim());
  const text = segment.text.trim();
  return text
    ? [
        {
          word: text,
          startFrame: segment.startFrame,
          endFrame: segment.endFrame,
          isHighlight: false,
          isFiller: false,
        },
      ]
    : [];
}

/** Adds the space that Thai–Latin boundaries need when two runs meet on one line. */
function runGap(prev: CaptionRun, next: CaptionRun): string {
  const glued = `${prev.words[prev.words.length - 1].word}${next.words[0].word}`;
  const joined = joinThaiWords([prev.words[prev.words.length - 1].word, next.words[0].word]);
  return joined.length > glued.replace(/\s+/g, '').length ? ' ' : '';
}

function layoutCaption(
  ctx: Ctx,
  words: CaptionWord[],
  size: number,
  highlightScale: number,
  family: string,
  weight: number,
  maxWidth: number,
  splitOnHighlight: boolean,
): CaptionLine[] {
  const measure = (ws: CaptionWord[], highlight: boolean): CaptionRun => {
    const s = highlight ? size * highlightScale : size;
    setFont(ctx, s, family, weight);
    const text = joinThaiWords(ws.map((w) => w.word));
    return { text, words: ws, highlight, size: s, width: ctx.measureText(text).width };
  };

  const groups: CaptionRun[] = [];
  for (const w of words) {
    const last = groups[groups.length - 1];
    if (last && last.highlight === Boolean(w.isHighlight)) last.words.push(w);
    else groups.push({ text: '', words: [w], highlight: Boolean(w.isHighlight), size, width: 0 });
  }
  const runs = groups.map((g) => measure(g.words, g.highlight));

  setFont(ctx, size, family, weight);
  const spaceW = ctx.measureText(' ').width;
  const lineWidth = (rs: CaptionRun[]) =>
    rs.reduce((acc, r, i) => acc + r.width + (i > 0 && runGap(rs[i - 1], r) ? spaceW : 0), 0);

  const total = lineWidth(runs);
  const toLine = (rs: CaptionRun[]): CaptionLine => ({
    runs: rs,
    width: lineWidth(rs),
    size: Math.max(...rs.map((r) => r.size)),
  });

  // Reference look: a white lead-in line, then the keyword line in colour.
  if (splitOnHighlight && runs.length === 2 && total > maxWidth * 0.62 && runs.every((r) => r.width <= maxWidth)) {
    return runs.map((r) => toLine([r]));
  }
  if (total <= maxWidth) return [toLine(runs)];

  const wrapAt = (limit: number): CaptionWord[][] => {
    const out: CaptionWord[][] = [[]];
    for (const w of words) {
      const cur = out[out.length - 1];
      const next = [...cur, w];
      if (cur.length > 0 && measure(next, next.some((x) => x.isHighlight)).width > limit) out.push([w]);
      else cur.push(w);
    }
    return out;
  };
  // The fewest lines that fit, and among those the most even ones.
  let lines = wrapAt(maxWidth);
  const fewest = lines.length;
  for (let limit = total / fewest; limit < maxWidth; limit += maxWidth * 0.05) {
    const even = wrapAt(limit);
    if (even.length <= fewest) {
      lines = even;
      break;
    }
  }
  return lines.map((ws) => {
    const sub: CaptionRun[] = [];
    for (const w of ws) {
      const last = sub[sub.length - 1];
      if (last && last.highlight === Boolean(w.isHighlight)) last.words.push(w);
      else sub.push({ text: '', words: [w], highlight: Boolean(w.isHighlight), size, width: 0 });
    }
    return toLine(sub.map((r) => measure(r.words, r.highlight)));
  });
}

function drawCaption(
  ctx: Ctx,
  segment: CaptionSegment,
  index: number,
  frame: number,
  fps: number,
  style: CaptionStyle,
  u: number,
  W: number,
  H: number,
) {
  const words = captionWords(segment);
  if (words.length === 0) return;

  const isCamt = style.preset === 'camt-brand';
  const isBox = style.preset === 'minimal-box';
  const weight = isCamt || isBox ? 700 : 800;
  const maxWidth = W * 0.84;
  const accent = isCamt ? (index % 2 === 0 ? style.strokeColor : style.highlightColor) : style.highlightColor;
  const kinetic = style.preset === 'kinetic-word';

  let shown = words;
  if (kinetic) {
    shown = [
      words.find((w) => frame >= w.startFrame && frame < w.endFrame) ??
        [...words].reverse().find((w) => frame >= w.startFrame) ??
        words[0],
    ];
  }

  let size = style.fontSize * u * (kinetic ? 1.3 : 1);
  let lines = layoutCaption(ctx, shown, size, isCamt ? 1.14 : 1, style.fontFamily, weight, maxWidth, isCamt);
  const widest = Math.max(...lines.map((l) => l.width));
  if (widest > maxWidth || lines.length > 3) {
    size *= Math.max(0.55, Math.min(maxWidth / widest, lines.length > 3 ? 3 / lines.length : 1));
    lines = layoutCaption(ctx, shown, size, isCamt ? 1.14 : 1, style.fontFamily, weight, maxWidth, isCamt);
  }

  // Frame 0 is the cover picture on social apps, so text there starts already on screen.
  const entry = springValue(frame - segment.startFrame + (segment.startFrame === 0 ? 6 : 1), fps, { stiffness: 380, damping: 24, mass: 0.55 });
  const pop = 0.9 + 0.1 * entry;
  const lineHeights = lines.map((l) => l.size * 1.34);
  const blockH = lineHeights.reduce((a, b) => a + b, 0);
  // Grow upwards past two lines so text never runs under the app's bottom bar.
  const cy = Math.min((style.positionYPercent / 100) * H, H * 0.9 - blockH / 2);

  ctx.save();
  ctx.globalAlpha = Math.min(1, 0.35 + entry);
  ctx.translate(W / 2, cy);
  ctx.scale(pop, pop);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  let top = -blockH / 2;
  setFont(ctx, size, style.fontFamily, weight);
  const spaceW = ctx.measureText(' ').width;

  lines.forEach((line, li) => {
    const baseline = top + lineHeights[li] * 0.72;
    let x = -line.width / 2;

    if (isBox) {
      const padX = size * 0.42;
      roundRect(ctx, x - padX, top + size * 0.02, line.width + padX * 2, lineHeights[li] - size * 0.04, size * 0.26);
      ctx.fillStyle = 'rgba(13, 13, 15, 0.82)';
      ctx.fill();
    }

    line.runs.forEach((run, ri) => {
      if (ri > 0 && runGap(line.runs[ri - 1], run)) x += spaceW;
      setFont(ctx, run.size, style.fontFamily, weight);
      const colored = run.highlight && !kinetic;
      const s = run.size;

      if (isCamt) {
        paintText(ctx, run.text, x, baseline, {
          fill: colored ? accent : style.primaryColor,
          outline: colored ? '#FFFFFF' : '#0B0B0D',
          outlineWidth: s * (colored ? 0.085 : 0.075),
          shadow: { dx: s * 0.06, dy: s * 0.075, color: colored ? '#0B0B0D' : 'rgba(0,0,0,0.9)' },
        });
      } else if (isBox) {
        paintText(ctx, run.text, x, baseline, { fill: colored ? accent : style.primaryColor });
      } else {
        paintText(ctx, run.text, x, baseline, {
          fill: colored ? accent : style.primaryColor,
          outline: style.strokeColor,
          outlineWidth: s * (style.preset === 'bold-stroke' ? 0.13 : 0.08),
          shadow: { dx: 0, dy: s * 0.07, color: 'rgba(0,0,0,0.55)' },
        });
        // Karaoke pass: re-paint the word being spoken in the highlight colour.
        const activeIdx = run.words.findIndex((w) => frame >= w.startFrame && frame < w.endFrame);
        if (activeIdx >= 0 && !colored) {
          const before = ctx.measureText(joinThaiWords(run.words.slice(0, activeIdx).map((w) => w.word))).width;
          const upto = ctx.measureText(joinThaiWords(run.words.slice(0, activeIdx + 1).map((w) => w.word))).width;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x + before, baseline - s * 1.2, upto - before, s * 1.7);
          ctx.clip();
          ctx.fillStyle = accent;
          ctx.fillText(run.text, x, baseline);
          ctx.restore();
        }
      }
      x += run.width;
    });
    top += lineHeights[li];
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Titles, chapter tags, stickers
// ---------------------------------------------------------------------------

/** White radial streaks at the frame edges, used on the reference clips' openings. */
function drawSpeedLines(ctx: Ctx, frame: number, alpha: number, W: number, H: number) {
  const phase = Math.floor(frame / 2);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#FFFFFF';
  const cx = W / 2;
  const cy = H / 2;
  const outer = Math.hypot(W, H) * 0.52;
  for (let i = 0; i < 46; i++) {
    const jitter = Math.sin(i * 12.9898 + phase * 78.233) * 43758.5453;
    const rnd = jitter - Math.floor(jitter);
    const angle = ((i + rnd * 0.7) / 46) * Math.PI * 2;
    // Keep the speaker clear: streaks only live near the top and bottom corners.
    if (Math.abs(Math.sin(angle)) < 0.5) continue;
    const inner = outer * (0.72 + rnd * 0.16);
    const half = 0.0035 + rnd * 0.006;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle - half) * outer, cy + Math.sin(angle - half) * outer);
    ctx.lineTo(cx + Math.cos(angle + half) * outer, cy + Math.sin(angle + half) * outer);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawHeadline(
  ctx: Ctx,
  text: string,
  local: number,
  duration: number,
  fps: number,
  cx: number,
  cy: number,
  style: CaptionStyle,
  u: number,
  W: number,
) {
  const isCamt = style.preset === 'camt-brand';
  const [a, b] = text.includes('\n')
    ? (text.split('\n', 2).map((t) => t.trim()) as [string, string])
    : splitHeadline(text);
  const family = style.headlineFontFamily || 'CMU';
  const base = 84 * u;
  const maxWidth = W * 0.86;

  const fit = (t: string, want: number) => {
    setFont(ctx, want, family);
    const w = ctx.measureText(t).width;
    return w > maxWidth ? (want * maxWidth) / w : want;
  };
  const rows = [
    { text: a, color: isCamt ? CAMT_ORANGE : style.highlightColor, size: fit(a, base) },
    ...(b ? [{ text: b, color: isCamt ? CAMT_PURPLE : '#FFFFFF', size: fit(b, base) }] : []),
  ].filter((r) => r.text);
  if (rows.length === 0) return;

  const out = Math.max(0, Math.min(1, (duration - local) / 5));
  const heights = rows.map((r) => r.size * 1.3);
  let top = -heights.reduce((x, y) => x + y, 0) / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  rows.forEach((row, i) => {
    const enter = springValue(local - i * 4 + 1, fps, { stiffness: 300, damping: 19, mass: 0.65 });
    if (enter > 0.001) {
      const baseline = top + heights[i] * 0.74;
      ctx.save();
      ctx.globalAlpha = Math.min(1, enter * 1.8) * out;
      ctx.translate(0, baseline - row.size * 0.35);
      const sc = 0.7 + 0.3 * enter;
      ctx.scale(sc, sc);
      setFont(ctx, row.size, family);
      paintText(ctx, row.text, 0, row.size * 0.35, {
        fill: row.color,
        outline: isCamt || i === 0 ? '#FFFFFF' : '#0B0B0D',
        outlineWidth: row.size * 0.085,
        shadow: { dx: row.size * 0.06, dy: row.size * 0.075, color: '#0B0B0D' },
      });
      ctx.restore();
    }
    top += heights[i];
  });
  ctx.restore();
}

/** While a caption is shown large, the small copy of the same words steps aside. */
function shownAsNote(items: PopText[], cap: CaptionSegment, frame: number): boolean {
  const bare = (t: string) => t.replace(/\s+/g, '');
  const text = bare(cap.text);
  return items.some((p) => {
    if (p.animation !== 'camt-note' || frame < p.startFrame || frame >= p.endFrame) return false;
    const note = bare(p.text);
    return text.includes(note) && note.length >= text.length * 0.6;
  });
}

/** Key words at chest height, in colour, while the small captions run on below. */
function drawNote(
  ctx: Ctx,
  item: PopText,
  local: number,
  duration: number,
  cx: number,
  cy: number,
  style: CaptionStyle,
  u: number,
  W: number,
) {
  const family = style.headlineFontFamily || 'CMU';
  const maxWidth = W * 0.86;
  let size = 66 * u;
  setFont(ctx, size, family);
  const whole = item.text.replace(/\n/g, ' ');
  const rows =
    ctx.measureText(whole).width > maxWidth * 1.15
      ? (item.text.includes('\n') ? item.text.split('\n', 2) : splitHeadline(whole)).filter(Boolean)
      : [whole];
  const widest = Math.max(...rows.map((r) => ctx.measureText(r).width));
  if (widest > maxWidth) size *= maxWidth / widest;
  setFont(ctx, size, family);

  const enter = Math.min(1, (local + 1) / 5);
  const ease = 1 - (1 - enter) ** 3;
  const out = Math.max(0, Math.min(1, (duration - local) / 4));
  ctx.save();
  ctx.globalAlpha = Math.min(enter, out);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.translate(cx, cy + (1 - ease) * 34 * u);
  rows.forEach((row, i) => {
    paintText(ctx, row, 0, (i - (rows.length - 1) / 2) * size * 1.28 + size * 0.34, {
      fill: TONES[item.tone ?? 'orange'],
      outline: '#FFFFFF',
      outlineWidth: size * 0.085,
      shadow: { dx: size * 0.06, dy: size * 0.075, color: '#0B0B0D' },
    });
  });
  ctx.restore();
}

function drawPopText(
  ctx: Ctx,
  item: PopText,
  frame: number,
  fps: number,
  style: CaptionStyle,
  u: number,
  W: number,
  H: number,
) {
  const local = frame - item.startFrame;
  const duration = Math.max(1, item.endFrame - item.startFrame);
  const cx = (item.xPercent / 100) * W;
  const cy = (item.yPercent / 100) * H;

  if (item.animation === 'camt-title') {
    if (item.startFrame < 15 && local < 20) {
      drawSpeedLines(ctx, local, 0.85 * Math.min(1, (20 - local) / 6), W, H);
    }
    const early = item.startFrame === 0 ? 6 : 0;
    drawHeadline(ctx, item.text, local + early, duration + early, fps, cx, cy, style, u, W);
    return;
  }

  if (item.animation === 'camt-note') {
    drawNote(ctx, item, local, duration, cx, cy, style, u, W);
    return;
  }

  const family = style.headlineFontFamily || 'CMU';
  const out = Math.max(0, Math.min(1, (duration - local) / 6));
  const enter = springValue(local + 1, fps, { stiffness: 260, damping: 22, mass: 0.6 });
  const isTag = item.animation === 'camt-pill';
  let size = (isTag ? 46 : 46) * u;
  setFont(ctx, size, family);
  const text = item.text.replace(/\n/g, ' ');
  const maxText = W * 0.78;
  const rawW = ctx.measureText(text).width;
  if (rawW > maxText) size *= maxText / rawW;
  setFont(ctx, size, family);
  const tw = ctx.measureText(text).width;
  const padX = size * 0.72;
  const bw = tw + padX * 2;
  const bh = size * (isTag ? 1.95 : 1.8);

  ctx.save();
  ctx.globalAlpha = Math.min(1, enter * 1.6) * out;
  ctx.translate(cx, cy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (isTag) {
    // Flat orange label that wipes open from the left, as in the chapter cards.
    const reveal = Math.min(1, enter);
    ctx.beginPath();
    ctx.rect(-bw / 2, -bh, bw * reveal, bh * 2);
    ctx.clip();
    ctx.fillStyle = TONES[item.tone ?? 'orange'];
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    paintText(ctx, text, 0, size * 0.34, {
      fill: '#FFFFFF',
      outline: 'rgba(0,0,0,0.55)',
      outlineWidth: size * 0.025,
      shadow: { dx: size * 0.035, dy: size * 0.045, color: 'rgba(0,0,0,0.55)' },
    });
  } else {
    if (item.animation === 'spring-pop') ctx.scale(0.55 + 0.45 * enter, 0.55 + 0.45 * enter);
    else if (item.animation === 'slide-up') ctx.translate(0, (1 - enter) * 40 * u);
    else if (item.animation === 'stamp') {
      ctx.rotate(-0.035);
      ctx.scale(1.65 - 0.65 * enter, 1.65 - 0.65 * enter);
    }
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, size * 0.36);
    ctx.fillStyle = 'rgba(13, 13, 15, 0.86)';
    ctx.fill();
    paintText(ctx, text, 0, size * 0.34, { fill: '#FFFFFF' });
  }
  ctx.restore();
}

function drawSticker(
  ctx: Ctx,
  st: StickerEvent,
  frame: number,
  fps: number,
  family: string,
  u: number,
  W: number,
  H: number,
) {
  const local = frame - st.startFrame;
  const duration = Math.max(1, st.endFrame - st.startFrame);
  const spr = springValue(local + 1, fps, { stiffness: 260, damping: 13, mass: 0.7 });
  const t = local / fps;
  let scale = 0.2 + 0.8 * spr;
  let rot = st.rotation;
  let dy = 0;
  if (st.animation === 'wiggle') rot += Math.sin(t * Math.PI * 5.5) * 9;
  else if (st.animation === 'float') dy = Math.sin(t * Math.PI * 2.5) * 14 * u;
  else if (st.animation === 'spin-in') rot += -180 * (1 - Math.min(1, spr));
  else if (st.animation === 'stamp') {
    scale = 2 - springValue(local + 1, fps, { stiffness: 320, damping: 22, mass: 0.5 });
  }

  ctx.save();
  ctx.globalAlpha = Math.min(1, (local + 1) / 3) * Math.max(0, Math.min(1, (duration - local) / 6));
  ctx.translate((st.xPercent / 100) * W, (st.yPercent / 100) * H + dy);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(st.scale * scale, st.scale * scale);
  ctx.textAlign = 'center';
  if (st.kind === 'emoji') {
    const size = 124 * u;
    ctx.font = `${size.toFixed(1)}px ${EMOJI_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 18 * u;
    ctx.shadowOffsetY = 8 * u;
    ctx.fillStyle = '#000000';
    ctx.fillText(st.content, 0, 0);
  } else {
    const size = 44 * u;
    setFont(ctx, size, family);
    const tw = ctx.measureText(st.content).width;
    const bw = tw + size * 1.3;
    const bh = size * 1.9;
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 20 * u;
    ctx.shadowOffsetY = 8 * u;
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, size * 0.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    const b = 5 * u;
    roundRect(ctx, -bw / 2 + b, -bh / 2 + b, bw - b * 2, bh - b * 2, size * 0.42);
    ctx.fillStyle = st.color || CAMT_ORANGE;
    ctx.fill();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(st.content, 0, size * 0.34);
  }
  ctx.restore();
}

function drawOutro(ctx: Ctx, local: number, fps: number, assets: OverlayAssets, W: number, H: number) {
  ctx.save();
  ctx.globalAlpha = Math.min(1, (local + 1) / 5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  const logo = assets.outroLogo;
  if (logo && logo.width > 0) {
    const enter = springValue(local - 1, fps, { stiffness: 170, damping: 19, mass: 0.8 });
    const aspect = logo.height / logo.width;
    const box = Math.min(W * 0.56, (H * 0.4) / aspect);
    const w = box * (0.86 + 0.14 * enter);
    ctx.globalAlpha = Math.min(1, enter * 1.5);
    ctx.drawImage(logo, (W - w) / 2, (H - w * aspect) / 2, w, w * aspect);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------

/** Last caption that has started and not ended: overlapping segments never stack. */
function activeCaption(captions: CaptionSegment[], frame: number): [CaptionSegment, number] | null {
  for (let i = captions.length - 1; i >= 0; i--) {
    const c = captions[i];
    if (!c.isRetake && frame >= c.startFrame && frame < c.endFrame) return [c, i];
  }
  return null;
}

/** Paints all graphics for one global frame on a canvas of any size. */
export function drawOverlays(
  ctx: Ctx,
  timeline: TimelineJSON,
  globalFrame: number,
  W: number,
  H: number,
  assets: OverlayAssets = {},
): void {
  const span = getTimelineSpan(timeline);
  const { fps, hookFrames, outroStart } = span;
  const style = timeline.meta.captionStyle ?? DEFAULT_CAPTION_STYLE;
  // One unit = one pixel of the 1080-wide vertical design (landscape scales by height).
  const u = W < H ? W / 1080 : (H / 1080) * 0.92;

  if (span.outroFrames > 0 && globalFrame >= outroStart) {
    drawOutro(ctx, globalFrame - outroStart, fps, assets, W, H);
    return;
  }

  if (hookFrames > 0 && globalFrame < hookFrames) {
    const text = timeline.hookIntro?.hookText.trim();
    if (globalFrame < 20) drawSpeedLines(ctx, globalFrame, 0.85 * Math.min(1, (20 - globalFrame) / 6), W, H);
    if (text) drawHeadline(ctx, text, globalFrame, hookFrames, fps, W / 2, H * 0.2, style, u, W);
    return;
  }

  const frame = globalFrame - hookFrames;
  for (const fx of timeline.fxEvents ?? []) {
    if (fx.kind !== 'speed-lines' || frame < fx.startFrame || frame >= fx.endFrame) continue;
    drawSpeedLines(ctx, frame, 0.8 * Math.min(1, (fx.endFrame - frame) / 5), W, H);
  }
  const active = activeCaption(timeline.captions, frame);
  const cap = active && shownAsNote(timeline.popTexts, active[0], frame) ? null : active;
  if (cap) drawCaption(ctx, cap[0], cap[1], frame, fps, style, u, W, H);

  for (const pt of timeline.popTexts) {
    if (frame >= pt.startFrame && frame < pt.endFrame) drawPopText(ctx, pt, frame, fps, style, u, W, H);
  }
  for (const st of timeline.stickers ?? []) {
    if (frame >= st.startFrame && frame < st.endFrame) {
      drawSticker(ctx, st, frame, fps, style.headlineFontFamily || 'CMU', u, W, H);
    }
  }
}
