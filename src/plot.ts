import type { HistoryPoint, SimState } from "./sim";

type PlotFrame = {
  width: number;
  height: number;
  pad: number;
  plotWidth: number;
  plotHeight: number;
  tMin: number;
  tMax: number;
};

type SeriesStyle = {
  color: string;
  dash?: number[];
  width?: number;
};

function getCanvasSize(ctx: CanvasRenderingContext2D): { width: number; height: number } {
  return {
    width: ctx.canvas.clientWidth || ctx.canvas.width,
    height: ctx.canvas.clientHeight || ctx.canvas.height,
  };
}

function getTimeBounds(history: HistoryPoint[], fallbackMax: number): Pick<PlotFrame, "tMin" | "tMax"> {
  if (history.length === 0) {
    return { tMin: 0, tMax: Math.max(1, fallbackMax) };
  }

  return {
    tMin: history[0].t,
    tMax: history[history.length - 1].t,
  };
}

function beginPlot(
  ctx: CanvasRenderingContext2D,
  label: string,
  tMin: number,
  tMax: number,
  footerLabel: string,
): PlotFrame {
  const { width, height } = getCanvasSize(ctx);
  const pad = 28;
  const plotWidth = width - pad * 2;
  const plotHeight = height - pad * 2;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f6fbff";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(57, 91, 118, 0.24)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, pad, plotWidth, plotHeight);

  ctx.fillStyle = "#4b6175";
  ctx.font = '12px "Avenir Next", "Segoe UI", sans-serif';
  ctx.fillText(label, 10, 18);
  ctx.fillText(footerLabel, width - 52, height - 10);

  return { width, height, pad, plotWidth, plotHeight, tMin, tMax };
}

function drawReferenceLine(ctx: CanvasRenderingContext2D, frame: PlotFrame, ratio: number): void {
  const y = frame.pad + ratio * frame.plotHeight;
  ctx.strokeStyle = "rgba(29, 79, 120, 0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(frame.pad, y);
  ctx.lineTo(frame.pad + frame.plotWidth, y);
  ctx.stroke();
}

function mapPoint(frame: PlotFrame, point: HistoryPoint, minY: number, maxY: number, value: number): { x: number; y: number } {
  const xRatio = frame.tMax === frame.tMin ? 1 : (point.t - frame.tMin) / (frame.tMax - frame.tMin);
  const span = Math.max(maxY - minY, 1e-6);
  const yRatio = (value - minY) / span;

  return {
    x: frame.pad + xRatio * frame.plotWidth,
    y: frame.pad + (1 - yRatio) * frame.plotHeight,
  };
}

function drawSeries(
  ctx: CanvasRenderingContext2D,
  frame: PlotFrame,
  history: HistoryPoint[],
  valueAt: (point: HistoryPoint) => number,
  minY: number,
  maxY: number,
  style: SeriesStyle,
): void {
  if (history.length < 2) {
    return;
  }

  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width ?? 2;
  ctx.setLineDash(style.dash ?? []);
  ctx.beginPath();

  history.forEach((point, index) => {
    const mapped = mapPoint(frame, point, minY, maxY, valueAt(point));

    if (index === 0) {
      ctx.moveTo(mapped.x, mapped.y);
    } else {
      ctx.lineTo(mapped.x, mapped.y);
    }
  });

  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawPlot(ctx: CanvasRenderingContext2D, state: SimState): void {
  const { tMin, tMax } = getTimeBounds(state.history, state.t);
  const frame = beginPlot(ctx, "r(t)", tMin, Math.max(tMax, tMin + 1e-6), `${state.historyWindow}s`);
  const maxY = Math.max(0.5, state.params.R, ...state.history.map((point) => point.rObs));
  drawReferenceLine(ctx, frame, 0.5);
  drawSeries(ctx, frame, state.history, (point) => point.rObs, 0, maxY, { color: "#c65e3d" });
}

export function drawObservedVsPredictedPlot(ctx: CanvasRenderingContext2D, state: SimState): void {
  const arc = state.arcHistory;
  const { tMin, tMax } = getTimeBounds(arc, state.t);
  const duration = arc.length < 2 ? "arc" : `${(tMax - tMin).toFixed(2)}s`;
  const frame = beginPlot(ctx, "Observed vs Predicted", tMin, Math.max(tMax, tMin + 1e-6), duration);
  const maxY = Math.max(
    0.5,
    state.params.R,
    state.params.RHat,
    ...arc.map((point) => point.rObs),
    ...arc.map((point) => point.rHat),
  );

  drawReferenceLine(ctx, frame, 0.5);
  drawSeries(ctx, frame, arc, (point) => point.rObs, 0, maxY, { color: "#c65e3d" });
  drawSeries(ctx, frame, arc, (point) => point.rHat, 0, maxY, {
    color: "#2470ad",
    dash: [6, 5],
    width: 1.5,
  });
}

export function drawResidualPlot(ctx: CanvasRenderingContext2D, state: SimState): void {
  const arc = state.arcHistory;
  const { tMin, tMax } = getTimeBounds(arc, state.t);
  const duration = arc.length < 2 ? "arc" : `${(tMax - tMin).toFixed(2)}s`;
  const frame = beginPlot(ctx, "Residual", tMin, Math.max(tMax, tMin + 1e-6), duration);
  const maxAbsResidual = Math.max(0.25, ...arc.map((point) => Math.abs(point.residual)));
  drawReferenceLine(ctx, frame, 0.5);
  drawSeries(ctx, frame, arc, (point) => point.residual, -maxAbsResidual, maxAbsResidual, {
    color: "#5e7b93",
    dash: [4, 4],
    width: 1.5,
  });
}
