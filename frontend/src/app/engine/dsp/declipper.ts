export interface DeclipConfig {
  enabled: boolean;
  threshold: number;   // 0.60 a 0.98
  strength: number;    // 0.0 a 1.0 (intensidad de reconstruccion + suavizado)
  headroomDb: number;  // -12 a 0 dB
}

export interface SaturationStats {
  clippedSamples: number;
  clippedPercent: number;
  peakDb: number;
  isSaturated: boolean;
}

export function detectSaturation(channels: readonly Float32Array[]): SaturationStats {
  let clipped = 0;
  let total = 0;
  let maxAbs = 0;
  for (const ch of channels) {
    total += ch.length;
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxAbs) maxAbs = a;
      if (a >= 0.96) clipped++;
    }
  }
  const peakDb = maxAbs > 1e-9 ? 20 * Math.log10(maxAbs) : -120;
  const clippedPercent = total > 0 ? Math.round((clipped / total) * 10000) / 100 : 0;
  return {
    clippedSamples: clipped,
    clippedPercent,
    peakDb: Math.round(peakDb * 10) / 10,
    isSaturated: clipped > 15 || peakDb >= -0.35,
  };
}

export function applyDeclipper(
  channels: readonly Float32Array[],
  cfg: DeclipConfig,
): Float32Array[] {
  if (!cfg.enabled) return channels.map((ch) => new Float32Array(ch));

  const thresh = Math.max(0.5, Math.min(0.98, cfg.threshold));
  const strength = Math.max(0, Math.min(1, cfg.strength));
  const gain = Math.pow(10, Math.min(0, cfg.headroomDb) / 20);

  return channels.map((ch) => {
    const n = ch.length;
    const out = new Float32Array(ch);

    // 1. Reconstruccion de picos aplastados (interpolacion cubica de Hermite sobre rachas)
    let i = 0;
    while (i < n) {
      if (Math.abs(ch[i]) >= thresh) {
        const start = i;
        const sign = ch[i] >= 0 ? 1 : -1;
        while (i < n && Math.abs(ch[i]) >= thresh && (ch[i] >= 0 ? 1 : -1) === sign) i++;
        const end = i - 1;
        const runLen = end - start + 1;

        if (runLen >= 2 && runLen <= 128 && start >= 2 && end + 2 < n) {
          const y0 = ch[start - 1];
          const y1 = ch[end + 1];
          const m0 = (ch[start - 1] - ch[start - 2]) * runLen * 0.65;
          const m1 = (ch[end + 2] - ch[end + 1]) * runLen * 0.65;
          for (let k = 0; k < runLen; k++) {
            const t = (k + 1) / (runLen + 1);
            const t2 = t * t;
            const t3 = t2 * t;
            const recon =
              (2 * t3 - 3 * t2 + 1) * y0 +
              (t3 - 2 * t2 + t) * m0 +
              (-2 * t3 + 3 * t2) * y1 +
              (t3 - t2) * m1;
            const clampedRecon = Math.max(-1.6, Math.min(1.6, recon));
            out[start + k] = ch[start + k] * (1 - strength) + clampedRecon * strength;
          }
        }
      } else {
        i++;
      }
    }

    // 2. Suavizado de aspereza (filtro pasa-bajos suave proporcional a strength) + headroom
    const alpha = 1 - strength * 0.42;
    let prev = out[0] ?? 0;
    for (let k = 0; k < n; k++) {
      prev = prev + alpha * (out[k] - prev);
      const v = prev * gain;
      out[k] = Math.max(-0.96, Math.min(0.96, Math.tanh(v * 1.05) / Math.tanh(1.05)));
    }
    return out;
  });
}
