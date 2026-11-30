import { describe, it, expect } from 'vitest';
import { measureLufs } from './lufs';

describe('CA05: ITU-R BS.1770-4 LUFS loudness meter', () => {
  it('measures -20.00 LUFS (±0.15 LU) for a 1 kHz mono sine at -20 dBFS RMS', () => {
    const fs = 48000;
    const sine = new Float32Array(fs * 3);
    const amp = Math.SQRT2 * Math.pow(10, -20 / 20);
    for (let i = 0; i < sine.length; i++) {
      sine[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / fs);
    }

    const res = measureLufs([sine], fs);
    expect(res.integrated).toBeGreaterThanOrEqual(-20.15);
    expect(res.integrated).toBeLessThanOrEqual(-19.85);
    expect(res.truePeakDb).toBeCloseTo(-16.99, 1);
  });

  it('scales by +3.01 LU for stereo and gates silence to -Infinity', () => {
    const fs = 48000;
    const sine = new Float32Array(fs * 2);
    const amp = Math.SQRT2 * Math.pow(10, -20 / 20);
    for (let i = 0; i < sine.length; i++) {
      sine[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / fs);
    }

    const stereo = measureLufs([sine, sine], fs);
    expect(stereo.integrated).toBeGreaterThanOrEqual(-17.15);
    expect(stereo.integrated).toBeLessThanOrEqual(-16.85);
    expect(measureLufs([new Float32Array(fs * 2)], fs).integrated).toBe(-Infinity);
  });
});
