import { describe, it, expect } from 'vitest';
import { computeIstft, computeStft } from './stft';

describe('CA02: STFT -> WOLA unity-gain reconstruction', () => {
  it('reconstructs signal with peak error < 1e-4 using periodic Hann 75% overlap', () => {
    const fs = 48000;
    const len = 16384;
    const signal = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      signal[i] = 0.6 * Math.sin(2 * Math.PI * 440 * t) + 0.3 * Math.sin(2 * Math.PI * 1760 * t);
    }

    const reconstructed = computeIstft(computeStft(signal, fs, 2048, 512));
    let maxErr = 0;
    for (let i = 2048; i < len - 2048; i++) {
      maxErr = Math.max(maxErr, Math.abs(reconstructed[i] - signal[i]));
    }
    expect(maxErr).toBeLessThan(1e-4);
  });
});
