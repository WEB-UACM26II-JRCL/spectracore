import { SpectralMask, StftData, WienerConfig } from './types';

export interface AutoAnalysisResult {
  detectedMasks: SpectralMask[];
  suggestedWiener: WienerConfig;
}

export function analyzeAudioSpectrum(stft: StftData): AutoAnalysisResult {
  const { numFrames, numBins, fftSize, hopSize, sampleRate, real, imag } = stft;
  const hzPerBin = sampleRate / fftSize;
  const durationSec = stft.originalLength / sampleRate;

  // 1. Buscar el segmento de 0.45s mas silencioso para calibrar Wiener automaticamente
  const frameEnergies = new Float32Array(numFrames);
  const binMeanPower = new Float32Array(numBins);

  for (let f = 0; f < numFrames; f++) {
    const base = f * numBins;
    let e = 0;
    for (let k = 1; k < numBins; k++) {
      const p = real[base + k] * real[base + k] + imag[base + k] * imag[base + k];
      e += p;
      binMeanPower[k] += p;
    }
    frameEnergies[f] = e / numBins;
  }
  for (let k = 0; k < numBins; k++) binMeanPower[k] /= Math.max(1, numFrames);

  const winFrames = Math.max(3, Math.round((0.45 * sampleRate) / hopSize));
  let bestStartFrame = 0;
  let minWindowEnergy = Infinity;
  for (let f = 0; f + winFrames < numFrames; f++) {
    let sum = 0;
    for (let j = 0; j < winFrames; j++) sum += frameEnergies[f + j];
    if (sum > 1e-12 && sum < minWindowEnergy) {
      minWindowEnergy = sum;
      bestStartFrame = f;
    }
  }
  const noiseStartSec = Math.max(0, (bestStartFrame * hopSize) / sampleRate);
  const noiseEndSec = Math.min(durationSec, noiseStartSec + 0.45);

  // 2. Detectar picos tonales persistentes (zumbidos 50/60Hz, pitidos, silbidos)
  const candidates: Array<{ bin: number; prominenceDb: number }> = [];
  for (let k = 2; k < numBins - 6; k++) {
    const hz = k * hzPerBin;
    if (hz < 45 || hz > 12000) continue;
    let localSum = 0;
    let count = 0;
    for (let d = -6; d <= 6; d++) {
      if (Math.abs(d) < 3) continue;
      const idx = k + d;
      if (idx >= 1 && idx < numBins) {
        localSum += binMeanPower[idx];
        count++;
      }
    }
    const localAvg = localSum / Math.max(1, count);
    const promDb = 10 * Math.log10((binMeanPower[k] + 1e-12) / (localAvg + 1e-12));
    if (promDb >= 11.5) {
      candidates.push({ bin: k, prominenceDb: promDb });
    }
  }

  // Agrupar picos cercanos y quedarnos con los 5 mas notorios
  candidates.sort((a, b) => b.prominenceDb - a.prominenceDb);
  const picked: Array<{ bin: number; prominenceDb: number }> = [];
  for (const c of candidates) {
    if (picked.every((p) => Math.abs(p.bin - c.bin) >= 6)) {
      picked.push(c);
      if (picked.length >= 5) break;
    }
  }

  const detectedMasks: SpectralMask[] = picked.map((p, idx) => {
    const centerHz = p.bin * hzPerBin;
    const bw = Math.max(25, centerHz * 0.06);
    const label =
      centerHz < 200
        ? `Zumbido detectado ~${Math.round(centerHz)} Hz`
        : `Tono/Pitido ~${centerHz >= 1000 ? (centerHz / 1000).toFixed(1) + 'k' : Math.round(centerHz)} Hz`;
    return {
      id: `auto-mask-${idx}-${Math.round(centerHz)}`,
      label,
      tStart: 0,
      tEnd: durationSec,
      fLowHz: Math.max(20, centerHz - bw),
      fHighHz: Math.min(sampleRate * 0.49, centerHz + bw),
      gainDb: -36,
      featherBins: 3,
      enabled: false, // Se muestran detectadas para que el usuario las active o borre
    };
  });

  return {
    detectedMasks,
    suggestedWiener: {
      enabled: false,
      alpha: 1.6,
      beta: 0.06,
      noiseStartSec,
      noiseEndSec,
      smoothing: 0.45,
    },
  };
}
