export type SimParams = {
  R: number;
  z0: number;
  v: number;
  RHat: number;
  z0Hat: number;
  vHat: number;
  timeScale: number;
  seed: number;
};

export type HistoryPoint = {
  t: number;
  rObs: number;
  rHat: number;
  residual: number;
};

export type CorrectionEntry = {
  t: number;
  param: "v_hat";
  from: number;
  to: number;
  method: "auto-correct" | "manual-correct";
};

export type LogEntry = {
  t: number;
  message: string;
};

export type ResidualMetrics = {
  rmse: number | null;
  maxAbsResidual: number | null;
};

export type RunSample = {
  t: number;
  zTruth: number;
  rObs: number;
  rHat: number;
  residual: number;
  sliceVisible: boolean;
};

export type SimState = {
  params: SimParams;
  running: boolean;
  slowMode: boolean;
  autoCorrectVHat: boolean;
  paramChangeVersion: number;
  t: number;
  zObs: number;
  rObs: number;
  zHat: number;
  rHat: number;
  residual: number;
  history: HistoryPoint[];
  arcHistory: HistoryPoint[];
  arcFrozen: boolean;
  arcActive: boolean;
  arcPeak: number;
  driftThreshold: number;
  driftDetected: boolean;
  mismatchModelGone: boolean;
  mismatchMeasurementGone: boolean;
  lastAutoCorrectLogT: number;
  corrections: CorrectionEntry[];
  runLog: LogEntry[];
  recordMode: "slice";
  runSamples: RunSample[];
  lastRun: RunSample[] | null;
  isRecordingRun: boolean;
  historyWindow: number;
  residualWindow: number;
  rngState: number;
};

export const DT_STEP = 0.05;

export const DEFAULT_PARAMS: SimParams = {
  R: 3,
  z0: -2.2,
  v: 0.6,
  RHat: 3,
  z0Hat: -2.2,
  vHat: 0.69,
  timeScale: 0.2,
  seed: 1,
};

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}

function roundSeed(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_PARAMS.seed;
  }

  return Math.trunc(value);
}

export function normalizeParams(input: Partial<SimParams>): SimParams {
  const R = clampNumber(input.R, 0.2, 8, DEFAULT_PARAMS.R);
  const z0 = clampNumber(input.z0, -8, 8, DEFAULT_PARAMS.z0);
  const v = clampNumber(input.v, -4, 4, DEFAULT_PARAMS.v);
  const RHat = clampNumber(input.RHat, 0.2, 8, R);
  const z0Hat = clampNumber(input.z0Hat, -8, 8, z0);
  const vHatDefault = Math.min(4, Math.max(-4, v * 1.15));
  const vHat = clampNumber(input.vHat, -4, 4, vHatDefault);
  const timeScale = clampNumber(input.timeScale, 0, 4, DEFAULT_PARAMS.timeScale);

  return {
    R,
    z0,
    v,
    RHat,
    z0Hat,
    vHat,
    timeScale,
    seed: roundSeed(input.seed ?? DEFAULT_PARAMS.seed),
  };
}

export function computeZ(z0: number, v: number, t: number): number {
  return z0 + v * t;
}

export function computeRadiusFromZ(R: number, z: number): number {
  const squared = R * R - z * z;
  return Math.sqrt(Math.max(0, squared));
}

function evaluateState(params: SimParams, t: number): Pick<SimState, "zObs" | "rObs" | "zHat" | "rHat" | "residual"> {
  const zObs = computeZ(params.z0, params.v, t);
  const rObs = computeRadiusFromZ(params.R, zObs);
  const zHat = computeZ(params.z0Hat, params.vHat, t);
  const rHat = computeRadiusFromZ(params.RHat, zHat);

  return {
    zObs,
    rObs,
    zHat,
    rHat,
    residual: rObs - rHat,
  };
}

function setCurrent(state: SimState): void {
  const current = evaluateState(state.params, state.t);
  state.zObs = current.zObs;
  state.rObs = current.rObs;
  state.zHat = current.zHat;
  state.rHat = current.rHat;
  state.residual = current.residual;
}

function appendLog(state: SimState, message: string): void {
  state.runLog.push({
    t: Number(state.t.toFixed(3)),
    message,
  });

  if (state.runLog.length > 64) {
    state.runLog.shift();
  }
}

function addCorrection(
  state: SimState,
  from: number,
  to: number,
  method: "auto-correct" | "manual-correct",
): void {
  if (Math.abs(to - from) < 1e-6) {
    return;
  }

  state.corrections.push({
    t: Number(state.t.toFixed(6)),
    param: "v_hat",
    from: Number(from.toFixed(6)),
    to: Number(to.toFixed(6)),
    method,
  });
}

function pushHistory(state: SimState): void {
  state.history.push({
    t: state.t,
    rObs: state.rObs,
    rHat: state.rHat,
    residual: state.residual,
  });

  const cutoff = state.t - state.historyWindow;
  while (state.history.length > 1 && state.history[0].t < cutoff) {
    state.history.shift();
  }
}

function pushArcPoint(state: SimState): void {
  state.arcHistory.push({
    t: state.t,
    rObs: state.rObs,
    rHat: state.rHat,
    residual: state.residual,
  });
  state.arcPeak = Math.max(state.arcPeak, state.rObs);
}

function buildRunSample(state: SimState): RunSample {
  return {
    t: Number(state.t.toFixed(6)),
    zTruth: Number(state.zObs.toFixed(6)),
    rObs: Number(state.rObs.toFixed(6)),
    rHat: Number(state.rHat.toFixed(6)),
    residual: Number(state.residual.toFixed(6)),
    sliceVisible: state.rObs > 0,
  };
}

function resetRunRecorder(state: SimState): void {
  state.runSamples = [];
  state.isRecordingRun = false;
}

function resetArc(state: SimState): void {
  state.arcHistory = [];
  state.arcFrozen = false;
  state.arcActive = false;
  state.arcPeak = 0;

  if (state.rObs > 0) {
    state.arcActive = true;
    pushArcPoint(state);
  }
}

function clearHistory(state: SimState): void {
  state.t = 0;
  setCurrent(state);
  state.history = [
    {
      t: 0,
      rObs: state.rObs,
      rHat: state.rHat,
      residual: state.residual,
    },
  ];
  resetArc(state);
  state.driftDetected = false;
  state.mismatchModelGone = false;
  state.mismatchMeasurementGone = false;
  state.lastAutoCorrectLogT = -Infinity;
  state.corrections = [];
  state.runLog = [];
  resetRunRecorder(state);

  if (state.rObs > 0) {
    state.isRecordingRun = true;
    state.runSamples = [buildRunSample(state)];
  }
}

function nextRandom(state: SimState): number {
  state.rngState = (1664525 * state.rngState + 1013904223) >>> 0;
  return state.rngState / 0x100000000;
}

export function createSimState(initial?: Partial<SimParams>): SimState {
  const params = normalizeParams(initial ?? {});
  const state: SimState = {
    params,
    running: false,
    slowMode: false,
    autoCorrectVHat: false,
    paramChangeVersion: 0,
    t: 0,
    zObs: 0,
    rObs: 0,
    zHat: 0,
    rHat: 0,
    residual: 0,
    history: [],
    arcHistory: [],
    arcFrozen: false,
    arcActive: false,
    arcPeak: 0,
    driftThreshold: 0.15,
    driftDetected: false,
    mismatchModelGone: false,
    mismatchMeasurementGone: false,
    lastAutoCorrectLogT: -Infinity,
    corrections: [],
    runLog: [],
    recordMode: "slice",
    runSamples: [],
    lastRun: null,
    isRecordingRun: false,
    historyWindow: 15,
    residualWindow: 5,
    rngState: roundSeed(params.seed) >>> 0,
  };

  clearHistory(state);
  return state;
}

export function updateSimParams(state: SimState, next: Partial<SimParams>): void {
  const previousSeed = state.params.seed;
  state.params = normalizeParams({ ...state.params, ...next });

  if (state.params.seed !== previousSeed) {
    state.rngState = roundSeed(state.params.seed) >>> 0;
  }

  state.paramChangeVersion += 1;
  clearHistory(state);
}

export function matchModelToTruth(state: SimState): void {
  const previousVHat = state.params.vHat;
  updateSimParams(state, {
    RHat: state.params.R,
    z0Hat: state.params.z0,
    vHat: state.params.v,
  });
  addCorrection(state, previousVHat, state.params.vHat, "manual-correct");
  appendLog(state, `Correct model: v_hat ${state.params.vHat.toFixed(3)} vs v ${state.params.v.toFixed(3)}`);
}

export function nudgeModelWrong(state: SimState): void {
  const deltaR = (nextRandom(state) - 0.5) * 0.8;
  const deltaZ0 = (nextRandom(state) - 0.5) * 1.2;
  const deltaV = (nextRandom(state) - 0.5) * 0.5;

  updateSimParams(state, {
    RHat: clampNumber(state.params.RHat + deltaR, 0.2, 8, state.params.RHat),
    z0Hat: clampNumber(state.params.z0Hat + deltaZ0, -8, 8, state.params.z0Hat),
    vHat: clampNumber(state.params.vHat + deltaV, -4, 4, state.params.vHat),
  });
  appendLog(state, `Model nudged wrong: v_hat ${state.params.vHat.toFixed(3)} vs v ${state.params.v.toFixed(3)}`);
}

export function shiftReality(state: SimState): void {
  const deltaZ0 = (nextRandom(state) - 0.5) * 1.5;
  const deltaV = (nextRandom(state) - 0.5) * 0.3;

  updateSimParams(state, {
    z0: clampNumber(state.params.z0 + deltaZ0, -8, 8, state.params.z0),
    v: clampNumber(state.params.v + deltaV, -4, 4, state.params.v),
  });
  appendLog(state, `World shift: v ${state.params.v.toFixed(3)} vs v_hat ${state.params.vHat.toFixed(3)}`);
}

export function resetSim(state: SimState): void {
  clearHistory(state);
}

function autoCorrectModel(state: SimState): void {
  if (!state.autoCorrectVHat) {
    return;
  }

  const previousVHat = state.params.vHat;
  const correction = (-0.04 * state.residual * state.zHat) / (Math.abs(state.t) + 1);
  state.params.vHat = clampNumber(state.params.vHat + correction, -4, 4, state.params.vHat);

  if (Math.abs(state.params.vHat - previousVHat) >= 1e-6) {
    addCorrection(state, previousVHat, state.params.vHat, "auto-correct");
    if (state.t - state.lastAutoCorrectLogT >= 0.5) {
      appendLog(
        state,
        `Auto-correct: v_hat ${previousVHat.toFixed(3)} -> ${state.params.vHat.toFixed(3)}`,
      );
      state.lastAutoCorrectLogT = state.t;
    }
  }
}

function updateDriftDetection(state: SimState, previousResidual: number): void {
  const wasDrifting = Math.abs(previousResidual) >= state.driftThreshold;
  const isDrifting = Math.abs(state.residual) >= state.driftThreshold;

  if (!wasDrifting && isDrifting && !state.driftDetected) {
    state.driftDetected = true;
    appendLog(state, `Drift detected: residual ${state.residual.toFixed(3)}`);
  }

  if (wasDrifting && !isDrifting) {
    state.driftDetected = false;
  }
}

function updateMismatchEvents(state: SimState): void {
  const modelGone = state.rHat <= 0 && state.rObs > 0;
  const measurementGone = state.rObs <= 0 && state.rHat > 0;

  if (modelGone && !state.mismatchModelGone) {
    state.mismatchModelGone = true;
    appendLog(state, "Model says: gone. Measurement says: still here.");
  }

  if (!modelGone) {
    state.mismatchModelGone = false;
  }

  if (measurementGone && !state.mismatchMeasurementGone) {
    state.mismatchMeasurementGone = true;
    appendLog(state, "Model says: here. Measurement says: gone.");
  }

  if (!measurementGone) {
    state.mismatchMeasurementGone = false;
  }
}

function updateArcCapture(state: SimState, previousRObs: number): void {
  if (state.arcFrozen) {
    return;
  }

  if (!state.arcActive) {
    if (previousRObs <= 0 && state.rObs > 0) {
      state.arcActive = true;
      pushArcPoint(state);
    }
    return;
  }

  pushArcPoint(state);

  if (previousRObs > 0 && state.rObs <= 0) {
    state.arcActive = false;
    state.arcFrozen = true;
  }
}

function updateRunRecording(state: SimState, previousRObs: number): void {
  if (state.recordMode !== "slice") {
    return;
  }

  const started = previousRObs <= 0 && state.rObs > 0;
  const ended = previousRObs > 0 && state.rObs <= 0;

  if (!state.isRecordingRun && started) {
    state.isRecordingRun = true;
    state.runSamples = [];
  }

  if (!state.isRecordingRun) {
    return;
  }

  state.runSamples.push(buildRunSample(state));

  if (ended) {
    state.isRecordingRun = false;
    state.lastRun = state.runSamples.map((sample) => ({ ...sample }));
    state.runSamples = [];
  }
}

function advanceState(state: SimState, dtSeconds: number): void {
  if (dtSeconds <= 0) {
    return;
  }

  const maxStep = 1 / 60;
  const steps = Math.max(1, Math.ceil(dtSeconds / maxStep));
  const subStep = dtSeconds / steps;

  for (let index = 0; index < steps; index += 1) {
    const previousRObs = state.rObs;
    const previousResidual = state.residual;
    state.t += subStep;
    setCurrent(state);
    autoCorrectModel(state);
    setCurrent(state);
    updateDriftDetection(state, previousResidual);
    updateMismatchEvents(state);
    pushHistory(state);
    updateArcCapture(state, previousRObs);
    updateRunRecording(state, previousRObs);
  }
}

export function getEffectiveTimeScale(state: SimState): number {
  return state.slowMode ? Math.min(state.params.timeScale, 0.5) : state.params.timeScale;
}

export function stepSim(state: SimState, dtSeconds: number): void {
  if (!state.running || dtSeconds <= 0) {
    return;
  }

  const cappedWallDt = Math.min(dtSeconds, 0.1);
  const scaledDt = cappedWallDt * getEffectiveTimeScale(state);
  advanceState(state, scaledDt);
}

export function stepOnce(state: SimState, dtStep: number = DT_STEP): boolean {
  if (state.running) {
    return false;
  }

  advanceState(state, dtStep);
  return true;
}

export function stepDeterministic(state: SimState, dtSeconds: number): void {
  advanceState(state, dtSeconds);
}

export function getRollingRmse(state: SimState): number | null {
  return getResidualMetrics(state, state.residualWindow).rmse;
}

export function getResidualMetrics(state: SimState, windowSeconds: number): ResidualMetrics {
  const cutoff = Math.max(0, state.t - Math.max(0, windowSeconds));
  const samples = state.history.filter((point) => point.t >= cutoff);

  if (samples.length === 0) {
    return {
      rmse: null,
      maxAbsResidual: null,
    };
  }

  const meanSquare =
    samples.reduce((sum, point) => sum + point.residual * point.residual, 0) / samples.length;

  return {
    rmse: Math.sqrt(meanSquare),
    maxAbsResidual: samples.reduce(
      (maxValue, point) => Math.max(maxValue, Math.abs(point.residual)),
      0,
    ),
  };
}

export function getArcDuration(state: SimState): number {
  if (state.arcHistory.length < 2) {
    return 0;
  }

  return state.arcHistory[state.arcHistory.length - 1].t - state.arcHistory[0].t;
}

export function runSanityChecks(): void {
  const epsilon = 1e-6;
  const R = 2.75;
  const centered = computeRadiusFromZ(R, 0);
  const outside = computeRadiusFromZ(R, R + 0.25);

  if (Math.abs(centered - R) > epsilon || outside !== 0) {
    console.warn("Sanity checks failed for constrained observation simulation.");
  }
}
