import { SpectralMask, WienerConfig } from '../dsp/types';

export interface OverlayPin {
  id: string;
  author: string;
  tSec: number;
  fHz: number;
  comment: string;
}

export interface RemoteCursor {
  alias: string;
  tSec: number;
  fHz: number;
}

export interface OverlayState {
  durationSec: number;
  sampleRate: number;
  logScale: boolean;
  playheadSec: number;
  masks: readonly SpectralMask[];
  selectedMaskId: string | null;
  draftBox: { tStart: number; tEnd: number; fLowHz: number; fHighHz: number } | null;
  wiener: WienerConfig;
  pins: readonly OverlayPin[];
  remoteCursors: readonly RemoteCursor[];
}

export function freqToY(hz: number, height: number, sampleRate: number, logScale: boolean): number {
  const nyquist = Math.max(1000, sampleRate * 0.5);
  const clamped = Math.max(20, Math.min(nyquist, hz));
  const norm = logScale
    ? Math.log(clamped / 20) / Math.log(nyquist / 20)
    : clamped / nyquist;
  return height * (1 - norm);
}

export function yToFreq(y: number, height: number, sampleRate: number, logScale: boolean): number {
  const nyquist = Math.max(1000, sampleRate * 0.5);
  const norm = Math.max(0, Math.min(1, 1 - y / Math.max(1, height)));
  return logScale ? 20 * Math.pow(nyquist / 20, norm) : norm * nyquist;
}

export function renderSpectrogramOverlay(canvas: HTMLCanvasElement, state: OverlayState): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  ctx.clearRect(0, 0, cw, ch);

  const dur = Math.max(0.001, state.durationSec);
  const tToX = (t: number) => (t / dur) * cw;

  // Guías de frecuencia
  const ticks = state.logScale ? [60, 120, 250, 500, 1000, 3200, 8000, 16000] : [2000, 6000, 12000, 18000];
  ctx.font = '11px monospace';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.fillStyle = 'rgba(226,232,240,0.75)';
  for (const hz of ticks) {
    if (hz >= state.sampleRate * 0.49) continue;
    const y = freqToY(hz, ch, state.sampleRate, state.logScale);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cw, y);
    ctx.stroke();
    const label = hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}Hz`;
    ctx.fillText(label, 6, Math.max(12, y - 3));
  }

  // Región de perfil de ruido Wiener
  if (state.wiener.enabled && state.wiener.noiseEndSec > state.wiener.noiseStartSec) {
    const x0 = tToX(state.wiener.noiseStartSec);
    const x1 = tToX(state.wiener.noiseEndSec);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fillRect(x0, 0, x1 - x0, ch);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x0, 0, x1 - x0, ch);
    ctx.setLineDash([]);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('Perfil Ruido (Wiener)', x0 + 6, 16);
  }

  // Máscaras espectrales
  for (const m of state.masks) {
    const x0 = tToX(Math.min(m.tStart, m.tEnd));
    const x1 = tToX(Math.max(m.tStart, m.tEnd));
    const yTop = freqToY(Math.max(m.fLowHz, m.fHighHz), ch, state.sampleRate, state.logScale);
    const yBot = freqToY(Math.min(m.fLowHz, m.fHighHz), ch, state.sampleRate, state.logScale);
    const isSel = m.id === state.selectedMaskId;

    ctx.fillStyle = m.enabled ? 'rgba(244, 63, 94, 0.24)' : 'rgba(148, 163, 184, 0.14)';
    ctx.strokeStyle = isSel ? '#fbbf24' : m.enabled ? '#fb7185' : '#94a3b8';
    ctx.lineWidth = isSel ? 2 : 1.25;
    ctx.fillRect(x0, yTop, Math.max(4, x1 - x0), Math.max(4, yBot - yTop));
    ctx.strokeRect(x0, yTop, Math.max(4, x1 - x0), Math.max(4, yBot - yTop));

    ctx.fillStyle = '#fff';
    ctx.fillText(`${m.label} (${m.gainDb}dB)`, x0 + 4, Math.max(14, yTop + 13));
  }

  // Caja en arrastre actual
  if (state.draftBox) {
    const x0 = tToX(Math.min(state.draftBox.tStart, state.draftBox.tEnd));
    const x1 = tToX(Math.max(state.draftBox.tStart, state.draftBox.tEnd));
    const yTop = freqToY(Math.max(state.draftBox.fLowHz, state.draftBox.fHighHz), ch, state.sampleRate, state.logScale);
    const yBot = freqToY(Math.min(state.draftBox.fLowHz, state.draftBox.fHighHz), ch, state.sampleRate, state.logScale);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
    ctx.strokeRect(x0, yTop, x1 - x0, yBot - yTop);
  }

  // Pines colaborativos
  for (const pin of state.pins) {
    const px = tToX(pin.tSec);
    const py = freqToY(pin.fHz, ch, state.sampleRate, state.logScale);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dcfce7';
    ctx.fillText(`${pin.author}: ${pin.comment}`, px + 8, py + 4);
  }

  // Cursores remotos
  for (const cur of state.remoteCursors) {
    const cx = tToX(cur.tSec);
    const cy = freqToY(cur.fHz, ch, state.sampleRate, state.logScale);
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy);
    ctx.lineTo(cx + 7, cy);
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx, cy + 7);
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    ctx.fillText(cur.alias, cx + 8, cy - 6);
  }

  // Cabezal de reproducción
  const playX = tToX(state.playheadSec);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(playX, 0);
  ctx.lineTo(playX, ch);
  ctx.stroke();

  ctx.restore();
}
