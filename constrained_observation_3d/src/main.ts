import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type Params = {
  R: number;
  z0: number;
  v: number;
  timeScale: number;
};

type RunLabel = "A" | "B";
type SamplePoint = {
  t: number;
  z: number;
  r: number;
  sliceVisible: boolean;
  probeDistance?: number;
  probeVisible?: boolean;
};
type ExportSample = SamplePoint;
const TWO_D_BASE_PATH = "../";
const TWO_D_DEV_BASE_KEY = "constrained_observation_2d_dev_base_url";
const DEFAULT_TWO_D_DEV_BASE = "http://localhost:5173/";
const initialQuery = new URLSearchParams(window.location.search);
const DEFAULT_PARAMS: Params = {
  R: 2.4,
  z0: -3,
  v: 0.8,
  timeScale: 1,
};

function clampNumber(value: number | null, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}

function parseNumber(value: string | null): number | null {
  if (value === null || value.trim() === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseViewParam(value: string | null): boolean | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "slice") {
    return true;
  }

  if (normalized === "truth") {
    return false;
  }

  return null;
}

function parseRunParam(value: string | null): RunLabel | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toUpperCase();
  return normalized === "A" || normalized === "B" ? normalized : null;
}

function parseBoolParam(value: string | null): boolean | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "1" || normalized === "true") {
    return true;
  }

  if (normalized === "0" || normalized === "false") {
    return false;
  }

  return null;
}

function decodeParamsFromUrl(): {
  params: Params;
  initSource: "defaults" | "from URL";
  sliceOnly: boolean;
  activeRun: RunLabel;
  showProbe: boolean;
} {
  const rawR = parseNumber(initialQuery.get("R"));
  const rawZ0 = parseNumber(initialQuery.get("z0"));
  const rawV = parseNumber(initialQuery.get("v"));
  const rawTimeScale = parseNumber(initialQuery.get("timeScale"));
  const rawView = parseViewParam(initialQuery.get("view"));
  const rawRun = parseRunParam(initialQuery.get("activeRun"));
  const rawShowProbe = parseBoolParam(initialQuery.get("showProbe"));

  const hasUrlValues =
    rawR !== null ||
    rawZ0 !== null ||
    rawV !== null ||
    rawTimeScale !== null ||
    rawView !== null ||
    rawRun !== null ||
    rawShowProbe !== null;

  return {
    params: {
      R: clampNumber(rawR, 0.4, 5, DEFAULT_PARAMS.R),
      z0: clampNumber(rawZ0, -6, 6, DEFAULT_PARAMS.z0),
      v: clampNumber(rawV, -3, 3, DEFAULT_PARAMS.v),
      timeScale: clampNumber(rawTimeScale, 0, 4, DEFAULT_PARAMS.timeScale),
    },
    initSource: hasUrlValues ? "from URL" : "defaults",
    sliceOnly: rawView ?? false,
    activeRun: rawRun ?? "A",
    showProbe: rawShowProbe ?? true,
  };
}

const decoded = decodeParamsFromUrl();
const params: Params = decoded.params;

const state = {
  running: false,
  sliceOnly: decoded.sliceOnly,
  showProbe: decoded.showProbe,
  t: 0,
  hintDimmed: false,
  activeRun: decoded.activeRun,
  samples: [] as SamplePoint[],
};

const playPauseBtn = getElement<HTMLButtonElement>("playPauseBtn");
const resetBtn = getElement<HTMLButtonElement>("resetBtn");
const flipBtn = getElement<HTMLButtonElement>("flipBtn");
const runABtn = getElement<HTMLButtonElement>("runABtn");
const runBBtn = getElement<HTMLButtonElement>("runBBtn");
const tryRunABtn = getElement<HTMLButtonElement>("tryRunABtn");
const tryRunBBtn = getElement<HTMLButtonElement>("tryRunBBtn");
const open2dBtn = getElement<HTMLButtonElement>("open2dBtn");
const copyLinkBtn = getElement<HTMLButtonElement>("copyLinkBtn");
const exportJsonBtn = getElement<HTMLButtonElement>("exportJsonBtn");
const dev2dBaseInput = getElement<HTMLInputElement>("dev2dBaseInput");
const speedInput = getElement<HTMLInputElement>("speedInput");
const speedValue = getElement<HTMLOutputElement>("speedValue");
const rInput = getElement<HTMLInputElement>("rInput");
const rValue = getElement<HTMLOutputElement>("rValue");
const z0Input = getElement<HTMLInputElement>("z0Input");
const z0Value = getElement<HTMLOutputElement>("z0Value");
const vInput = getElement<HTMLInputElement>("vInput");
const vValue = getElement<HTMLOutputElement>("vValue");
const sliceOnlyInput = getElement<HTMLInputElement>("sliceOnlyInput");
const showProbeInput = getElement<HTMLInputElement>("showProbeInput");
const sceneRoot = getElement<HTMLDivElement>("sceneRoot");
const readout = getElement<HTMLDivElement>("readout");
const activeRun = getElement<HTMLDivElement>("activeRun");
const initStatus = getElement<HTMLDivElement>("initStatus");
const measurementChannelsValue = getElement<HTMLParagraphElement>("measurementChannelsValue");
const depthStatus = getElement<HTMLDivElement>("depthStatus");
const observerReadout = getElement<HTMLDivElement>("observerReadout");
const orbitHint = getElement<HTMLDivElement>("orbitHint");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf6fbff);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(6, 5, 8);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
sceneRoot.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0, 0);

function setHintDimmed(dimmed: boolean): void {
  state.hintDimmed = dimmed;
  orbitHint.classList.toggle("is-dim", dimmed);
}

function updateHintVisibility(): void {
  orbitHint.classList.toggle("is-hidden", state.sliceOnly);
}

function updateMeasurementChannels(): void {
  const channelText =
    !state.sliceOnly && state.showProbe
      ? "<strong>2 channels</strong> (slice radius + distance probe)"
      : "<strong>1 channel</strong> (slice radius)";
  measurementChannelsValue.innerHTML = channelText;
}

scene.add(new THREE.AmbientLight(0xffffff, 0.7));

const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
keyLight.position.set(4, 6, 5);
scene.add(keyLight);

const grid = new THREE.GridHelper(10, 10, 0x9bb4c7, 0xd8e3ec);
grid.rotation.x = Math.PI / 2;
scene.add(grid);

const plane = new THREE.Mesh(
  new THREE.CircleGeometry(3.5, 64),
  new THREE.MeshStandardMaterial({
    color: 0xe7f1f8,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  }),
);
scene.add(plane);

const sphereMaterial = new THREE.MeshStandardMaterial({
  color: 0x5a97d3,
  transparent: true,
  opacity: 0.26,
  roughness: 0.25,
  metalness: 0.05,
});

let sphere = new THREE.Mesh(new THREE.SphereGeometry(params.R, 48, 48), sphereMaterial);
scene.add(sphere);

const sliceLine = new THREE.LineLoop(
  new THREE.BufferGeometry(),
  new THREE.LineBasicMaterial({ color: 0xc65e3d, linewidth: 2 }),
);
sliceLine.position.z = 0.01;
scene.add(sliceLine);

const sliceFill = new THREE.Mesh(
  new THREE.CircleGeometry(1, 64),
  new THREE.MeshBasicMaterial({
    color: 0xc65e3d,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
  }),
);
sliceFill.position.z = 0.005;
scene.add(sliceFill);

const axes = new THREE.AxesHelper(3.2);
scene.add(axes);

const observerPosition = new THREE.Vector3(4.5, 3.5, 4);
const observerPoint = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 20, 20),
  new THREE.MeshStandardMaterial({ color: 0x1d4f78 }),
);
observerPoint.position.copy(observerPosition);
scene.add(observerPoint);

const observerLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([observerPosition, new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: 0x1d4f78 }),
);
scene.add(observerLine);

let runA: Omit<Params, "timeScale"> = {
  R: decoded.activeRun === "A" ? params.R : params.R,
  z0: decoded.activeRun === "A" ? params.z0 : -params.z0,
  v: decoded.activeRun === "A" ? params.v : -params.v,
};

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing element: ${id}`);
  }

  return element as T;
}

function computeZ(): number {
  return params.z0 + params.v * state.t;
}

function computeRadius(z: number): number {
  return Math.sqrt(Math.max(0, params.R * params.R - z * z));
}

function applyRun(label: RunLabel): void {
  state.activeRun = label;
  params.R = runA.R;
  params.z0 = label === "A" ? runA.z0 : -runA.z0;
  params.v = label === "A" ? runA.v : -runA.v;
  state.t = 0;
  state.samples = [];
  updateSphereGeometry();
  syncInputs();
}

function trimNumber(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function build2dDemoUrl(): string {
  const devBase = window.localStorage.getItem(TWO_D_DEV_BASE_KEY)?.trim() ?? "";
  const url = devBase ? new URL(devBase) : new URL(TWO_D_BASE_PATH, window.location.href);
  url.searchParams.set("R", trimNumber(params.R));
  url.searchParams.set("z0", trimNumber(params.z0));
  url.searchParams.set("v", trimNumber(params.v));
  url.searchParams.set("timeScale", trimNumber(params.timeScale));

  const seed = initialQuery.get("seed");
  if (seed) {
    url.searchParams.set("seed", seed);
  }

  return url.toString();
}

function buildShareUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.set("R", trimNumber(params.R));
  url.searchParams.set("z0", trimNumber(params.z0));
  url.searchParams.set("v", trimNumber(params.v));
  url.searchParams.set("timeScale", trimNumber(params.timeScale));
  url.searchParams.set("view", state.sliceOnly ? "slice" : "truth");
  url.searchParams.set("activeRun", state.activeRun);
  url.searchParams.set("showProbe", state.showProbe ? "1" : "0");

  const seed = initialQuery.get("seed");
  if (seed) {
    url.searchParams.set("seed", seed);
  }

  return url.toString();
}

function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(value);
  }

  const helper = document.createElement("textarea");
  helper.value = value;
  helper.setAttribute("readonly", "true");
  helper.style.position = "absolute";
  helper.style.left = "-9999px";
  document.body.appendChild(helper);
  helper.select();
  document.execCommand("copy");
  document.body.removeChild(helper);
  return Promise.resolve();
}

function buildExportPayload() {
  const view = state.sliceOnly ? "slice" : "truth";
  const seed = initialQuery.get("seed");
  const samples = state.samples.map((sample) => {
    const r = Number(sample.r.toFixed(6));
    const nextSample: ExportSample = {
      t: Number(sample.t.toFixed(6)),
      z: Number(sample.z.toFixed(6)),
      r,
      sliceVisible: r > 0,
    };

    if (typeof sample.probeDistance === "number" && Number.isFinite(sample.probeDistance)) {
      nextSample.probeDistance = Number(sample.probeDistance.toFixed(6));
      nextSample.probeVisible = sample.probeVisible === true;
    }

    return nextSample;
  });
  const activeSamples = samples.filter((sample) => sample.sliceVisible);
  const probeSamples = samples.filter((sample) => typeof sample.probeDistance === "number");
  const firstActive = activeSamples[0];
  const lastActive = activeSamples[activeSamples.length - 1];
  const metrics: Record<string, number | null> = {
    sampleCountAll: samples.length,
    sampleCountActive: activeSamples.length,
    maxR: Number(samples.reduce((maxValue, sample) => Math.max(maxValue, sample.r), 0).toFixed(6)),
    maxRActive:
      activeSamples.length > 0
        ? Number(
            activeSamples.reduce((maxValue, sample) => Math.max(maxValue, sample.r), 0).toFixed(6),
          )
        : null,
    activeDurationSeconds:
      firstActive && lastActive ? Number((lastActive.t - firstActive.t).toFixed(6)) : 0,
  };

  if (probeSamples.length > 0) {
    metrics.minProbeDistance = Number(
      probeSamples
        .reduce((minValue, sample) => Math.min(minValue, sample.probeDistance as number), Infinity)
        .toFixed(6),
    );
    metrics.maxProbeDistance = Number(
      probeSamples
        .reduce((maxValue, sample) => Math.max(maxValue, sample.probeDistance as number), 0)
        .toFixed(6),
    );
    metrics.probeSampleCount = probeSamples.length;
  }

  return {
    schemaVersion: "1.0",
    demoId: "constrained_observation_3d",
    units: {
      t: "seconds",
      r: "world_units",
      z: "world_units",
      distance: "world_units",
    },
    meta: {
      title: "Constrained Observation 3D",
      timestampISO: new Date().toISOString(),
      metrics,
    },
    params: {
      R: params.R,
      z0: params.z0,
      v: params.v,
      timeScale: params.timeScale,
      view,
      activeRun: state.activeRun,
      showProbe: state.showProbe,
      ...(seed ? { seed } : {}),
    },
    samples,
  };
}

function makeExportFilename(date: Date): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");

  return `constrained_observation_3d_${yyyy}${mm}${dd}_${hh}${min}${ss}.json`;
}

function exportJson(): void {
  const now = new Date();
  const blob = new Blob([JSON.stringify(buildExportPayload(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = makeExportFilename(now);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function pushSample(z: number, r: number, probeDistance?: number, probeVisible?: boolean): void {
  const roundedZ = Number(z.toFixed(6));
  const roundedR = Number(r.toFixed(6));
  const nextProbeDistance =
    typeof probeDistance === "number" && Number.isFinite(probeDistance)
      ? Number(probeDistance.toFixed(6))
      : undefined;
  const last = state.samples[state.samples.length - 1];
  if (last && Math.abs(last.t - state.t) < 1e-6) {
    last.z = roundedZ;
    last.r = roundedR;
    last.sliceVisible = roundedR > 0;
    if (nextProbeDistance !== undefined) {
      last.probeDistance = nextProbeDistance;
      last.probeVisible = probeVisible === true;
    } else {
      delete last.probeDistance;
      delete last.probeVisible;
    }
    return;
  }

  const nextSample: SamplePoint = {
    t: Number(state.t.toFixed(6)),
    z: roundedZ,
    r: roundedR,
    sliceVisible: roundedR > 0,
  };

  if (nextProbeDistance !== undefined) {
    nextSample.probeDistance = nextProbeDistance;
    nextSample.probeVisible = probeVisible === true;
  }

  state.samples.push(nextSample);
}

function updateSphereGeometry(): void {
  scene.remove(sphere);
  sphere.geometry.dispose();
  sphere = new THREE.Mesh(new THREE.SphereGeometry(params.R, 48, 48), sphereMaterial);
  scene.add(sphere);
}

function updateSliceGeometry(radius: number): void {
  if (radius <= 0) {
    sliceLine.visible = false;
    sliceFill.visible = false;
    return;
  }

  sliceLine.visible = true;
  sliceFill.visible = true;

  const points: THREE.Vector3[] = [];
  const segments = 80;
  for (let index = 0; index < segments; index += 1) {
    const theta = (index / segments) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.cos(theta) * radius, Math.sin(theta) * radius, 0));
  }

  const nextLineGeometry = new THREE.BufferGeometry().setFromPoints(points);
  sliceLine.geometry.dispose();
  sliceLine.geometry = nextLineGeometry;

  sliceFill.scale.set(radius, radius, 1);
}

function syncInputs(): void {
  playPauseBtn.textContent = state.running ? "Pause" : "Play";
  speedInput.value = String(params.timeScale);
  speedValue.value = `${params.timeScale.toFixed(2)}x`;
  rInput.value = String(params.R);
  rValue.value = params.R.toFixed(2);
  z0Input.value = String(params.z0);
  z0Value.value = params.z0.toFixed(2);
  vInput.value = String(params.v);
  vValue.value = params.v.toFixed(2);
  sliceOnlyInput.checked = state.sliceOnly;
  showProbeInput.checked = state.showProbe;
  activeRun.textContent = state.activeRun === "A" ? "Active run: A" : "Active run: B (mirrored)";
}

function applyViewMode(): void {
  if (state.sliceOnly) {
    sphere.visible = false;
    axes.visible = false;
    grid.visible = false;
    plane.material.color.set(0xe7f1f8);
    plane.material.opacity = 0.35;
    controls.enabled = false;
    camera.position.set(0, 0, 8);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
  } else {
    sphere.visible = true;
    axes.visible = true;
    grid.visible = true;
    plane.material.color.set(0xddebf4);
    plane.material.opacity = 0.72;
    controls.enabled = true;
  }

  const probeVisible = !state.sliceOnly && state.showProbe;
  observerPoint.visible = probeVisible;
  observerLine.visible = probeVisible;
  observerReadout.style.display = probeVisible ? "block" : "none";
  updateHintVisibility();
  updateMeasurementChannels();
}

function resizeRenderer(): void {
  const width = sceneRoot.clientWidth;
  const height = sceneRoot.clientHeight;

  if (renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio()) ||
      renderer.domElement.height !== Math.floor(height * renderer.getPixelRatio())) {
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  }
}

function forceResizeRenderer(): void {
  const width = Math.max(1, sceneRoot.clientWidth);
  const height = Math.max(1, sceneRoot.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

playPauseBtn.addEventListener("click", () => {
  state.running = !state.running;
  syncInputs();
});

resetBtn.addEventListener("click", () => {
  state.running = false;
  state.t = 0;
  syncInputs();
});

flipBtn.addEventListener("click", () => {
  runA = {
    R: params.R,
    z0: -params.z0,
    v: -params.v,
  };
  applyRun(state.activeRun);
});

speedInput.addEventListener("input", () => {
  params.timeScale = Number(speedInput.value);
  syncInputs();
});

rInput.addEventListener("input", () => {
  runA.R = Number(rInput.value);
  applyRun(state.activeRun);
});

z0Input.addEventListener("input", () => {
  const nextZ0 = Number(z0Input.value);
  runA.z0 = state.activeRun === "A" ? nextZ0 : -nextZ0;
  applyRun(state.activeRun);
});

vInput.addEventListener("input", () => {
  const nextV = Number(vInput.value);
  runA.v = state.activeRun === "A" ? nextV : -nextV;
  applyRun(state.activeRun);
});

runABtn.addEventListener("click", () => {
  applyRun("A");
});

runBBtn.addEventListener("click", () => {
  applyRun("B");
});

tryRunABtn.addEventListener("click", () => {
  applyRun("A");
});

tryRunBBtn.addEventListener("click", () => {
  applyRun("B");
});

open2dBtn.addEventListener("click", () => {
  window.open(build2dDemoUrl(), "_blank", "noopener,noreferrer");
});

copyLinkBtn.addEventListener("click", async () => {
  await copyText(buildShareUrl());
});

exportJsonBtn.addEventListener("click", () => {
  exportJson();
});

dev2dBaseInput.addEventListener("input", () => {
  window.localStorage.setItem(TWO_D_DEV_BASE_KEY, dev2dBaseInput.value.trim());
});

sliceOnlyInput.addEventListener("change", () => {
  state.sliceOnly = sliceOnlyInput.checked;
  applyViewMode();
});

showProbeInput.addEventListener("change", () => {
  state.showProbe = showProbeInput.checked;
  applyViewMode();
});

renderer.domElement.addEventListener(
  "pointerdown",
  () => {
    setHintDimmed(true);
  },
  { once: true },
);

window.setTimeout(() => {
  setHintDimmed(true);
}, 5000);

if (!window.localStorage.getItem(TWO_D_DEV_BASE_KEY)) {
  window.localStorage.setItem(TWO_D_DEV_BASE_KEY, DEFAULT_TWO_D_DEV_BASE);
}
dev2dBaseInput.value = window.localStorage.getItem(TWO_D_DEV_BASE_KEY) ?? DEFAULT_TWO_D_DEV_BASE;
initStatus.textContent = `Init: ${decoded.initSource}`;

syncInputs();
applyViewMode();
setHintDimmed(false);

let previousTime = 0;
let firstFrameSized = false;

function frame(now: number): void {
  if (previousTime === 0) {
    previousTime = now;
  }

  if (!firstFrameSized) {
    forceResizeRenderer();
    firstFrameSized = true;
  }

  const dt = Math.min((now - previousTime) / 1000, 0.1);
  previousTime = now;

  if (state.running && params.timeScale > 0) {
    state.t += dt * params.timeScale;
  }

  const z = computeZ();
  const r = computeRadius(z);
  const sphereCenter = new THREE.Vector3(0, 0, z);
  const observerDistance = observerPosition.distanceTo(sphereCenter);
  const probeVisible = !state.sliceOnly && state.showProbe;

  sphere.position.set(0, 0, z);
  (sliceLine.material as THREE.LineBasicMaterial).color.set(0xe1562a);
  updateSliceGeometry(r);
  sliceFill.material.opacity = state.sliceOnly ? 0.14 : 0.2;
  readout.textContent = `z(t)=${z.toFixed(3)}, r(t)=${r.toFixed(3)}`;
  depthStatus.textContent =
    z > 0 ? "Sphere is ABOVE the plane" : z < 0 ? "Sphere is BELOW the plane" : "Sphere is ON the plane";
  observerReadout.textContent = `Observer distance: ${observerDistance.toFixed(3)}`;

  const nextObserverGeometry = new THREE.BufferGeometry().setFromPoints([observerPosition, sphereCenter]);
  observerLine.geometry.dispose();
  observerLine.geometry = nextObserverGeometry;
  pushSample(z, r, probeVisible ? observerDistance : undefined, probeVisible);

  resizeRenderer();
  controls.update();
  renderer.render(scene, camera);
  window.requestAnimationFrame(frame);
}

window.addEventListener("resize", resizeRenderer);
window.requestAnimationFrame(frame);
