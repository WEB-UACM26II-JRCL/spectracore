export function renderVectorscope(
  canvas: HTMLCanvasElement,
  left: Float32Array | null,
  right: Float32Array | null,
): number {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;
  ctx.save();
  ctx.scale(dpr, dpr);
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  const cx = cw * 0.5;
  const cy = ch * 0.5;
  const radius = Math.min(cx, cy) - 10;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, cw, ch);

  // Retícula Lissajous
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  let correlation = 0;
  if (left && right && left.length > 0) {
    let dot = 0;
    let sumL = 0;
    let sumR = 0;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();

    const step = Math.max(1, Math.floor(left.length / 256));
    for (let i = 0; i < left.length; i += step) {
      const l = left[i];
      const r = right[i];
      dot += l * r;
      sumL += l * l;
      sumR += r * r;

      const x = cx + ((l - r) * 0.7071) * radius;
      const y = cy - ((l + r) * 0.7071) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const denom = Math.sqrt(sumL * sumR);
    correlation = denom > 1e-9 ? Math.max(-1, Math.min(1, dot / denom)) : 0;
  }

  ctx.restore();
  return correlation;
}
