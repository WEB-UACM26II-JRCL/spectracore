import { Radix2FFT } from './fft';
import { StftData } from './types';

export function createPeriodicHannWindow(fftSize: number): Float32Array {
  const win = new Float32Array(fftSize);
  const factor = (2 * Math.PI) / fftSize;
  for (let n = 0; n < fftSize; n++) {
    win[n] = 0.5 * (1 - Math.cos(factor * n));
  }
  return win;
}

export function computeStft(
  signal: Float32Array,
  sampleRate: number,
  fftSize = 2048,
  hopSize = fftSize >> 2,
): StftData {
  const fft = new Radix2FFT(fftSize);
  const win = createPeriodicHannWindow(fftSize);
  const numBins = (fftSize >> 1) + 1;
  const pad = fftSize;
  const paddedLen = signal.length + pad * 2;
  const numFrames = Math.max(1, Math.floor((paddedLen - fftSize) / hopSize) + 1);

  const real = new Float32Array(numFrames * numBins);
  const imag = new Float32Array(numFrames * numBins);
  const reBuf = new Float32Array(fftSize);
  const imBuf = new Float32Array(fftSize);

  for (let frame = 0; frame < numFrames; frame++) {
    const start = frame * hopSize - pad;
    for (let n = 0; n < fftSize; n++) {
      const idx = start + n;
      reBuf[n] = idx >= 0 && idx < signal.length ? signal[idx] * win[n] : 0;
      imBuf[n] = 0;
    }
    fft.forward(reBuf, imBuf);

    const base = frame * numBins;
    for (let k = 0; k < numBins; k++) {
      real[base + k] = reBuf[k];
      imag[base + k] = imBuf[k];
    }
  }

  return {
    fftSize,
    hopSize,
    pad,
    sampleRate,
    numFrames,
    numBins,
    originalLength: signal.length,
    real,
    imag,
  };
}

export function computeIstft(stft: StftData): Float32Array {
  const { fftSize, hopSize, pad, numFrames, numBins, originalLength, real, imag } = stft;
  const fft = new Radix2FFT(fftSize);
  const win = createPeriodicHannWindow(fftSize);

  const out = new Float32Array(originalLength);
  const norm = new Float32Array(originalLength);
  const reBuf = new Float32Array(fftSize);
  const imBuf = new Float32Array(fftSize);

  for (let frame = 0; frame < numFrames; frame++) {
    const base = frame * numBins;
    reBuf[0] = real[base];
    imBuf[0] = 0;
    const nyquist = fftSize >> 1;
    reBuf[nyquist] = real[base + nyquist];
    imBuf[nyquist] = 0;

    for (let k = 1; k < nyquist; k++) {
      const rk = real[base + k];
      const ik = imag[base + k];
      reBuf[k] = rk;
      imBuf[k] = ik;
      reBuf[fftSize - k] = rk;
      imBuf[fftSize - k] = -ik;
    }

    fft.inverse(reBuf, imBuf);

    const start = frame * hopSize - pad;
    for (let n = 0; n < fftSize; n++) {
      const idx = start + n;
      if (idx >= 0 && idx < originalLength) {
        const w = win[n];
        out[idx] += reBuf[n] * w;
        norm[idx] += w * w;
      }
    }
  }

  for (let i = 0; i < originalLength; i++) {
    if (norm[i] > 1e-7) {
      out[i] /= norm[i];
    }
  }
  return out;
}

export function computeSpectrogramDb(
  stft: StftData,
  minDb = -120,
  maxDb = 0,
): Float32Array {
  const { numFrames, numBins, fftSize, real, imag } = stft;
  const out = new Float32Array(numFrames * numBins);
  const scaleInterior = 4 / fftSize;
  const scaleEdge = 2 / fftSize;

  for (let f = 0; f < numFrames; f++) {
    const base = f * numBins;
    for (let k = 0; k < numBins; k++) {
      const idx = base + k;
      const mag = Math.hypot(real[idx], imag[idx]);
      const scale = k === 0 || k === numBins - 1 ? scaleEdge : scaleInterior;
      let db = 20 * Math.log10(mag * scale + 1e-12);
      if (db < minDb) db = minDb;
      else if (db > maxDb) db = maxDb;
      out[idx] = db;
    }
  }
  return out;
}
