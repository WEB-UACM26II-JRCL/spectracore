import { describe, it, expect } from 'vitest';
import { computeIstft, computeStft } from './stft';
import { processSpectrum } from './spectral-processor';
import { SpectralMask } from './types';

function measureToneDb(signal: Float32Array, fs: number, targetHz: number): number {
  const start = 4096;
  const end = signal.length - 4096;
  const len = end - start;
  let cosSum = 0;
  let sinSum = 0;
  for (let i = start; i < end; i++) {
    const angle = (2 * Math.PI * targetHz * i) / fs;
    cosSum += signal[i] * Math.cos(angle);
    sinSum += signal[i] * Math.sin(angle);
  }
  return 20 * Math.log10((2 / len) * Math.hypot(cosSum, sinSum) + 1e-12);
}

describe('CA03: Spectral mask selectivity', () => {
  it('attenuates 60 Hz by >= 24 dB while altering 1000 Hz by < 0.5 dB', () => {
    const fs = 48000;
    const signal = new Float32Array(fs);
    for (let i = 0; i < fs; i++) {
      const t = i / fs;
      signal[i] = 0.4 * Math.sin(2 * Math.PI * 60 * t) + 0.4 * Math.sin(2 * Math.PI * 1000 * t);
    }

    const before60 = measureToneDb(signal, fs, 60);
    const before1k = measureToneDb(signal, fs, 1000);

    const mask: SpectralMask = {
      id: 'm1',
      label: '60Hz notch',
      tStart: 0,
      tEnd: 1,
      fLowHz: 45,
      fHighHz: 75,
      gainDb: -48,
      featherBins: 3,
      enabled: true,
    };

    const out = computeIstft(processSpectrum(computeStft(signal, fs, 2048, 512), [mask], null));
    expect(before60 - measureToneDb(out, fs, 60)).toBeGreaterThanOrEqual(24);
    expect(Math.abs(before1k - measureToneDb(out, fs, 1000))).toBeLessThan(0.5);
  });
});
