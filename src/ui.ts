import {
  computeZ,
  DEFAULT_PARAMS,
  DT_STEP,
  getArcDuration,
  getEffectiveTimeScale,
  getRollingRmse,
  matchModelToTruth,
  normalizeParams,
  nudgeModelWrong,
  resetSim,
  shiftReality,
  stepDeterministic,
  stepOnce,
  updateSimParams,
  type HistoryPoint,
  type RunSample,
  type SimParams,
  type SimState,
} from "./sim";

type UIElements = {
  playPauseBtn: HTMLButtonElement;
  stepBtn: HTMLButtonElement;
  resetBtn: HTMLButtonElement;
  copyLinkBtn: HTMLButtonElement;
  exportJsonBtn: HTMLButtonElement;
  exportLastRunBtn: HTMLButtonElement;
  autoExportLastRunInput: HTMLInputElement;
  lastRunStatus: HTMLElement;
  open3dBtn: HTMLButtonElement;
  dev3dBaseInput: HTMLInputElement;
  paperModeBtn: HTMLButtonElement;
  paperModeStatus: HTMLElement;
  paperModeSummary: HTMLElement;
  worldShiftBtn: HTMLButtonElement;
  timeScaleInput: HTMLInputElement;
  timeScaleValue: HTMLOutputElement;
  slowModeInput: HTMLInputElement;
  rInput: HTMLInputElement;
  rValue: HTMLOutputElement;
  z0Input: HTMLInputElement;
  z0Value: HTMLOutputElement;
  vInput: HTMLInputElement;
  vValue: HTMLOutputElement;
  seedInput: HTMLInputElement;
  rHatInput: HTMLInputElement;
  rHatValue: HTMLOutputElement;
  z0HatInput: HTMLInputElement;
  z0HatValue: HTMLOutputElement;
  vHatInput: HTMLInputElement;
  vHatValue: HTMLOutputElement;
  nudgeModelBtn: HTMLButtonElement;
  matchTruthBtn: HTMLButtonElement;
  autoCorrectInput: HTMLInputElement;
  truthValue: HTMLElement;
  modelTruthValue: HTMLElement;
  arcStatusValue: HTMLElement;
  arcDurationValue: HTMLElement;
  arcPeakValue: HTMLElement;
  driftThresholdValue: HTMLElement;
  residualNowValue: HTMLElement;
  rmseValue: HTMLElement;
  runLogList: HTMLElement;
  statusText: HTMLElement;
};

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing UI element: ${id}`);
  }

  return element as T;
}

function parseNumber(value: string | null, fallback: number): number {
  if (value === null || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseInteger(value: string | null, fallback: number): number {
  if (value === null || value.trim() === "") {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function decodeParamsFromUrl(search: string): Partial<SimParams> {
  const query = new URLSearchParams(search);

  return normalizeParams({
    R: parseNumber(query.get("R"), DEFAULT_PARAMS.R),
    z0: parseNumber(query.get("z0"), DEFAULT_PARAMS.z0),
    v: parseNumber(query.get("v"), DEFAULT_PARAMS.v),
    RHat: parseNumber(query.get("RHat"), DEFAULT_PARAMS.RHat),
    z0Hat: parseNumber(query.get("z0Hat"), DEFAULT_PARAMS.z0Hat),
    vHat: parseNumber(query.get("vHat"), DEFAULT_PARAMS.vHat),
    timeScale: parseNumber(query.get("timeScale"), DEFAULT_PARAMS.timeScale),
    seed: parseInteger(query.get("seed"), DEFAULT_PARAMS.seed),
  });
}

export function encodeParamsToUrl(params: SimParams): string {
  const query = new URLSearchParams();
  query.set("R", trimNumber(params.R));
  query.set("z0", trimNumber(params.z0));
  query.set("v", trimNumber(params.v));
  query.set("RHat", trimNumber(params.RHat));
  query.set("z0Hat", trimNumber(params.z0Hat));
  query.set("vHat", trimNumber(params.vHat));
  query.set("timeScale", trimNumber(params.timeScale));
  query.set("seed", String(Math.trunc(params.seed)));

  const url = new URL(window.location.href);
  url.search = query.toString();
  url.hash = "";
  return url.toString();
}

function trimNumber(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function setStatus(elements: UIElements, text: string): void {
  elements.statusText.textContent = text;
}

function setPaperStatus(elements: UIElements, text: string): void {
  elements.paperModeStatus.textContent = `Paper Mode: ${text}`;
}

function setPaperSummary(elements: UIElements, text: string): void {
  elements.paperModeSummary.textContent = text;
}

function setLastRunStatus(elements: UIElements, text: string): void {
  elements.lastRunStatus.textContent = text;
}

let statefulPlayLabel = "Pause";

function getEffectiveTimeScaleBounded(timeScale: number, slowMode: boolean): number {
  return slowMode ? Math.min(timeScale, 0.5) : timeScale;
}

function updateOutputs(elements: UIElements, state: SimState): void {
  const params = state.params;
  const effectiveLabel = `${getEffectiveTimeScaleBounded(params.timeScale, state.slowMode).toFixed(2)}x`;
  const rawLabel = `${params.timeScale.toFixed(2)}x`;

  elements.timeScaleValue.value =
    state.slowMode && params.timeScale > 0.5 ? `${rawLabel} -> ${effectiveLabel}` : rawLabel;
  elements.rValue.value = params.R.toFixed(2);
  elements.z0Value.value = params.z0.toFixed(2);
  elements.vValue.value = params.v.toFixed(2);
  elements.rHatValue.value = params.RHat.toFixed(2);
  elements.z0HatValue.value = params.z0Hat.toFixed(2);
  elements.vHatValue.value = params.vHat.toFixed(2);
  elements.seedInput.value = String(params.seed);
  elements.playPauseBtn.textContent = statefulPlayLabel;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    return false;
  }

  const helper = document.createElement("textarea");
  helper.value = value;
  helper.setAttribute("readonly", "true");
  helper.style.position = "absolute";
  helper.style.left = "-9999px";
  document.body.appendChild(helper);
  helper.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }

  document.body.removeChild(helper);
  return copied;
}

type ExportOptions = {
  sampleSource?: HistoryPoint[];
  runSource?: RunSample[];
  timestamp?: string;
  scenarioLabel?: string;
  correctionEnabled?: boolean;
  corrections?: SimState["corrections"];
  events?: SimState["runLog"];
  paramsSnapshot?: SimParams;
  driftThreshold?: number;
  exportKind?: "live" | "captured" | "paper_pre" | "paper_post";
  paperMeta?: {
    paperMode: boolean;
    recordMode: "slice";
    durations: {
      pre: number;
      post: number;
    };
    dt: number;
    summary: string;
  };
};

type ExportSample = {
  t: number;
  r_obs: number;
  r_hat: number;
  residual: number;
  sliceVisible: boolean;
  z_truth: number;
};

type ExportMetrics = {
  sampleCountAll: number;
  sampleCountActive: number;
  rmseAll: number | null;
  rmseActive: number | null;
  maxAbsResidualAll: number | null;
  maxAbsResidualActive: number | null;
};

type CapturedSnapshot = {
  samples: RunSample[];
  params: SimParams;
  correctionEnabled: boolean;
  driftThreshold: number;
  corrections: SimState["corrections"];
  events: SimState["runLog"];
};

function buildExportSamples(state: Pick<SimState, "params">, sampleSource: HistoryPoint[]): ExportSample[] {
  return sampleSource.map((point) => {
    const rObs = Number(point.rObs.toFixed(6));
    const rHat = Number(point.rHat.toFixed(6));
    const residual = Number(point.residual.toFixed(6));

    return {
      t: Number(point.t.toFixed(6)),
      r_obs: rObs,
      r_hat: rHat,
      residual,
      sliceVisible: rObs > 0,
      z_truth: Number(computeZ(state.params.z0, state.params.v, point.t).toFixed(6)),
    };
  });
}

function buildExportSamplesFromRunSamples(runSource: RunSample[]): ExportSample[] {
  return runSource.map((sample) => ({
    t: Number(sample.t.toFixed(6)),
    r_obs: Number(sample.rObs.toFixed(6)),
    r_hat: Number(sample.rHat.toFixed(6)),
    residual: Number(sample.residual.toFixed(6)),
    sliceVisible: sample.rObs > 0,
    z_truth: Number(sample.zTruth.toFixed(6)),
  }));
}

function computeExportMetrics(samples: ExportSample[]): ExportMetrics {
  const residualSamples = samples.filter((sample) => Number.isFinite(sample.residual));
  const activeResidualSamples = residualSamples.filter((sample) => sample.sliceVisible);

  const computeRmse = (items: ExportSample[]): number | null => {
    if (items.length === 0) {
      return null;
    }

    const meanSquare =
      items.reduce((sum, sample) => sum + sample.residual * sample.residual, 0) / items.length;
    return Math.sqrt(meanSquare);
  };

  const computeMaxAbs = (items: ExportSample[]): number | null => {
    if (items.length === 0) {
      return null;
    }

    return items.reduce((maxValue, sample) => Math.max(maxValue, Math.abs(sample.residual)), 0);
  };

  return {
    sampleCountAll: samples.length,
    sampleCountActive: samples.filter((sample) => sample.sliceVisible).length,
    rmseAll: computeRmse(residualSamples),
    rmseActive: computeRmse(activeResidualSamples),
    maxAbsResidualAll: computeMaxAbs(residualSamples),
    maxAbsResidualActive: computeMaxAbs(activeResidualSamples),
  };
}

function roundMetric(value: number | null): number | null {
  return value === null ? null : Number(value.toFixed(6));
}

function buildExportPayload(state: SimState, options: ExportOptions = {}) {
  const samplesSource = options.sampleSource ?? (state.arcHistory.length > 0 ? state.arcHistory : state.history);
  const params = options.paramsSnapshot ?? state.params;
  const correctionEnabled = options.correctionEnabled ?? state.autoCorrectVHat;
  const timestamp = options.timestamp ?? new Date().toISOString();
  const corrections = options.corrections ?? state.corrections;
  const events = options.events ?? state.runLog;
  const driftThreshold = options.driftThreshold ?? state.driftThreshold;
  const paperMeta = options.paperMeta;
  const samples = options.runSource
    ? buildExportSamplesFromRunSamples(options.runSource)
    : buildExportSamples({ params }, samplesSource);
  const metrics = computeExportMetrics(samples);
  const primaryRmse = metrics.rmseActive ?? metrics.rmseAll;
  const scenarioLabel =
    options.scenarioLabel ??
    (corrections.length > 0 &&
    primaryRmse !== null &&
    primaryRmse < driftThreshold
      ? "post-correction"
      : "pre-correction");

  const meta: Record<string, unknown> = {
    title: "Constrained Observation Lab",
    timestampISO: timestamp,
    exportKind: options.exportKind ?? "live",
    seed: params.seed,
    timeScale: params.timeScale,
    metrics: {
      sampleCountAll: metrics.sampleCountAll,
      sampleCountActive: metrics.sampleCountActive,
      rmseAll: roundMetric(metrics.rmseAll),
      rmseActive: roundMetric(metrics.rmseActive),
      maxAbsResidualAll: roundMetric(metrics.maxAbsResidualAll),
      maxAbsResidualActive: roundMetric(metrics.maxAbsResidualActive),
    },
  };

  if (paperMeta) {
    meta.paperMode = true;
    meta.recordMode = paperMeta.recordMode;
    meta.durations = paperMeta.durations;
    meta.dt = paperMeta.dt;
    meta.summary = paperMeta.summary;
    meta.truthParams = {
      R: params.R,
      z0: params.z0,
      v: params.v,
    };
    meta.modelParams = {
      R_hat: params.RHat,
      z0_hat: params.z0Hat,
      v_hat: params.vHat,
    };
    meta.driftThreshold = driftThreshold;
    meta.correctionEnabled = correctionEnabled;
    meta.runLog = events;
  }

  return {
    schemaVersion: "1.0",
    demoId: "constrained_observation_2d",
    exportKind: options.exportKind ?? "live",
    paperMode: Boolean(paperMeta),
    units: {
      t: "seconds",
      r: "world_units",
      z: "world_units",
    },
    meta,
    correctionEnabled,
    driftThreshold,
    scenarioLabel,
    truthParams: {
      R: params.R,
      z0: params.z0,
      v: params.v,
    },
    modelParams: {
      R_hat: params.RHat,
      z0_hat: params.z0Hat,
      v_hat: params.vHat,
    },
    corrections,
    events,
    samples,
  };
}

function makeExportFilename(date: Date, suffix = ""): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");

  const prefix = suffix ? `constrained_observation_${suffix}` : "constrained_observation";
  return `${prefix}_${yyyy}${mm}${dd}_${hh}${min}${ss}.json`;
}

function downloadJsonFile(payload: unknown, filenameSuffix = "", timestamp = new Date()): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = makeExportFilename(timestamp, filenameSuffix);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const THREE_D_BASE_PATH = "./constrained_observation_3d/";
const THREE_D_DEV_BASE_KEY = "constrained_observation_3d_dev_base_url";
const DEFAULT_THREE_D_DEV_BASE = "http://localhost:5174/";

function build3dDemoUrl(params: SimParams): string {
  const devBase = window.localStorage.getItem(THREE_D_DEV_BASE_KEY)?.trim() ?? "";
  const isLocal = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  const url = (devBase && isLocal) ? new URL(devBase) : new URL(THREE_D_BASE_PATH, window.location.href);
  url.searchParams.set("R", trimNumber(params.R));
  url.searchParams.set("z0", trimNumber(params.z0));
  url.searchParams.set("v", trimNumber(params.v));
  url.searchParams.set("timeScale", trimNumber(params.timeScale));
  url.searchParams.set("seed", String(Math.trunc(params.seed)));
  return url.toString();
}

export function wireUI(state: SimState): () => void {
  const elements: UIElements = {
    playPauseBtn: getElement<HTMLButtonElement>("playPauseBtn"),
    stepBtn: getElement<HTMLButtonElement>("stepBtn"),
    resetBtn: getElement<HTMLButtonElement>("resetBtn"),
    copyLinkBtn: getElement<HTMLButtonElement>("copyLinkBtn"),
    exportJsonBtn: getElement<HTMLButtonElement>("exportJsonBtn"),
    exportLastRunBtn: getElement<HTMLButtonElement>("exportLastRunBtn"),
    autoExportLastRunInput: getElement<HTMLInputElement>("autoExportLastRunInput"),
    lastRunStatus: getElement<HTMLElement>("lastRunStatus"),
    open3dBtn: getElement<HTMLButtonElement>("open3dBtn"),
    dev3dBaseInput: getElement<HTMLInputElement>("dev3dBaseInput"),
    paperModeBtn: getElement<HTMLButtonElement>("paperModeBtn"),
    paperModeStatus: getElement<HTMLElement>("paperModeStatus"),
    paperModeSummary: getElement<HTMLElement>("paperModeSummary"),
    worldShiftBtn: getElement<HTMLButtonElement>("worldShiftBtn"),
    timeScaleInput: getElement<HTMLInputElement>("timeScaleInput"),
    timeScaleValue: getElement<HTMLOutputElement>("timeScaleValue"),
    slowModeInput: getElement<HTMLInputElement>("slowModeInput"),
    rInput: getElement<HTMLInputElement>("rInput"),
    rValue: getElement<HTMLOutputElement>("rValue"),
    z0Input: getElement<HTMLInputElement>("z0Input"),
    z0Value: getElement<HTMLOutputElement>("z0Value"),
    vInput: getElement<HTMLInputElement>("vInput"),
    vValue: getElement<HTMLOutputElement>("vValue"),
    seedInput: getElement<HTMLInputElement>("seedInput"),
    rHatInput: getElement<HTMLInputElement>("rHatInput"),
    rHatValue: getElement<HTMLOutputElement>("rHatValue"),
    z0HatInput: getElement<HTMLInputElement>("z0HatInput"),
    z0HatValue: getElement<HTMLOutputElement>("z0HatValue"),
    vHatInput: getElement<HTMLInputElement>("vHatInput"),
    vHatValue: getElement<HTMLOutputElement>("vHatValue"),
    nudgeModelBtn: getElement<HTMLButtonElement>("nudgeModelBtn"),
    matchTruthBtn: getElement<HTMLButtonElement>("matchTruthBtn"),
    autoCorrectInput: getElement<HTMLInputElement>("autoCorrectInput"),
    truthValue: getElement<HTMLElement>("truthValue"),
    modelTruthValue: getElement<HTMLElement>("modelTruthValue"),
    arcStatusValue: getElement<HTMLElement>("arcStatusValue"),
    arcDurationValue: getElement<HTMLElement>("arcDurationValue"),
    arcPeakValue: getElement<HTMLElement>("arcPeakValue"),
    driftThresholdValue: getElement<HTMLElement>("driftThresholdValue"),
    residualNowValue: getElement<HTMLElement>("residualNowValue"),
    rmseValue: getElement<HTMLElement>("rmseValue"),
    runLogList: getElement<HTMLElement>("runLogList"),
    statusText: getElement<HTMLElement>("statusText"),
  };

  let autoExportLastRun = false;
  let exportedLastRunRef: RunSample[] | null = null;
  let capturedSnapshot: CapturedSnapshot | null = null;
  let suppressAutoExport = false;

  const syncInputs = (): void => {
    const params = state.params;

    elements.timeScaleInput.value = String(params.timeScale);
    elements.slowModeInput.checked = state.slowMode;
    elements.rInput.value = String(params.R);
    elements.z0Input.value = String(params.z0);
    elements.vInput.value = String(params.v);
    elements.rHatInput.value = String(params.RHat);
    elements.z0HatInput.value = String(params.z0Hat);
    elements.vHatInput.value = String(params.vHat);
    elements.autoCorrectInput.checked = state.autoCorrectVHat;
    statefulPlayLabel = state.running ? "Pause" : "Play";
    elements.stepBtn.disabled = state.running;
    elements.truthValue.textContent = `z(t) = ${state.zObs.toFixed(3)}`;
    elements.modelTruthValue.textContent = `ẑ(t) = ${state.zHat.toFixed(3)}`;
    elements.arcStatusValue.textContent = `Arc: ${state.arcFrozen ? "captured" : "recording"}`;
    elements.arcDurationValue.textContent = `Duration: ${getArcDuration(state).toFixed(2)}s`;
    elements.arcPeakValue.textContent = `Peak r: ${state.arcPeak.toFixed(3)}`;
    elements.driftThresholdValue.textContent = state.driftThreshold.toFixed(2);
    elements.residualNowValue.textContent = `Residual: ${state.residual.toFixed(3)}`;

    const rmse = getRollingRmse(state);
    elements.rmseValue.textContent = rmse === null ? "RMSE: —" : `RMSE: ${rmse.toFixed(3)}`;
    elements.runLogList.innerHTML = "";

    const recentEntries = state.runLog.slice(-8);
    if (recentEntries.length === 0) {
      const empty = document.createElement("li");
      empty.textContent = "No run events yet.";
      elements.runLogList.appendChild(empty);
    } else {
      recentEntries.forEach((entry) => {
        const item = document.createElement("li");
        item.textContent = `t=${entry.t.toFixed(2)}s: ${entry.message}`;
        elements.runLogList.appendChild(item);
      });
    }

    updateOutputs(elements, state);
    elements.exportLastRunBtn.disabled = !state.lastRun;
    elements.autoExportLastRunInput.checked = autoExportLastRun;

    if (!state.lastRun) {
      setLastRunStatus(elements, "Last run: none yet.");
      return;
    }

    const activeCount = state.lastRun.filter((sample) => sample.sliceVisible).length;
    const duration =
      state.lastRun.length > 1 ? state.lastRun[state.lastRun.length - 1].t - state.lastRun[0].t : 0;
    setLastRunStatus(
      elements,
      `Last run: ${duration.toFixed(2)}s, ${state.lastRun.length} samples (active: ${activeCount})`,
    );

    if (autoExportLastRun && !suppressAutoExport && state.lastRun !== exportedLastRunRef) {
      void exportLastRun();
    }
  };

  let paperModeRunning = false;

  const applyPatch = (next: Partial<SimParams>, message = ""): void => {
    updateSimParams(state, next);
    exportedLastRunRef = state.lastRun;
    syncInputs();
    setStatus(elements, message);
  };

  const snapshotLastRun = (): CapturedSnapshot | null => {
    if (!state.lastRun || state.lastRun.length === 0) {
      return null;
    }

    return {
      samples: state.lastRun.map((sample) => ({ ...sample })),
      params: { ...state.params },
      correctionEnabled: state.autoCorrectVHat,
      driftThreshold: state.driftThreshold,
      corrections: state.corrections.map((entry) => ({ ...entry })),
      events: state.runLog.map((entry) => ({ ...entry })),
    };
  };

  const exportLastRun = (): boolean => {
    const snapshot = snapshotLastRun();
    if (!snapshot) {
      setLastRunStatus(elements, "Run once first.");
      setStatus(elements, "Run once before exporting the last run.");
      return false;
    }

    capturedSnapshot = snapshot;
    downloadJsonFile(
      buildExportPayload(state, {
        runSource: capturedSnapshot.samples,
        paramsSnapshot: capturedSnapshot.params,
        correctionEnabled: capturedSnapshot.correctionEnabled,
        driftThreshold: capturedSnapshot.driftThreshold,
        corrections: capturedSnapshot.corrections,
        events: capturedSnapshot.events,
        exportKind: "captured",
      }),
    );
    exportedLastRunRef = state.lastRun;
    setStatus(elements, "Last run exported as JSON.");
    return true;
  };

  const waitForNextFrame = (): Promise<void> =>
    new Promise((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });

  const armRecorderForPaperRun = (wrongVHat: number, enableCorrection: boolean): void => {
    state.running = false;
    state.autoCorrectVHat = enableCorrection;
    updateSimParams(state, {
      RHat: state.params.R,
      z0Hat: state.params.z0,
      vHat: wrongVHat,
    });
    state.lastRun = null;
    state.runSamples = state.rObs > 0
      ? [
          {
            t: Number(state.t.toFixed(6)),
            zTruth: Number(state.zObs.toFixed(6)),
            rObs: Number(state.rObs.toFixed(6)),
            rHat: Number(state.rHat.toFixed(6)),
            residual: Number(state.residual.toFixed(6)),
            sliceVisible: state.rObs > 0,
          },
        ]
      : [];
    state.isRecordingRun = state.rObs > 0;
  };

  const runUntilLastRun = async (dtSeconds: number): Promise<RunSample[]> => {
    const maxSteps = 60 * 60;
    let steps = 0;

    while (!state.lastRun && steps < maxSteps) {
      const chunkSize = Math.min(12, maxSteps - steps);
      for (let index = 0; index < chunkSize; index += 1) {
        stepDeterministic(state, dtSeconds);
        steps += 1;
        if (state.lastRun) {
          break;
        }
      }
      syncInputs();
      await waitForNextFrame();
    }

    if (!state.lastRun) {
      throw new Error("Paper Mode could not complete a recorded run.");
    }

    return state.lastRun.map((sample) => ({ ...sample }));
  };

  const generatePaperArtifacts = async (): Promise<void> => {
    if (paperModeRunning) {
      return;
    }

    suppressAutoExport = true;
    paperModeRunning = true;
    elements.paperModeBtn.disabled = true;
    setPaperStatus(elements, "running");
    setPaperSummary(elements, "");
    setStatus(elements, "Paper Mode is generating deterministic artifacts.");

    const paperDt = 1 / 60;
    const exportStamp = new Date();
    const exportTimestamp = exportStamp.toISOString();
    const wrongVHat = normalizeParams({
      ...state.params,
      RHat: state.params.R,
      z0Hat: state.params.z0,
      vHat: state.params.v * 1.15,
    }).vHat;

    armRecorderForPaperRun(wrongVHat, false);
    const preParams = { ...state.params };
    syncInputs();

    try {
      const preRun = await runUntilLastRun(paperDt);
      const preEvents = state.runLog.map((entry) => ({ ...entry }));
      const preCorrections: SimState["corrections"] = [];
      const preDuration =
        preRun.length > 1 ? preRun[preRun.length - 1].t - preRun[0].t : 0;

      armRecorderForPaperRun(wrongVHat, true);
      const postParams = { ...state.params };
      syncInputs();
      const postRun = await runUntilLastRun(paperDt);
      const postCorrections = state.corrections.map((entry) => ({ ...entry }));
      const postEvents = state.runLog.map((entry) => ({ ...entry }));
      const postDuration =
        postRun.length > 1 ? postRun[postRun.length - 1].t - postRun[0].t : 0;

      const paperMeta = {
        paperMode: true,
        recordMode: "slice" as const,
        durations: {
          pre: preDuration,
          post: postDuration,
        },
        dt: paperDt,
        summary: "",
      };

      const preExport = buildExportPayload(state, {
        runSource: preRun,
        timestamp: exportTimestamp,
        scenarioLabel: "paper_pre",
        exportKind: "paper_pre",
        paramsSnapshot: preParams,
        correctionEnabled: false,
        corrections: preCorrections,
        events: preEvents,
        paperMeta,
      });
      const postExport = buildExportPayload(state, {
        runSource: postRun,
        timestamp: exportTimestamp,
        scenarioLabel: "paper_post",
        exportKind: "paper_post",
        paramsSnapshot: postParams,
        correctionEnabled: true,
        corrections: postCorrections,
        events: postEvents,
        paperMeta,
      });

      const preExportMetrics = (preExport.meta as { metrics: ExportMetrics }).metrics;
      const postExportMetrics = (postExport.meta as { metrics: ExportMetrics }).metrics;
      const rmsePre = preExportMetrics.rmseActive ?? preExportMetrics.rmseAll;
      const rmsePost = postExportMetrics.rmseActive ?? postExportMetrics.rmseAll;
      const maxPre = preExportMetrics.maxAbsResidualActive ?? preExportMetrics.maxAbsResidualAll;
      const maxPost = postExportMetrics.maxAbsResidualActive ?? postExportMetrics.maxAbsResidualAll;
      const summaryText =
        `RMSE(active) pre ${rmsePre === null ? "—" : rmsePre.toFixed(3)} -> post ${rmsePost === null ? "—" : rmsePost.toFixed(3)} | ` +
        `max(active) pre ${maxPre === null ? "—" : maxPre.toFixed(3)} -> post ${maxPost === null ? "—" : maxPost.toFixed(3)} | ` +
        `R=${state.params.R.toFixed(2)}, z0=${state.params.z0.toFixed(2)}, v=${state.params.v.toFixed(2)}`;
      (preExport.meta as { summary?: string }).summary = summaryText;
      (postExport.meta as { summary?: string }).summary = summaryText;

      const bundle = {
        schemaVersion: "1.0",
        demoId: "constrained_observation_2d",
        bundleType: "paper_bundle",
        meta: {
          timestampISO: exportTimestamp,
          dt: paperDt,
          recordMode: "slice",
          durations: {
            preSeconds: Number(preDuration.toFixed(6)),
            postSeconds: Number(postDuration.toFixed(6)),
          },
          summary: summaryText,
        },
        pre: preExport,
        post: postExport,
      };
      const bundleFilename = makeExportFilename(exportStamp, "paper_bundle");

      downloadJsonFile(bundle, "paper_bundle", exportStamp);

      setPaperStatus(elements, "done");
      setPaperSummary(elements, summaryText);
      setStatus(elements, `Paper bundle exported: ${bundleFilename}`);
    } catch {
      setPaperStatus(elements, "idle");
      setPaperSummary(elements, "");
      setStatus(elements, "Paper Mode failed before export completed.");
    } finally {
      suppressAutoExport = false;
      paperModeRunning = false;
      elements.paperModeBtn.disabled = false;
      syncInputs();
    }
  };

  if (!window.localStorage.getItem(THREE_D_DEV_BASE_KEY)) {
    window.localStorage.setItem(THREE_D_DEV_BASE_KEY, DEFAULT_THREE_D_DEV_BASE);
  }
  elements.dev3dBaseInput.value = window.localStorage.getItem(THREE_D_DEV_BASE_KEY) ?? ((window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") ? DEFAULT_THREE_D_DEV_BASE : "");

  elements.playPauseBtn.addEventListener("click", () => {
    state.running = !state.running;
    syncInputs();
  });

  elements.stepBtn.addEventListener("click", () => {
    if (!stepOnce(state, DT_STEP)) {
      setStatus(elements, "Pause to step in fixed 0.05s increments.");
      return;
    }

    syncInputs();
    setStatus(elements, `Advanced by ${DT_STEP.toFixed(2)}s.`);
  });

  elements.resetBtn.addEventListener("click", () => {
    state.running = false;
    resetSim(state);
    exportedLastRunRef = state.lastRun;
    syncInputs();
    setStatus(elements, "Simulation reset to t = 0 and paused.");
  });

  elements.copyLinkBtn.addEventListener("click", async () => {
    const link = encodeParamsToUrl(state.params);
    const copied = await copyText(link);
    setStatus(elements, copied ? "Permalink copied." : "Clipboard unavailable.");
  });

  elements.exportJsonBtn.addEventListener("click", () => {
    downloadJsonFile(buildExportPayload(state));
    setStatus(elements, "Run data exported as JSON.");
  });

  elements.exportLastRunBtn.addEventListener("click", () => {
    void exportLastRun();
  });

  elements.paperModeBtn.addEventListener("click", () => {
    void generatePaperArtifacts();
  });

  elements.open3dBtn.addEventListener("click", () => {
    window.open(build3dDemoUrl(state.params), "_blank", "noopener,noreferrer");
    setStatus(elements, "Opened 3D demo with current reality settings.");
  });

  elements.dev3dBaseInput.addEventListener("input", () => {
    const nextValue = elements.dev3dBaseInput.value.trim();
    window.localStorage.setItem(THREE_D_DEV_BASE_KEY, nextValue);
  });

  elements.autoExportLastRunInput.addEventListener("change", () => {
    autoExportLastRun = elements.autoExportLastRunInput.checked;
    syncInputs();
    setStatus(elements, autoExportLastRun ? "Auto-export on run end enabled." : "Auto-export on run end disabled.");
  });

  elements.worldShiftBtn.addEventListener("click", () => {
    shiftReality(state);
    exportedLastRunRef = state.lastRun;
    syncInputs();
    setStatus(elements, "Reality shifted. History reset.");
  });

  elements.timeScaleInput.addEventListener("input", () => {
    applyPatch({ timeScale: Number(elements.timeScaleInput.value) });
  });

  elements.slowModeInput.addEventListener("change", () => {
    state.slowMode = elements.slowModeInput.checked;
    syncInputs();
    const effective = getEffectiveTimeScale(state);
    setStatus(
      elements,
      state.slowMode
        ? `Slow mode on. Effective speed capped at ${effective.toFixed(2)}x.`
        : "Slow mode off.",
    );
  });

  elements.rInput.addEventListener("input", () => {
    applyPatch({ R: Number(elements.rInput.value) }, "Reality changed. History reset.");
  });

  elements.z0Input.addEventListener("input", () => {
    applyPatch({ z0: Number(elements.z0Input.value) }, "Reality changed. History reset.");
  });

  elements.vInput.addEventListener("input", () => {
    applyPatch({ v: Number(elements.vInput.value) }, "Reality changed. History reset.");
  });

  elements.seedInput.addEventListener("change", () => {
    applyPatch({ seed: parseInteger(elements.seedInput.value, state.params.seed) });
  });

  elements.rHatInput.addEventListener("input", () => {
    applyPatch({ RHat: Number(elements.rHatInput.value) }, "Model changed. History reset.");
  });

  elements.z0HatInput.addEventListener("input", () => {
    applyPatch({ z0Hat: Number(elements.z0HatInput.value) }, "Model changed. History reset.");
  });

  elements.vHatInput.addEventListener("input", () => {
    applyPatch({ vHat: Number(elements.vHatInput.value) }, "Model changed. History reset.");
  });

  elements.nudgeModelBtn.addEventListener("click", () => {
    nudgeModelWrong(state);
    exportedLastRunRef = state.lastRun;
    syncInputs();
    setStatus(elements, "Model nudged away from reality. History reset.");
  });

  elements.matchTruthBtn.addEventListener("click", () => {
    matchModelToTruth(state);
    exportedLastRunRef = state.lastRun;
    syncInputs();
    setStatus(elements, "Model corrected to match reality. History reset.");
  });

  elements.autoCorrectInput.addEventListener("change", () => {
    state.autoCorrectVHat = elements.autoCorrectInput.checked;
    syncInputs();
    setStatus(elements, state.autoCorrectVHat ? "Auto-correct model enabled." : "Auto-correct model disabled.");
  });

  syncInputs();
  setPaperStatus(elements, "idle");
  setPaperSummary(elements, "");
  return syncInputs;
}
