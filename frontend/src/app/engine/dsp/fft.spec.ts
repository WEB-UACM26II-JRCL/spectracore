import { describe, it, expect } from 'vitest';
import { Radix2FFT } from './fft';
import { mulberry32 } from './test-signal';

describe('CA01: Radix-2 Cooley-Tukey FFT/IFFT', () => {
  it('satisfies Parseval theorem and reconstructs with RMS error < 1e-5', () => {
    const N = 2048;
    const fft = new Radix2FFT(N);
    const rng = mulberry32(42);
    const orig = new Float32Array(N);
    const re = new Float32Array(N);
    const im = new Float32Array(N);

    let timeEnergy = 0;
    for (let i = 0; i < N; i++) {
      const v =
        0.5 * Math.sin((2 * Math.PI * 17 * i) / N) +
        0.3 * Math.cos((2 * Math.PI * 113 * i) / N) +
        0.2 * (rng() * 2 - 1);
      orig[i] = v;
      re[i] = v;
      timeEnergy += v * v;
    }

    fft.forward(re, im);

    let freqEnergy = 0;
    for (let k = 0; k < N; k++) {
      freqEnergy += (re[k] * re[k] + im[k] * im[k]) / N;
    }
    expect(Math.abs(timeEnergy - freqEnergy) / timeEnergy).toBeLessThan(1e-5);

    fft.inverse(re, im);

    let sqErr = 0;
    for (let i = 0; i < N; i++) {
      const d = re[i] - orig[i];
      sqErr += d * d;
    }
    expect(Math.sqrt(sqErr / N)).toBeLessThan(1e-5);
  });
});
