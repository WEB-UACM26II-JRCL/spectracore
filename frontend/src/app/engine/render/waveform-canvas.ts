export interface WaveformOverlay {
  selection?: { startRatio: number; endRatio: number } | null;
  regions?: Array<{ startRatio: number; endRatio: number; mode: 'mute' | 'attenuate' }>;
  scale?: number;
}

export function drawWaveform(
  canvas: HTMLCanvasElement,
  channels: Float32Array[] | null,
  color: string,
  playheadRatio: number,
  dimmed = false,
  overlay?: WaveformOverlay,
): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, w, h);

  // Regiones editadas (silenciadas o bajadas)
  if (overlay?.regions) {
    for (const r of overlay.regions) {
      const x0 = Math.max(0, r.startRatio * w);
      const x1 = Math.min(w, r.endRatio * w);
      ctx.fillStyle = r.mode === 'mute' ? 'rgba(239, 68, 68, 0.22)' : 'rgba(245, 158, 11, 0.18)';
      ctx.fillRect(x0, 0, Math.max(2, x1 - x0), h);
    }
  }

  // Linea central
  const mid = h / 2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.beginPath();
  ctx.moveTo(0, mid);
  ctx.lineTo(w, mid);
  ctx.stroke();

  if (channels && channels.length > 0 && channels[0].length > 0) {
    const data = channels[0];
    const step = Math.max(1, Math.floor(data.length / w));
    const scale = overlay?.scale ?? 1;
    ctx.fillStyle = color;
    ctx.globalAlpha = dimmed ? 0.22 : 0.92;

    for (let x = 0; x < w; x++) {
      const start = x * step;
      const end = Math.min(data.length, start + step);
      let min = 0;
      let max = 0;
      for (let i = start; i < end; i++) {
        const v = data[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const cMax = Math.min(1, max * scale);
      const cMin = Math.max(-1, min * scale);
      const yTop = mid - cMax * (mid * 0.9);
      const yBot = mid - cMin * (mid * 0.9);
      ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
    }
    ctx.globalAlpha = 1;
  }

  // Seleccion activa del usuario
  if (overlay?.selection) {
    const x0 = Math.max(0, Math.min(w, overlay.selection.startRatio * w));
    const x1 = Math.max(0, Math.min(w, overlay.selection.endRatio * w));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(x0, 0, Math.max(2, x1 - x0), h);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x0, 0, 2, h);
    ctx.fillRect(Math.max(x0, x1 - 2), 0, 2, h);
  }

  // Cabezal de reproduccion
  const px = Math.max(0, Math.min(w - 1, playheadRatio * w));
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(px, 0, 2, h);
}
