import { applyDeclipper } from './declipper';

export interface RegionEdit {
  id: string;
  startSec: number;
  endSec: number;
  mode: 'mute' | 'attenuate';
}

export interface ManualFxConfig {
  declipStrength: number; // 0 a 1 (Quitar saturacion)
  gateAmount: number;     // 0 a 1 (Puerta de ruido en silencios)
  levelerAmount: number;  // 0 a 1 (Nivelador / Compresor)
  masterGainDb: number;   // -12 a +6 dB
}

export type PresetName = 'clear-voice' | 'de-harsh' | 'warm-bass' | 'leveler';

export const DEFAULT_MANUAL_FX: ManualFxConfig = {
  declipStrength: 0,
  gateAmount: 0,
  levelerAmount: 0,
  masterGainDb: 0,
};

export function sliceChannels(
  channels: readonly Float32Array[],
  sampleRate: number,
  startSec: number,
  endSec: number,
): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const s0 = Math.max(0, Math.min(len - 1, Math.floor(startSec * sampleRate)));
  const s1 = Math.max(s0 + 1, Math.min(len, Math.ceil(endSec * sampleRate)));
  return channels.map((ch) => new Float32Array(ch.subarray(s0, s1)));
}

export function applyManualFx(
  channels: readonly Float32Array[],
  sampleRate: number,
  cfg: ManualFxConfig,
  regionEdits: readonly RegionEdit[],
): Float32Array[] {
  let work: Float32Array[] = channels.map((ch) => new Float32Array(ch));
  const numCh = work.length;
  const n = work[0]?.length ?? 0;
  if (numCh === 0 || n === 0) return work;

  // 1. Silenciar o bajar volumen en regiones seleccionadas (con fade de 15ms sin clics)
  const fadeSamples = Math.max(1, Math.floor(sampleRate * 0.015));
  for (const reg of regionEdits) {
    const start = Math.max(0, Math.floor(reg.startSec * sampleRate));
    const end = Math.min(n, Math.ceil(reg.endSec * sampleRate));
    if (end <= start) continue;
    const targetGain = reg.mode === 'mute' ? 0 : 0.25; // -12 dB
    for (let c = 0; c < numCh; c++) {
      const buf = work[c];
      for (let i = start; i < end; i++) {
        let g = targetGain;
        const dStart = i - start;
        const dEnd = end - 1 - i;
        if (dStart < fadeSamples) {
          const t = dStart / fadeSamples;
          g = 1 * (1 - t) + targetGain * t;
        } else if (dEnd < fadeSamples) {
          const t = dEnd / fadeSamples;
          g = 1 * (1 - t) + targetGain * t;
        }
        buf[i] *= g;
      }
    }
  }

  // 2. Quitar saturacion (reconstruccion de picos + suavizado)
  if (cfg.declipStrength > 0.01) {
    const s = Math.min(1, Math.max(0, cfg.declipStrength));
    work = applyDeclipper(work, {
      enabled: true,
      threshold: 0.92 - s * 0.24,
      strength: s,
      headroomDb: -s * 4.5,
    });
  }

  // 3. Puerta de ruido (atenua pausas con ruido de fondo sin cortar de golpe)
  if (cfg.gateAmount > 0.01) {
    const gAmt = Math.min(1, Math.max(0, cfg.gateAmount));
    const threshDb = -58 + gAmt * 34; // -58 dB a -24 dB
    const threshLin = Math.pow(10, threshDb / 20);
    const atk = Math.exp(-1 / (sampleRate * 0.005));
    const rel = Math.exp(-1 / (sampleRate * 0.09));
    let env = 0;
    let gateGain = 1;
    const floorGain = 0.02;

    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (let c = 0; c < numCh; c++) {
        const a = Math.abs(work[c][i]);
        if (a > peak) peak = a;
      }
      env = peak > env ? atk * env + (1 - atk) * peak : rel * env + (1 - rel) * peak;
      const desired = env >= threshLin ? 1 : floorGain + (1 - floorGain) * Math.pow(env / Math.max(1e-6, threshLin), 2);
      gateGain = desired > gateGain ? 0.96 * gateGain + 0.04 * desired : 0.9985 * gateGain + 0.0015 * desired;
      for (let c = 0; c < numCh; c++) work[c][i] *= gateGain;
    }
  }

  // 4. Nivelador / Compresor (empareja partes bajitas y controla picos fuertes)
  if (cfg.levelerAmount > 0.01) {
    const amt = Math.min(1, Math.max(0, cfg.levelerAmount));
    const threshDb = -12 - amt * 16; // -12 dB a -28 dB
    const ratio = 1 + amt * 4.5;     // hasta 5.5:1
    const makeupDb = amt * 6.5;
    const makeupLin = Math.pow(10, makeupDb / 20);
    const atk = Math.exp(-1 / (sampleRate * 0.01));
    const rel = Math.exp(-1 / (sampleRate * 0.14));
    let env = 0;

    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (let c = 0; c < numCh; c++) {
        const a = Math.abs(work[c][i]);
        if (a > peak) peak = a;
      }
      env = peak > env ? atk * env + (1 - atk) * peak : rel * env + (1 - rel) * peak;
      const envDb = 20 * Math.log10(env + 1e-6);
      let gainDb = 0;
      if (envDb > threshDb) {
        const over = envDb - threshDb;
        gainDb = over * (1 / ratio - 1);
      }
      const g = Math.pow(10, gainDb / 20) * makeupLin;
      for (let c = 0; c < numCh; c++) work[c][i] *= g;
    }
  }

  // 5. Volumen maestro + limitador suave para evitar saturacion nueva
  const masterLin = Math.pow(10, cfg.masterGainDb / 20);
  if (Math.abs(cfg.masterGainDb) > 0.05 || cfg.levelerAmount > 0.01) {
    for (let c = 0; c < numCh; c++) {
      const buf = work[c];
      for (let i = 0; i < n; i++) {
        let v = buf[i] * masterLin;
        if (Math.abs(v) > 0.9) {
          v = Math.sign(v) * (0.9 + 0.07 * Math.tanh((Math.abs(v) - 0.9) / 0.07));
        }
        buf[i] = Math.max(-0.97, Math.min(0.97, v));
      }
    }
  }

  return work;
}

export async function renderEqOffline(
  channels: readonly Float32Array[],
  sampleRate: number,
  eq: { lowDb: number; midDb: number; highDb: number },
): Promise<Float32Array[]> {
  if (Math.abs(eq.lowDb) < 0.05 && Math.abs(eq.midDb) < 0.05 && Math.abs(eq.highDb) < 0.05) {
    return channels.map((ch) => new Float32Array(ch));
  }
  const len = channels[0]?.length ?? 0;
  if (len === 0) return channels.map((ch) => new Float32Array(ch));

  const offline = new OfflineAudioContext(channels.length, len, sampleRate);
  const buf = offline.createBuffer(channels.length, len, sampleRate);
  for (let c = 0; c < channels.length; c++) {
    buf.copyToChannel(new Float32Array(channels[c]), c);
  }

  const src = offline.createBufferSource();
  src.buffer = buf;

  const low = offline.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 120;
  low.gain.value = eq.lowDb;

  const mid = offline.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1200;
  mid.Q.value = 1.0;
  mid.gain.value = eq.midDb;

  const high = offline.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 6500;
  high.gain.value = eq.highDb;

  src.connect(low);
  low.connect(mid);
  mid.connect(high);
  high.connect(offline.destination);
  src.start(0);

  const rendered = await offline.startRendering();
  const out: Float32Array[] = [];
  for (let c = 0; c < rendered.numberOfChannels; c++) {
    out.push(new Float32Array(rendered.getChannelData(c)));
  }
  return out;
}
