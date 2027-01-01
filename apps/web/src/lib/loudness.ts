/** Loudness helpers (ITU-R BS.1770 integrated loudness, gated) plus a peak limiter. */

type Coeffs = [number, number, number, number, number]; // b0 b1 b2 a1 a2

// K-weighting filters for 48 kHz audio, straight from the specification.
const SHELF: Coeffs = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585];
const HIGHPASS: Coeffs = [1, -2, 1, -1.99004745483398, 0.99007225036621];

/**
 * Integrated loudness in LUFS of 48 kHz audio; -Infinity for silence.
 * `ranges` (seconds) limits the measurement to the parts that are actually used.
 */
export function measureLufs(buffer: AudioBuffer, ranges?: Array<[number, number]>): number {
  const sr = buffer.sampleRate;
  const hop = Math.round(sr * 0.1);
  const spans = (ranges ?? [[0, buffer.duration]]).map(([a, b]) => [
    Math.max(0, Math.floor(a * sr)),
    Math.min(buffer.length, Math.floor(b * sr)),
  ]);

  // Mean square per 100 ms hop, summed across channels.
  const hops: number[] = [];
  for (const [from, to] of spans) {
    const count = Math.floor((to - from) / hop);
    const acc = new Float64Array(count);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const x = buffer.getChannelData(c);
      let s1 = 0, s2 = 0, h1 = 0, h2 = 0;
      for (let k = 0; k < count; k++) {
        let sum = 0;
        const base = from + k * hop;
        for (let i = 0; i < hop; i++) {
          const v = x[base + i];
          const a = SHELF[0] * v + s1;
          s1 = SHELF[1] * v - SHELF[3] * a + s2;
          s2 = SHELF[2] * v - SHELF[4] * a;
          const b = HIGHPASS[0] * a + h1;
          h1 = HIGHPASS[1] * a - HIGHPASS[3] * b + h2;
          h2 = HIGHPASS[2] * a - HIGHPASS[4] * b;
          sum += b * b;
        }
        acc[k] += sum / hop;
      }
    }
    // A mono file plays in both speakers, which counts as twice the power.
    const mono = buffer.numberOfChannels === 1 ? 2 : 1;
    for (const v of acc) hops.push(v * mono);
  }

  const blocks: number[] = [];
  for (let i = 0; i + 4 <= hops.length; i++) {
    blocks.push((hops[i] + hops[i + 1] + hops[i + 2] + hops[i + 3]) / 4);
  }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const audible = blocks.filter((p) => p > 0 && lufs(p) > -70);
  if (audible.length === 0) return -Infinity;
  const gate = lufs(mean(audible)) - 10;
  const gated = audible.filter((p) => lufs(p) > gate);
  return lufs(mean(gated.length > 0 ? gated : audible));
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/** Applies gain in place, then keeps every peak under the ceiling with a smooth look-ahead. */
export function applyGainAndLimit(buffer: AudioBuffer, gain: number, ceiling = 0.89): void {
  const sr = buffer.sampleRate;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const block = Math.round(sr * 0.002);
  const blocks = Math.ceil(buffer.length / block);
  const need = new Float32Array(blocks + 1).fill(1);
  for (let b = 0; b < blocks; b++) {
    let peak = 0;
    const end = Math.min(buffer.length, (b + 1) * block);
    for (const ch of channels) {
      for (let i = b * block; i < end; i++) {
        const v = Math.abs(ch[i]) * gain;
        if (v > peak) peak = v;
      }
    }
    need[b] = peak > ceiling ? ceiling / peak : 1;
  }
  need[blocks] = need[blocks - 1];

  // Hold the minimum over ±1 block so the interpolated curve never exceeds what a block allows.
  const hold = new Float32Array(blocks + 1);
  for (let b = 0; b <= blocks; b++) {
    hold[b] = Math.min(need[Math.max(0, b - 1)], need[b]);
  }
  const attack = Math.exp(-1 / 2);
  const release = Math.exp(-1 / 40);
  for (let b = blocks - 1; b >= 0; b--) {
    hold[b] = Math.min(hold[b], 1 - (1 - hold[b + 1]) * attack);
  }
  for (let b = 1; b <= blocks; b++) {
    hold[b] = Math.min(hold[b], 1 - (1 - hold[b - 1]) * release);
  }

  for (const ch of channels) {
    for (let b = 0; b < blocks; b++) {
      const start = b * block;
      const end = Math.min(buffer.length, start + block);
      for (let i = start; i < end; i++) {
        const g = hold[b] + (hold[b + 1] - hold[b]) * ((i - start) / block);
        ch[i] = Math.max(-1, Math.min(1, ch[i] * gain * g));
      }
    }
  }
}
