import { LufsResult } from './types';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designPreFilterShelf(fs: number): BiquadCoeffs {
  const db = 3.999843853973347;
  const f0 = 1681.974450955533;
  const q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / q + K * K;
  return {
    b0: (Vh + (Vb * K) / q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / q + K * K) / a0,
  };
}

function designRlbHighPass(fs: number): BiquadCoeffs {
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / fs);
  const a0 = 1 + K / q + K * K;
  return {
    b0: 1.0,
    b1: -2.0,
    b2: 1.0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / q + K * K) / a0,
  };
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function computeTruePeakDb(channels: readonly Float32Array[]): number {
  let maxAbs = 0;
  for (const ch of channels) {
    const len = ch.length;
    for (let i = 0; i < len; i++) {
      const v = Math.abs(ch[i]);
      if (v > maxAbs) maxAbs = v;
      if (i >= 1 && i + 2 < len) {
        const y0 = ch[i - 1];
        const y1 = ch[i];
        const y2 = ch[i + 1];
        const y3 = ch[i + 2];
        for (let step = 1; step <= 3; step++) {
          const t = step * 0.25;
          const t2 = t * t;
          const t3 = t2 * t;
          const interp =
            0.5 *
            (2 * y1 +
              (-y0 + y2) * t +
              (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
              (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
          const av = Math.abs(interp);
          if (av > maxAbs) maxAbs = av;
        }
      }
    }
  }
  return maxAbs > 1e-12 ? 20 * Math.log10(maxAbs) : -Infinity;
}

export function measureLufs(
  channels: readonly Float32Array[],
  sampleRate: number,
): LufsResult {
  if (channels.length === 0 || channels[0].length === 0) {
    return {
      momentary: new Float32Array(0),
      shortTerm: new Float32Array(0),
      integrated: -Infinity,
      truePeakDb: -Infinity,
    };
  }

  const shelf = designPreFilterShelf(sampleRate);
  const rlb = designRlbHighPass(sampleRate);
  const numSamples = channels[0].length;
  const filteredSquared = channels.map((ch) => {
    const s1 = applyBiquad(ch, shelf);
    const s2 = applyBiquad(s1, rlb);
    const sq = new Float32Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      sq[i] = s2[i] * s2[i];
    }
    return sq;
  });

  const prefix = filteredSquared.map((sq) => {
    const p = new Float64Array(numSamples + 1);
    for (let i = 0; i < numSamples; i++) {
      p[i + 1] = p[i] + sq[i];
    }
    return p;
  });

  const block400 = Math.max(1, Math.round(0.4 * sampleRate));
  const block3s = Math.max(1, Math.round(3.0 * sampleRate));
  const hop100 = Math.max(1, Math.round(0.1 * sampleRate));

  const numMomentary = numSamples >= block400 ? Math.floor((numSamples - block400) / hop100) + 1 : 0;
  const momentary = new Float32Array(numMomentary);
  const blockEnergies: number[] = [];

  for (let b = 0; b < numMomentary; b++) {
    const start = b * hop100;
    const end = start + block400;
    let sumEnergy = 0;
    for (let c = 0; c < prefix.length; c++) {
      sumEnergy += (prefix[c][end] - prefix[c][start]) / block400;
    }
    blockEnergies.push(sumEnergy);
    momentary[b] = sumEnergy > 1e-15 ? -0.691 + 10 * Math.log10(sumEnergy) : -Infinity;
  }

  const numShortTerm = numSamples >= block3s ? Math.floor((numSamples - block3s) / hop100) + 1 : 0;
  const shortTerm = new Float32Array(numShortTerm);
  for (let b = 0; b < numShortTerm; b++) {
    const start = b * hop100;
    const end = start + block3s;
    let sumEnergy = 0;
    for (let c = 0; c < prefix.length; c++) {
      sumEnergy += (prefix[c][end] - prefix[c][start]) / block3s;
    }
    shortTerm[b] = sumEnergy > 1e-15 ? -0.691 + 10 * Math.log10(sumEnergy) : -Infinity;
  }

  let absSum = 0;
  let absCount = 0;
  for (let b = 0; b < numMomentary; b++) {
    if (momentary[b] > -70) {
      absSum += blockEnergies[b];
      absCount++;
    }
  }

  let integrated = -Infinity;
  if (absCount > 0) {
    const relThreshold = -0.691 + 10 * Math.log10(absSum / absCount) - 10;
    let relSum = 0;
    let relCount = 0;
    for (let b = 0; b < numMomentary; b++) {
      if (momentary[b] > -70 && momentary[b] > relThreshold) {
        relSum += blockEnergies[b];
        relCount++;
      }
    }
    if (relCount > 0) {
      integrated = -0.691 + 10 * Math.log10(relSum / relCount);
    }
  }

  return {
    momentary,
    shortTerm,
    integrated,
    truePeakDb: computeTruePeakDb(channels),
  };
}
