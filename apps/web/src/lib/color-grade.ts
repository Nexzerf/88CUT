import type { ClipGrade, ColorLook, TimelineJSON } from '@/types/timeline';
import type { FrameImage } from './bg-removal';

/**
 * Colour grading, in two halves like a colourist works:
 * 1. Correction – every clip gets its own white balance, exposure, contrast and
 *    saturation, so clips from different phones and places match.
 * 2. Look – one gentle style over the whole video.
 * The preview and the exporter run the same shader, so they show the same colours.
 */

// ── Measuring ─────────────────────────────────────────────────────────────────

/** Measured on the 18 finished CAMT clips (median of each value). */
const TARGET = { dark: 0.035, low: 0.105, mid: 0.5, high: 0.9, bright: 0.99, saturation: 0.314, skin: 0.55 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export interface PictureSample {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Face box in 0..1 of the picture, if one was found. */
  face?: { x: number; y: number; w: number; h: number };
}

const median = (v: number[]) => (v.length === 0 ? 0 : [...v].sort((a, b) => a - b)[v.length >> 1]);

/** Works out the correction for one clip from a few of its pictures. */
export function measureGrade(samples: PictureSample[]): ClipGrade | undefined {
  const px: Array<[number, number, number]> = [];
  const skin: Array<[number, number, number]> = [];
  for (const s of samples) {
    for (let i = 0; i < s.width * s.height; i++) {
      const c: [number, number, number] = [s.data[i * 4] / 255, s.data[i * 4 + 1] / 255, s.data[i * 4 + 2] / 255];
      px.push(c);
      if (!s.face) continue;
      const x = (i % s.width) / s.width - s.face.x;
      const y = Math.floor(i / s.width) / s.height - s.face.y;
      // The middle of the face box: cheeks and nose, no hair or background.
      if (x > s.face.w * 0.25 && x < s.face.w * 0.75 && y > s.face.h * 0.3 && y < s.face.h * 0.85) skin.push(c);
    }
  }
  if (px.length < 200) return undefined;

  // White balance from things that are nearly grey already (walls, shirts, paper).
  const greys = px.filter(([r, g, b]) => {
    const mx = Math.max(r, g, b);
    return mx - Math.min(r, g, b) < 0.22 * mx && mx > 0.25 && mx < 0.97;
  });
  const trust = clamp((greys.length / px.length - 0.02) / 0.15, 0, 1) * 0.75;
  const castR = median(greys.map(([r, g]) => Math.log((r + 0.01) / (g + 0.01)))) * trust;
  const castB = median(greys.map(([, g, b]) => Math.log((b + 0.01) / (g + 0.01)))) * trust;
  let red = Math.exp(-clamp(castR, -0.22, 0.22));
  let blue = Math.exp(-clamp(castB, -0.28, 0.28));
  let green = 1;
  const keep = luma(red, green, blue);
  red /= keep;
  green /= keep;
  blue /= keep;

  const level = px.map(([r, g, b]) => luma(r * red, g * green, b * blue)).sort((a, b) => a - b);
  const at = (q: number) => level[Math.min(level.length - 1, Math.floor(q * level.length))];
  const black = clamp((at(0.01) - TARGET.dark) * 0.85, 0, 0.1);
  const white = clamp(at(0.99) + (1 - TARGET.bright), 0.64, 1);
  const stretch = (v: number) => clamp((v - black) / (white - black), 0.001, 1);

  // Exposure follows the face when there is one; a bright wall must not darken a person.
  const ref = skin.length > 30 ? median(skin.map(([r, g, b]) => luma(r * red, g * green, b * blue))) : at(0.5);
  const goal = skin.length > 30 ? TARGET.skin : TARGET.mid;
  const strength = skin.length > 30 ? 0.65 : 0.35;
  const gamma = clamp(Math.pow(Math.log(goal) / Math.log(stretch(ref)), strength), 0.68, 1.22);

  const shown = (q: number) => Math.pow(stretch(at(q)), gamma);
  const spread = shown(0.95) - shown(0.05);
  const contrast = clamp((TARGET.high - TARGET.low - spread) * 0.9, -0.05, 0.38);

  const sat = px.reduce((a, [r, g, b]) => {
    const c = [r * red, g * green, b * blue];
    const mx = Math.max(...c);
    return a + (mx - Math.min(...c)) / (mx + 0.001);
  }, 0) / px.length;
  const saturation = clamp(1 + (TARGET.saturation / Math.max(0.08, sat) - 1) * 0.4, 0.92, 1.22);

  const r3 = (v: number) => Number(v.toFixed(3));
  return {
    red: r3(red), green: r3(green), blue: r3(blue),
    black: r3(black), white: r3(white), gamma: r3(gamma),
    contrast: r3(contrast), saturation: r3(saturation),
  };
}

// ── Applying ──────────────────────────────────────────────────────────────────

/** Tint added to shadows and highlights, extra contrast and extra saturation. */
const LOOKS: Record<ColorLook, { shadow: number[]; light: number[]; contrast: number; saturation: number }> = {
  clean: { shadow: [0.004, 0, 0.002], light: [0.01, 0.003, -0.01], contrast: 0.06, saturation: 1.04 },
  warm: { shadow: [0.014, 0.002, -0.01], light: [0.032, 0.012, -0.034], contrast: 0.06, saturation: 1.06 },
  cinema: { shadow: [-0.018, 0.004, 0.022], light: [0.03, 0.008, -0.026], contrast: 0.2, saturation: 1 },
};

const VERTEX = `
attribute vec2 p; varying vec2 uv;
void main() { uv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `
precision highp float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec3 balance; uniform vec4 tone; uniform vec2 sat; uniform vec3 shadow; uniform vec3 light; uniform float amount;
const vec3 L = vec3(.2126, .7152, .0722);
void main() {
  vec3 src = texture2D(tex, uv).rgb;
  vec3 c = clamp((src * balance - tone.x) / (tone.y - tone.x), 0., 1.);
  c = pow(c, vec3(tone.z));
  // S-curve: deeper shadows and brighter lights without clipping either end.
  c = mix(c, c * c * (3. - 2. * c), tone.w);
  float y = dot(c, L);
  float mx = max(c.r, max(c.g, c.b));
  float chroma = (mx - min(c.r, min(c.g, c.b))) / (mx + .001);
  // Colours that are strong already, and skin, take less of the boost.
  float skin = smoothstep(0., .08, c.r - c.g) * smoothstep(0., .05, c.g - c.b) * smoothstep(.65, .45, chroma);
  float boost = sat.x > 1. ? mix(sat.x, 1., max(chroma * .8, skin * .6)) : sat.x;
  c = mix(vec3(y), c, boost);
  c += shadow * (1. - smoothstep(0., .5, y)) * smoothstep(0., .08, y);
  c += light * smoothstep(.45, .95, y) * (1. - smoothstep(.93, 1., y));
  c = mix(src, clamp(c, 0., 1.), amount);
  gl_FragColor = vec4(mix(c, vec3(dot(c, L) * 1.04), sat.y), 1.);
}`;

interface Engine {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  set: (name: string, ...v: number[]) => void;
}

let engine: Engine | null | undefined;

function createEngine(): Engine | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const compile = (type: number, code: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, code);
    gl.compileShader(sh);
    return sh;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const where = new Map<string, WebGLUniformLocation | null>();
  const set = (name: string, ...v: number[]) => {
    if (!where.has(name)) where.set(name, gl.getUniformLocation(prog, name));
    const at = where.get(name)!;
    if (v.length === 1) gl.uniform1f(at, v[0]);
    else if (v.length === 2) gl.uniform2f(at, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(at, v[0], v[1], v[2]);
    else gl.uniform4f(at, v[0], v[1], v[2], v[3]);
  };
  canvas.addEventListener('webglcontextlost', () => {
    engine = undefined;
  });
  return { canvas, gl, set };
}

export interface GradeSettings {
  grade?: ClipGrade;
  look: ColorLook;
  /** 0 = untouched picture. */
  amount: number;
  /** 0..1 black and white. */
  mono: number;
}

/** What to do to a picture of this clip at a body frame, or null if nothing. */
export function gradeSettingsFor(timeline: TimelineJSON, grade: ClipGrade | undefined, bodyFrame: number): GradeSettings | null {
  const g = timeline.meta.grading;
  const amount = g?.enabled ? g.intensity : 0;
  let mono = 0;
  for (const f of timeline.fxEvents ?? []) {
    if (f.kind !== 'mono') continue;
    mono = Math.max(mono, Math.min(1, (bodyFrame - f.startFrame + 1) / 4, (f.endFrame - bodyFrame) / 4));
  }
  return amount > 0 || mono > 0 ? { grade, look: g?.look ?? 'clean', amount, mono } : null;
}

/**
 * Returns the graded picture. It lives on one shared canvas, so draw it before
 * asking for the next one. Without WebGL the picture comes back unchanged.
 */
export function gradeFrame(img: FrameImage, s: GradeSettings | null, maxLongSide = 2880): FrameImage {
  if (!s || img.width <= 0) return img;
  if (engine === undefined) engine = createEngine();
  if (!engine) return img;
  const { canvas, gl, set } = engine;
  const scale = Math.min(1, maxLongSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img.image as TexImageSource);
  } catch {
    return img;
  }
  const look = LOOKS[s.look];
  const g = s.grade;
  set('balance', g?.red ?? 1, g?.green ?? 1, g?.blue ?? 1);
  set('tone', g?.black ?? 0, g?.white ?? 1, g?.gamma ?? 1, (g?.contrast ?? 0) + look.contrast);
  set('sat', (g?.saturation ?? 1) * look.saturation, Math.max(0, s.mono));
  set('shadow', look.shadow[0], look.shadow[1], look.shadow[2]);
  set('light', look.light[0], look.light[1], look.light[2]);
  set('amount', s.amount);
  gl.viewport(0, 0, w, h);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  if (gl.isContextLost()) return img;
  return { image: canvas, width: w, height: h };
}
