import { describe, it, expect } from 'vitest';
import { computeIstft, computeStft } from './stft';
import { processSpectrum } from './spectral-processor';
import { mulberry32 } from './test-signal';

function computeSnrDb(clean: Float32Array, test: Float32Array, start: number, end: number): number {
  let sigPow = 0;
  let errPow = 0;
  for (let i = start; i < end; i++) {
    sigPow += clean[i] * clean[i];
    const d = test[i] - clean[i];
    errPow += d * d;
  }
  return 10 * Math.log10(sigPow / (errPow + 1e-12));
}

describe('CA04: Wiener spectral subtraction SNR gain', () => {
  it('improves SNR by >= 8 dB on stationary broadband noise', () => {
    const fs = 48000;
    const len = fs * 2;
    const rng = mulberry32(999);
    const clean = new Float32Array(len);
    const noisy = new Float32Array(len);

    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const tone =
        t >= 0.7
          ? 0.35 * Math.sin(2 * Math.PI * 440 * t) + 0.25 * Math.sin(2 * Math.PI * 880 * t)
          : 0;
      const noise = 0.08 * (rng() * 2 - 1);
      clean[i] = tone;
      noisy[i] = tone + noise;
    }

    const evalStart = Math.round(0.8 * fs);
    const evalEnd = Math.round(1.8 * fs);
    const snrBefore = computeSnrDb(clean, noisy, evalStart, evalEnd);

    const restored = computeIstft(
      processSpectrum(computeStft(noisy, fs, 2048, 512), [], {
        enabled: true,
        alpha: 2.0,
        beta: 0.04,
        noiseStartSec: 0.05,
        noiseEndSec: 0.55,
        smoothing: 0.4,
      }),
    );
    expect(computeSnrDb(clean, restored, evalStart, evalEnd) - snrBefore).toBeGreaterThanOrEqual(8);
  });
});
