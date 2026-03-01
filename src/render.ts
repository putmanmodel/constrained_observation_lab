import type { SimState } from "./sim";

export function drawWorld(ctx: CanvasRenderingContext2D, state: SimState): void {
  const width = ctx.canvas.clientWidth || ctx.canvas.width;
  const height = ctx.canvas.clientHeight || ctx.canvas.height;
  const cx = width / 2;
  const cy = height / 2;

  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#f6fbff";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(61, 93, 120, 0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(width, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, height);
  ctx.stroke();

  const scale = Math.min(width, height) * 0.38 / Math.max(state.params.R, 0.001);
  const radiusPx = state.rObs * scale;

  if (radiusPx > 0.4) {
    ctx.fillStyle = "rgba(61, 140, 208, 0.18)";
    ctx.strokeStyle = "#2470ad";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.strokeStyle = "rgba(36, 112, 173, 0.3)";
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = "#182b3d";
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#4b6175";
  ctx.font = '12px "Avenir Next", "Segoe UI", sans-serif';
  ctx.fillText(`r(t) = ${state.rObs.toFixed(3)}`, 14, 22);
}
