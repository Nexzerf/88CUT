/** Small FFT for sizes of the form odd × 2^m (512 for speech features, 960 for noise removal). */
export class FFT {
  private readonly m: number;
  private readonly r: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint16Array;
  private readonly tr: Float64Array;
  private readonly ti: Float64Array;

  constructor(readonly n: number) {
    let r = n;
    while (r % 2 === 0) r /= 2;
    this.r = r;
    this.m = n / r;
    this.cos = new Float64Array(n);
    this.sin = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    const bits = Math.log2(this.m);
    this.rev = new Uint16Array(this.m);
    for (let i = 0; i < this.m; i++) {
      let x = i;
      let y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      this.rev[i] = y;
    }
    this.tr = new Float64Array(n);
    this.ti = new Float64Array(n);
  }

  /** In-place forward transform. */
  forward(re: Float64Array, im: Float64Array): void {
    const { n, m, r, cos, sin, rev, tr, ti } = this;
    for (let s = 0; s < r; s++) {
      const base = s * m;
      for (let i = 0; i < m; i++) {
        const from = rev[i] * r + s;
        tr[base + i] = re[from];
        ti[base + i] = im[from];
      }
      for (let size = 2; size <= m; size *= 2) {
        const half = size / 2;
        const step = n / size;
        for (let a = base; a < base + m; a += size) {
          for (let k = 0; k < half; k++) {
            const wr = cos[k * step];
            const wi = sin[k * step];
            const p = a + k;
            const q = p + half;
            const xr = tr[q] * wr - ti[q] * wi;
            const xi = tr[q] * wi + ti[q] * wr;
            tr[q] = tr[p] - xr;
            ti[q] = ti[p] - xi;
            tr[p] += xr;
            ti[p] += xi;
          }
        }
      }
    }
    if (r === 1) {
      re.set(tr);
      im.set(ti);
      return;
    }
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      const col = k % m;
      for (let s = 0; s < r; s++) {
        const w = (s * k) % n;
        const xr = tr[s * m + col];
        const xi = ti[s * m + col];
        sr += xr * cos[w] - xi * sin[w];
        si += xr * sin[w] + xi * cos[w];
      }
      re[k] = sr;
      im[k] = si;
    }
  }

  /** In-place inverse transform, scaled by 1/n. */
  inverse(re: Float64Array, im: Float64Array): void {
    this.forward(im, re);
    for (let i = 0; i < this.n; i++) {
      re[i] /= this.n;
      im[i] /= this.n;
    }
  }
}
