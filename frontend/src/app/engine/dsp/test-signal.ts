import { SpectralMask, WienerConfig } from './types';

export const DEFAULT_DEMO_SEED = 20261130;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoAudioPreset {
  sampleRate: number;
  durationSec: number;
  channels: [Float32Array, Float32Array];
  suggestedMasks: SpectralMask[];
  suggestedWiener: WienerConfig;
}

export function generateContaminatedStudioTake(
  seed = DEFAULT_DEMO_SEED,
  sampleRate = 48000,
  durationSec = 8,
): DemoAudioPreset {
  const numSamples = Math.round(sampleRate * durationSec);
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  const rng = mulberry32(seed);

  const chordRoots = [220, 261.63, 196, 174.61];
  const melodyNotes = [440, 523.25, 659.25, 587.33, 523.25, 440, 392, 440];

  let lpNoiseL = 0;
  let lpNoiseR = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let cleanL = 0;
    let cleanR = 0;

    if (t >= 0.9) {
      const tm = t - 0.9;
      const chordIdx = Math.min(chordRoots.length - 1, Math.floor(tm / 1.75));
      const root = chordRoots[chordIdx];
      const chordEnv = Math.min(1, (tm % 1.75) * 6) * Math.exp(-0.22 * (tm % 1.75));

      const pad =
        0.16 * Math.sin(2 * Math.PI * root * t) +
        0.11 * Math.sin(2 * Math.PI * root * 1.25 * t) +
        0.09 * Math.sin(2 * Math.PI * root * 1.5 * t) +
        0.05 * Math.sin(2 * Math.PI * root * 2.0 * t);

      const noteSlot = Math.floor(tm / 0.85) % melodyNotes.length;
      const noteLocal = tm % 0.85;
      const noteFreq = melodyNotes[noteSlot];
      const noteEnv = Math.min(1, noteLocal * 35) * Math.exp(-3.2 * noteLocal);
      const voice =
        (0.22 * Math.sin(2 * Math.PI * noteFreq * t) +
          0.11 * Math.sin(2 * Math.PI * noteFreq * 2 * t) +
          0.05 * Math.sin(2 * Math.PI * noteFreq * 3 * t)) *
        noteEnv;

      const pan = 0.5 + 0.35 * Math.sin(2 * Math.PI * 0.4 * tm);
      cleanL = pad * chordEnv * 0.95 + voice * (1 - pan * 0.5);
      cleanR = pad * chordEnv * 1.05 + voice * (0.5 + pan * 0.5);
    }

    const hum =
      0.11 * Math.sin(2 * Math.PI * 60 * t) +
      0.06 * Math.sin(2 * Math.PI * 120 * t) +
      0.03 * Math.sin(2 * Math.PI * 180 * t);

    let whine = 0;
    if (t >= 2.0 && t <= 6.5) {
      const fade = Math.min(1, (t - 2.0) * 20, (6.5 - t) * 20);
      whine = 0.085 * fade * Math.sin(2 * Math.PI * 3200 * t);
    }

    const wL = rng() * 2 - 1;
    const wR = rng() * 2 - 1;
    lpNoiseL = 0.65 * lpNoiseL + 0.35 * wL;
    lpNoiseR = 0.65 * lpNoiseR + 0.35 * wR;
    const fanL = 0.042 * wL + 0.055 * lpNoiseL;
    const fanR = 0.042 * wR + 0.055 * lpNoiseR;

    left[i] = Math.max(-0.98, Math.min(0.98, cleanL + hum + whine + fanL));
    right[i] = Math.max(-0.98, Math.min(0.98, cleanR + hum + whine + fanR));
  }

  return {
    sampleRate,
    durationSec,
    channels: [left, right],
    suggestedMasks: [
      {
        id: 'mask-hum-60',
        label: 'Zumbido Red 60 Hz',
        tStart: 0,
        tEnd: durationSec,
        fLowHz: 42,
        fHighHz: 82,
        gainDb: -54,
        featherBins: 2,
        enabled: true,
      },
      {
        id: 'mask-hum-120',
        label: 'Armónico 120 Hz',
        tStart: 0,
        tEnd: durationSec,
        fLowHz: 105,
        fHighHz: 140,
        gainDb: -48,
        featherBins: 2,
        enabled: true,
      },
      {
        id: 'mask-whine-3200',
        label: 'Pitido Parásito 3.2 kHz',
        tStart: 1.9,
        tEnd: 6.6,
        fLowHz: 3080,
        fHighHz: 3320,
        gainDb: -60,
        featherBins: 3,
        enabled: true,
      },
    ],
    suggestedWiener: {
      enabled: true,
      alpha: 1.8,
      beta: 0.05,
      noiseStartSec: 0.05,
      noiseEndSec: 0.8,
      smoothing: 0.45,
    },
  };
}
