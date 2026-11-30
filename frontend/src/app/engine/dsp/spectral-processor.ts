import { SpectralMask, StftData, WienerConfig } from './types';

function frameCenterTime(frameIdx: number, stft: StftData): number {
  return (frameIdx * stft.hopSize - stft.pad + stft.fftSize * 0.5) / stft.sampleRate;
}

export function estimateNoiseProfile(
  stft: StftData,
  startSec: number,
  endSec: number,
): Float32Array {
  const { numFrames, numBins, real, imag } = stft;
  const noisePower = new Float32Array(numBins);
  const t0 = Math.min(startSec, endSec);
  const t1 = Math.max(startSec, endSec);

  let count = 0;
  for (let f = 0; f < numFrames; f++) {
    const t = frameCenterTime(f, stft);
    if (t >= t0 && t <= t1) {
      const base = f * numBins;
      for (let k = 0; k < numBins; k++) {
        const r = real[base + k];
        const i = imag[base + k];
        noisePower[k] += r * r + i * i;
      }
      count++;
    }
  }

  if (count > 0) {
    const inv = 1 / count;
    for (let k = 0; k < numBins; k++) {
      noisePower[k] *= inv;
    }
  }
  return noisePower;
}

export function processSpectrum(
  source: StftData,
  masks: readonly SpectralMask[],
  wiener?: WienerConfig | null,
): StftData {
  const { numFrames, numBins, fftSize, sampleRate } = source;
  const outReal = new Float32Array(source.real);
  const outImag = new Float32Array(source.imag);

  if (wiener && wiener.enabled && wiener.noiseEndSec > wiener.noiseStartSec) {
    const noisePower = estimateNoiseProfile(source, wiener.noiseStartSec, wiener.noiseEndSec);
    const alpha = Math.max(0.1, wiener.alpha);
    const beta = Math.min(0.95, Math.max(0.005, wiener.beta));
    const smooth = Math.min(0.95, Math.max(0, wiener.smoothing));
    const prevGain = new Float32Array(numBins).fill(1);

    for (let f = 0; f < numFrames; f++) {
      const base = f * numBins;
      for (let k = 0; k < numBins; k++) {
        const idx = base + k;
        const r = outReal[idx];
        const im = outImag[idx];
        const sigPow = r * r + im * im;
        const nPow = noisePower[k];
        let rawGain = 1;
        if (nPow > 0) {
          rawGain = Math.max(beta, 1 - alpha * (nPow / (sigPow + 1e-12)));
        }
        const g = f === 0 ? rawGain : smooth * prevGain[k] + (1 - smooth) * rawGain;
        prevGain[k] = g;
        outReal[idx] = r * g;
        outImag[idx] = im * g;
      }
    }
  }

  const hzPerBin = sampleRate / fftSize;
  const featherFrames = 2;

  for (const mask of masks) {
    if (!mask.enabled || Math.abs(mask.gainDb) < 1e-4) continue;
    const tLow = Math.min(mask.tStart, mask.tEnd);
    const tHigh = Math.max(mask.tStart, mask.tEnd);
    const binLow = Math.max(0, Math.min(numBins - 1, Math.min(mask.fLowHz, mask.fHighHz) / hzPerBin));
    const binHigh = Math.max(0, Math.min(numBins - 1, Math.max(mask.fLowHz, mask.fHighHz) / hzPerBin));
    const fFeather = Math.max(0, mask.featherBins);

    const kStart = Math.max(0, Math.floor(binLow - fFeather));
    const kEnd = Math.min(numBins - 1, Math.ceil(binHigh + fFeather));

    const frameDuration = source.hopSize / sampleRate;
    const tFeatherSec = featherFrames * frameDuration;

    for (let f = 0; f < numFrames; f++) {
      const t = frameCenterTime(f, source);
      if (t < tLow - tFeatherSec || t > tHigh + tFeatherSec) continue;

      let wt = 1;
      if (t < tLow && tFeatherSec > 0) {
        const frac = (t - (tLow - tFeatherSec)) / tFeatherSec;
        wt = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, frac))));
      } else if (t > tHigh && tFeatherSec > 0) {
        const frac = (tHigh + tFeatherSec - t) / tFeatherSec;
        wt = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, frac))));
      }
      if (wt <= 0) continue;

      const base = f * numBins;
      for (let k = kStart; k <= kEnd; k++) {
        let wf = 1;
        if (k < binLow && fFeather > 0) {
          const frac = (k - (binLow - fFeather)) / fFeather;
          wf = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, frac))));
        } else if (k > binHigh && fFeather > 0) {
          const frac = (binHigh + fFeather - k) / fFeather;
          wf = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, frac))));
        }
        const weight = wt * wf;
        if (weight <= 0) continue;

        const gain = Math.pow(10, (weight * mask.gainDb) / 20);
        const idx = base + k;
        outReal[idx] *= gain;
        outImag[idx] *= gain;
      }
    }
  }

  return {
    ...source,
    real: outReal,
    imag: outImag,
  };
}
