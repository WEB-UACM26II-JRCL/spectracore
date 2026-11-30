export class Radix2FFT {
  readonly size: number;
  private readonly bitRev: Uint32Array;
  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT size must be a power of 2 >= 2, received ${size}`);
    }
    this.size = size;
    const bits = Math.round(Math.log2(size));
    this.bitRev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let x = i;
      let rev = 0;
      for (let b = 0; b < bits; b++) {
        rev = (rev << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = rev;
    }

    const half = size >> 1;
    this.cosTable = new Float32Array(half);
    this.sinTable = new Float32Array(half);
    for (let k = 0; k < half; k++) {
      const angle = (2 * Math.PI * k) / size;
      this.cosTable[k] = Math.cos(angle);
      this.sinTable[k] = Math.sin(angle);
    }
  }

  forward(re: Float32Array, im: Float32Array): void {
    this.transform(re, im, false);
  }

  inverse(re: Float32Array, im: Float32Array): void {
    this.transform(re, im, true);
    const invN = 1 / this.size;
    for (let i = 0; i < this.size; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }

  private transform(re: Float32Array, im: Float32Array, isInverse: boolean): void {
    const n = this.size;
    const bitRev = this.bitRev;
    for (let i = 0; i < n; i++) {
      const j = bitRev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }

    const cosTable = this.cosTable;
    const sinTable = this.sinTable;
    const sign = isInverse ? 1 : -1;

    for (let step = 2; step <= n; step <<= 1) {
      const half = step >> 1;
      const tableStep = n / step;
      for (let i = 0; i < n; i += step) {
        for (let j = 0, k = 0; j < half; j++, k += tableStep) {
          const wr = cosTable[k];
          const wi = sign * sinTable[k];
          const idx1 = i + j;
          const idx2 = idx1 + half;

          const xr = re[idx2];
          const xi = im[idx2];
          const tr = xr * wr - xi * wi;
          const ti = xr * wi + xi * wr;

          re[idx2] = re[idx1] - tr;
          im[idx2] = im[idx1] - ti;
          re[idx1] += tr;
          im[idx1] += ti;
        }
      }
    }
  }
}
