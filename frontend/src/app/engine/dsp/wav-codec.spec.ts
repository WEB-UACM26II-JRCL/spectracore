import { describe, it, expect } from 'vitest';
import { decodeWavPcm16, encodeWavPcm16 } from './wav-codec';

describe('CA06: RIFF/WAVE PCM 16-bit binary codec', () => {
  it('encodes valid RIFF headers, clips safely, and round-trips within 16-bit error', () => {
    const fs = 44100;
    const len = 1024;
    const chL = new Float32Array(len);
    const chR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      chL[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / fs);
      chR[i] = -0.6 * Math.cos((2 * Math.PI * 880 * i) / fs);
    }
    chL[0] = 1.5;
    chR[0] = -1.5;

    const buf = encodeWavPcm16([chL, chR], fs);
    expect(buf.byteLength).toBe(44 + len * 4);

    const view = new DataView(buf);
    const tag = (off: number) =>
      String.fromCharCode(view.getUint8(off), view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3));
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(tag(12)).toBe('fmt ');
    expect(tag(36)).toBe('data');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(fs);
    expect(view.getUint16(34, true)).toBe(16);

    const decoded = decodeWavPcm16(buf);
    expect(decoded.sampleRate).toBe(fs);
    expect(decoded.channels[0][0]).toBeCloseTo(32767 / 32768, 4);
    expect(decoded.channels[1][0]).toBe(-1);

    let maxErr = 0;
    for (let i = 1; i < len; i++) {
      maxErr = Math.max(maxErr, Math.abs(decoded.channels[0][i] - chL[i]), Math.abs(decoded.channels[1][i] - chR[i]));
    }
    expect(maxErr).toBeLessThan(3.1e-5);
  });
});
