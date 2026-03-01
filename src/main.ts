import { drawObservedVsPredictedPlot, drawPlot, drawResidualPlot } from "./plot";
import { drawWorld } from "./render";
import { createSimState, runSanityChecks, stepSim } from "./sim";
import { decodeParamsFromUrl, wireUI } from "./ui";

function getContext(id: string): CanvasRenderingContext2D {
  const canvas = document.getElementById(id);
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error(`Missing canvas: ${id}`);
  }

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error(`Could not get context for: ${id}`);
  }

  return context;
}

runSanityChecks();

const state = createSimState(decodeParamsFromUrl(window.location.search));
const worldCtx = getContext("worldCanvas");
const plotCtx = getContext("plotCanvas");
const plotPredCtx = getContext("plotPredCanvas");
const plotErrCtx = getContext("plotErrCanvas");

const refreshUI = wireUI(state);

let previousTime = 0;
let previousParamChangeVersion = state.paramChangeVersion;

function resizeCanvas(ctx: CanvasRenderingContext2D): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = ctx.canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));

  if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
    ctx.canvas.width = width;
    ctx.canvas.height = height;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function frame(now: number): void {
  if (state.paramChangeVersion !== previousParamChangeVersion) {
    previousParamChangeVersion = state.paramChangeVersion;
    previousTime = now;
  }

  if (previousTime === 0) {
    previousTime = now;
  }

  const dtSeconds = (now - previousTime) / 1000;
  previousTime = now;

  stepSim(state, dtSeconds);
  refreshUI();
  resizeCanvas(worldCtx);
  resizeCanvas(plotCtx);
  resizeCanvas(plotPredCtx);
  resizeCanvas(plotErrCtx);
  drawWorld(worldCtx, state);
  drawPlot(plotCtx, state);
  drawObservedVsPredictedPlot(plotPredCtx, state);
  drawResidualPlot(plotErrCtx, state);

  window.requestAnimationFrame(frame);
}

window.requestAnimationFrame(frame);
