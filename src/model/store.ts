import { create } from 'zustand';
import { fieldAt } from '../sim/field';
import type { FieldLineSet } from '../sim/fieldlines';
import { effectiveMagnets } from '../sim/inverse';
import type { MagnetSolution, SolveProgress, SolveResult, TargetSample } from '../sim/inverse';
import { randomSeed } from '../sim/rng';
import type { Source } from '../sim/sources';
import type { SliceAxis, SliceResult } from '../sim/slice';
import { clamp, clampVec, dist, normalize } from '../sim/vec';
import type { Vec3 } from '../sim/vec';
import { compute } from '../workers/client';
import { makePattern } from './patterns';
import type { PatternKind, TargetPlane } from './patterns';
import { BUILTIN_PRESETS, loadUserPresets, newPresetId, persistUserPresets, presetToMagnet } from './presets';
import type { UserPreset } from './presets';
import { compileSources, magnetShape, objectBodySize, objectHeight, objectRadius, WORKSPACE_HALF } from './scene';
import type { ObjectPatch, SceneObject } from './scene';

export type Mode = 'sandbox' | 'design';
/** 'draw' = draw target arrows on the plane (Design mode only). */
export type Tool = 'select' | 'draw';
export type GizmoMode = 'translate' | 'rotate';

export interface ViewSettings {
  fieldLines: boolean;
  density: number;
  probe: boolean;
  forces: boolean;
}

export interface SolverUiState {
  status: 'idle' | 'running' | 'done' | 'error';
  budget: number;
  seed: number | null;
  /** Best-so-far while a run is in progress (and the last snapshot if it was cancelled). */
  progressed: SolveProgress | null;
  result: SolveResult | null;
  /** `targetsRevision` when the displayed result was produced. */
  resultRevision: number;
  /** Best fit % over the current/last run (bounded sparkline data). */
  history: number[];
  message: string | null;
  error: string | null;
}

export interface ProbeState {
  point: Vec3;
  field: Vec3;
}

/** Slice view: a plane cutting the workspace, sampled in the compute worker and painted in a 2D window + in 3D. */
export interface SliceUiState {
  open: boolean;
  axis: SliceAxis;
  /** Plane position along its normal (m). */
  offset: number;
  streamlines: boolean;
  /** Show the painted plane in the 3D scene as well. */
  show3d: boolean;
  result: SliceResult | null;
  /** RGBA pixels for `result` (built in the worker with the shared colour map). */
  rgba: Uint8ClampedArray | null;
  pending: boolean;
}

export type SlicePatch = Partial<Pick<SliceUiState, 'open' | 'axis' | 'offset' | 'streamlines' | 'show3d'>>;

/** Samples per side of the slice heat map. */
export const SLICE_RESOLUTION = 144;
const SLICE_DEBOUNCE_MS = 120;

export const MAX_BUDGET = 12;
export const HISTORY_CAP = 240;
const FIELD_LINE_DEBOUNCE_MS = 140;

export interface AppState {
  mode: Mode;
  tool: Tool;
  gizmoMode: GizmoMode;
  objects: SceneObject[];
  selectedId: string | null;
  view: ViewSettings;
  fieldLines: FieldLineSet | null;
  fieldLinesPending: boolean;
  probe: ProbeState | null;
  targets: TargetSample[];
  targetsRevision: number;
  targetPlane: TargetPlane;
  solver: SolverUiState;
  slice: SliceUiState;
  /** User-defined magnet presets (persisted in localStorage). */
  userPresets: UserPreset[];

  setMode: (mode: Mode) => void;
  setTool: (tool: Tool) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  select: (id: string | null) => void;
  addMagnet: (position?: Vec3) => void;
  addCoil: (position?: Vec3) => void;
  addPreset: (presetId: string) => void;
  saveSelectedAsPreset: (name: string) => string | null;
  deleteUserPreset: (id: string) => void;
  importUserPresets: (presets: UserPreset[]) => number;
  duplicateObject: (id: string) => void;
  removeObject: (id: string) => void;
  patchObject: (id: string, patch: ObjectPatch) => void;
  transformObject: (id: string, position: Vec3, direction: Vec3) => void;
  setView: (patch: Partial<ViewSettings>) => void;
  setProbe: (point: Vec3 | null) => void;
  setSlice: (patch: SlicePatch) => void;
  setTargetPlane: (plane: TargetPlane) => void;
  addTarget: (position: Vec3, vector: Vec3) => void;
  removeLastTarget: () => void;
  clearTargets: () => void;
  applyPattern: (kind: PatternKind) => void;
  setBudget: (budget: number) => void;
  runFit: () => Promise<void>;
  cancelFit: () => void;
  applySolution: () => void;
}

// ------------------------------------------------------------------------------------------------------------
// module-level plumbing (ids, caches, worker run handles)
// ------------------------------------------------------------------------------------------------------------

const counters = new Map<string, number>();
function nextId(prefix: string): string {
  const n = (counters.get(prefix) ?? 0) + 1;
  counters.set(prefix, n);
  return `${prefix}${n}`;
}
function seedCounters(magnets: number, coils: number): void {
  counters.set('m', magnets);
  counters.set('c', coils);
}

let sourceCache: { objects: readonly SceneObject[]; sources: Source[] } | null = null;
function getSources(objects: readonly SceneObject[]): Source[] {
  if (sourceCache && sourceCache.objects === objects) return sourceCache.sources;
  const sources = compileSources(objects);
  sourceCache = { objects, sources };
  return sources;
}

let activeSolveId: number | null = null;
let fitSeq = 0;

let linesSeq = 0;
let linesTimer: ReturnType<typeof setTimeout> | null = null;

let sliceSeq = 0;
let sliceTimer: ReturnType<typeof setTimeout> | null = null;

function freeSpot(objects: readonly SceneObject[]): Vec3 {
  if (objects.length === 0) return [0, 0, 0];
  const candidates: Vec3[] = [[0, 0.04, 0], [0, 0.1, 0]];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    candidates.push([Math.cos(a) * 0.075, 0.04, Math.sin(a) * 0.075]);
  }
  let best: Vec3 = candidates[0];
  let bestD = -1;
  for (const c of candidates) {
    let dmin = Infinity;
    for (const o of objects) dmin = Math.min(dmin, dist(c, o.position));
    if (dmin > bestD) {
      bestD = dmin;
      best = c;
    }
  }
  return best;
}

function clampToWorkspace(p: Vec3, margin = 0.98): Vec3 {
  const lim = WORKSPACE_HALF * margin;
  return clampVec(p, -lim, lim);
}

function defaultObjects(): SceneObject[] {
  seedCounters(2, 0);
  return [
    { id: 'm1', kind: 'magnet', name: 'M1', position: [-0.06, 0, 0], moment: [0.8, 0, 0] },
    { id: 'm2', kind: 'magnet', name: 'M2', position: [0.06, 0, 0], moment: [0.8, 0, 0] },
  ];
}

// ------------------------------------------------------------------------------------------------------------
// field lines & probe helpers
// ------------------------------------------------------------------------------------------------------------

async function runFieldLinesNow(): Promise<void> {
  const s = useStore.getState();
  const seq = ++linesSeq;
  const sources = getSources(s.objects);
  const density = s.view.density;
  useStore.setState({ fieldLinesPending: true });
  try {
    const set = await compute.fieldLines(sources, { halfExtent: WORKSPACE_HALF, seedsPerSource: density });
    if (seq !== linesSeq) return; // superseded by a newer request
    useStore.setState({ fieldLines: set, fieldLinesPending: false });
  } catch (err) {
    if (seq === linesSeq) useStore.setState({ fieldLinesPending: false });
    console.warn('[fieldlines]', err);
  }
}

function scheduleFieldLines(): void {
  if (linesTimer !== null) clearTimeout(linesTimer);
  linesTimer = setTimeout(() => {
    linesTimer = null;
    void runFieldLinesNow();
  }, FIELD_LINE_DEBOUNCE_MS);
}

async function runSliceNow(): Promise<void> {
  const s = useStore.getState();
  if (!s.slice.open) {
    if (s.slice.pending) useStore.setState({ slice: { ...s.slice, pending: false } });
    return;
  }
  const seq = ++sliceSeq;
  const sources = getSources(s.objects);
  const { axis, offset, streamlines } = s.slice;
  try {
    const out = await compute.slice(sources, {
      halfExtent: WORKSPACE_HALF,
      plane: { axis, offset },
      resolution: SLICE_RESOLUTION,
      streamlines,
    });
    if (seq !== sliceSeq) return;
    const cur = useStore.getState().slice;
    if (!cur.open) return;
    useStore.setState({ slice: { ...cur, result: out.result, rgba: out.rgba, pending: false } });
  } catch (err) {
    if (seq === sliceSeq) useStore.setState({ slice: { ...useStore.getState().slice, pending: false } });
    console.warn('[slice]', err);
  }
}

function scheduleSlice(immediate = false): void {
  const s = useStore.getState();
  if (!s.slice.open) return;
  if (sliceTimer !== null) clearTimeout(sliceTimer);
  if (!s.slice.pending) useStore.setState({ slice: { ...s.slice, pending: true } });
  sliceTimer = setTimeout(
    () => {
      sliceTimer = null;
      void runSliceNow();
    },
    immediate ? 0 : SLICE_DEBOUNCE_MS,
  );
}

function cancelSliceTick(): void {
  if (sliceTimer !== null) {
    clearTimeout(sliceTimer);
    sliceTimer = null;
  }
  sliceSeq++;
}

function probeUpdate(state: { probe: ProbeState | null; objects: SceneObject[] }, point: Vec3 | null): ProbeState | null {
  if (point === null) return null;
  return { point, field: fieldAt(getSources(state.objects), point) };
}

function cancelRunningFit(): void {
  if (activeSolveId !== null) {
    compute.cancelSolve(activeSolveId);
  }
}

// ------------------------------------------------------------------------------------------------------------
// store
// ------------------------------------------------------------------------------------------------------------

export const useStore = create<AppState>()((set, get) => {
  const afterObjectsChanged = (objects: SceneObject[], extra: Partial<AppState> = {}): void => {
    const s = get();
    set({ objects, probe: probeUpdate({ probe: s.probe, objects }, s.probe?.point ?? null), ...extra });
    scheduleFieldLines();
    scheduleSlice();
  };

  return {
    mode: 'sandbox',
    tool: 'select',
    gizmoMode: 'translate',
    objects: defaultObjects(),
    selectedId: null,
    view: { fieldLines: true, density: 16, probe: false, forces: true },
    fieldLines: null,
    fieldLinesPending: false,
    probe: null,
    targets: [],
    targetsRevision: 0,
    targetPlane: 'xz',
    solver: {
      status: 'idle',
      budget: 6,
      seed: null,
      progressed: null,
      result: null,
      resultRevision: -1,
      history: [],
      message: null,
      error: null,
    },
    slice: {
      open: false,
      axis: 'y',
      offset: 0,
      streamlines: true,
      show3d: true,
      result: null,
      rgba: null,
      pending: false,
    },
    userPresets: loadUserPresets(),

    setMode: (mode) => {
      const s = get();
      set({ mode, tool: 'select', selectedId: null });
      if (mode === 'sandbox' && s.tool !== 'select') set({ tool: 'select' });
    },

    setTool: (tool) => set({ tool }),
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    select: (selectedId) => set({ selectedId }),

    addMagnet: (position) => {
      const s = get();
      const id = nextId('m');
      const obj: SceneObject = {
        id,
        kind: 'magnet',
        name: id.toUpperCase(),
        position: clampToWorkspace(position ?? freeSpot(s.objects)),
        moment: [0.8, 0, 0],
      };
      afterObjectsChanged([...s.objects, obj], { selectedId: id });
    },

    addCoil: (position) => {
      const s = get();
      const id = nextId('c');
      const obj: SceneObject = {
        id,
        kind: 'coil',
        name: `C${id.slice(1)}`,
        position: clampToWorkspace(position ?? freeSpot(s.objects)),
        axis: [0, 1, 0],
        radius: 0.03,
        turns: 10,
        current: 5,
      };
      afterObjectsChanged([...s.objects, obj], { selectedId: id });
    },

    addPreset: (presetId) => {
      const s = get();
      const preset = BUILTIN_PRESETS.find((p) => p.id === presetId) ?? s.userPresets.find((p) => p.id === presetId);
      if (!preset) return;
      const id = nextId('m');
      const obj = presetToMagnet(preset, id, id.toUpperCase(), clampToWorkspace(freeSpot(s.objects)));
      afterObjectsChanged([...s.objects, obj], { selectedId: id });
    },

    saveSelectedAsPreset: (name) => {
      const s = get();
      const o = s.objects.find((x) => x.id === s.selectedId);
      const clean = name.trim().slice(0, 48);
      if (!o || o.kind !== 'magnet' || !clean) return null;
      const shape = magnetShape(o);
      const preset: UserPreset = {
        id: newPresetId(),
        name: clean,
        savedAt: new Date().toISOString(),
        shape,
        moment: Math.hypot(o.moment[0], o.moment[1], o.moment[2]),
      };
      if (shape === 'cuboid') preset.size = objectBodySize(o);
      if (shape === 'cylinder' || shape === 'sphere') preset.radius = objectRadius(o);
      if (shape === 'cylinder') preset.height = objectHeight(o);
      const userPresets = [...s.userPresets, preset];
      set({ userPresets });
      persistUserPresets(userPresets);
      return preset.id;
    },

    deleteUserPreset: (id) => {
      const s = get();
      const userPresets = s.userPresets.filter((p) => p.id !== id);
      if (userPresets.length === s.userPresets.length) return;
      set({ userPresets });
      persistUserPresets(userPresets);
    },

    importUserPresets: (presets) => {
      const s = get();
      const byId = new Map(s.userPresets.map((p) => [p.id, p]));
      const before = byId.size;
      for (const p of presets) byId.set(p.id, p);
      const userPresets = [...byId.values()];
      set({ userPresets });
      persistUserPresets(userPresets);
      return userPresets.length - before;
    },

    duplicateObject: (id) => {
      const s = get();
      const src = s.objects.find((o) => o.id === id);
      if (!src) return;
      const newId = nextId(src.kind === 'magnet' ? 'm' : 'c');
      const copy: SceneObject =
        src.kind === 'magnet'
          ? {
              ...src,
              id: newId,
              name: newId.toUpperCase(),
              position: clampToWorkspace([src.position[0], src.position[1] + 0.04, src.position[2] + 0.04]),
              moment: [...src.moment] as Vec3,
              size: src.size ? ([...src.size] as Vec3) : undefined,
            }
          : { ...src, id: newId, name: `C${newId.slice(1)}`, position: clampToWorkspace([src.position[0], src.position[1] + 0.04, src.position[2] + 0.04]), axis: [...src.axis] as Vec3 };
      afterObjectsChanged([...s.objects, copy], { selectedId: newId });
    },

    removeObject: (id) => {
      const s = get();
      afterObjectsChanged(
        s.objects.filter((o) => o.id !== id),
        { selectedId: s.selectedId === id ? null : s.selectedId },
      );
    },

    patchObject: (id, patch) => {
      const s = get();
      let changed = false;
      const objects = s.objects.map((o) => {
        if (o.id !== id) return o;
        changed = true;
        return { ...o, ...patch } as SceneObject;
      });
      if (!changed) return;
      afterObjectsChanged(objects);
    },

    transformObject: (id, position, direction) => {
      const s = get();
      const dir = normalize(direction);
      let changed = false;
      const objects = s.objects.map((o) => {
        if (o.id !== id) return o;
        changed = true;
        const pos = clampToWorkspace(position);
        if (o.kind === 'magnet') {
          const mag = Math.hypot(o.moment[0], o.moment[1], o.moment[2]) || 0.8;
          return { ...o, position: pos, moment: [dir[0] * mag, dir[1] * mag, dir[2] * mag] as Vec3 };
        }
        return { ...o, position: pos, axis: dir };
      });
      if (!changed) return;
      // Called every pointer move while dragging: update state + probe now, field lines debounced.
      const probe = probeUpdate({ probe: s.probe, objects }, s.probe?.point ?? null);
      set({ objects, probe });
      scheduleFieldLines();
      scheduleSlice();
    },

    setView: (patch) => {
      const s = get();
      const view = { ...s.view, ...patch };
      set({ view });
      if (patch.fieldLines !== undefined || patch.density !== undefined) scheduleFieldLines();
    },

    setProbe: (point) => {
      const s = get();
      if (point === null) {
        if (s.probe !== null) set({ probe: null });
        return;
      }
      set({ probe: probeUpdate({ probe: s.probe, objects: s.objects }, clampVec(point, -1.3 * WORKSPACE_HALF, 1.3 * WORKSPACE_HALF)) });
    },

    setSlice: (patch) => {
      const s = get();
      const next: SliceUiState = { ...s.slice, ...patch };
      next.offset = clamp(next.offset, -WORKSPACE_HALF, WORKSPACE_HALF);
      set({ slice: next });
      if (next.open) {
        const needsCompute =
          patch.open === true || patch.axis !== undefined || patch.offset !== undefined || patch.streamlines !== undefined;
        if (needsCompute) scheduleSlice(patch.open === true);
      } else if (patch.open === false) {
        cancelSliceTick();
        if (s.slice.pending) useStore.setState({ slice: { ...useStore.getState().slice, pending: false } });
      }
    },

    setTargetPlane: (targetPlane) => {
      const s = get();
      if (s.targetPlane === targetPlane) return;
      cancelRunningFit();
      set({ targetPlane, targets: [], targetsRevision: s.targetsRevision + 1 });
    },

    addTarget: (position, vector) => {
      const s = get();
      const mag = Math.hypot(vector[0], vector[1], vector[2]);
      if (!(mag > 0)) return;
      cancelRunningFit();
      const target: TargetSample = { id: nextId('t'), position, vector, weight: 1 };
      set({ targets: [...s.targets, target], targetsRevision: s.targetsRevision + 1 });
    },

    removeLastTarget: () => {
      const s = get();
      if (s.targets.length === 0) return;
      cancelRunningFit();
      set({ targets: s.targets.slice(0, -1), targetsRevision: s.targetsRevision + 1 });
    },

    clearTargets: () => {
      const s = get();
      if (s.targets.length === 0) return;
      cancelRunningFit();
      set({ targets: [], targetsRevision: s.targetsRevision + 1 });
    },

    applyPattern: (kind) => {
      const s = get();
      cancelRunningFit();
      const samples = makePattern(kind, s.targetPlane, WORKSPACE_HALF);
      const targets: TargetSample[] = samples.map((t) => ({ ...t, id: nextId('t') }));
      set({ targets, targetsRevision: s.targetsRevision + 1 });
    },

    setBudget: (budget) => {
      const s = get();
      const b = Math.max(1, Math.min(MAX_BUDGET, Math.round(budget)));
      set({ solver: { ...s.solver, budget: b } });
    },

    runFit: async () => {
      const s = get();
      if (s.solver.status === 'running') return;
      if (s.targets.length === 0) {
        set({ solver: { ...s.solver, status: 'error', error: 'Add target vectors first — draw on the plane or pick a pattern.' } });
        return;
      }
      const seed = randomSeed();
      const rev = s.targetsRevision;
      const budget = s.solver.budget;
      const runId = ++fitSeq;
      set({
        solver: { ...s.solver, status: 'running', seed, progressed: null, history: [], message: null, error: null },
      });
      const handle = compute.solve(
        s.targets,
        { halfExtent: WORKSPACE_HALF, budget, iterations: 500, restarts: 2, seed },
        (p) => {
          if (runId !== fitSeq) return;
          const cur = useStore.getState().solver;
          if (cur.status !== 'running') return;
          let history = [...cur.history, p.fit];
          if (history.length > HISTORY_CAP) history = history.filter((_, i) => i % 2 === 0);
          useStore.setState({ solver: { ...cur, progressed: p, history } });
        },
      );
      activeSolveId = handle.id;
      try {
        const outcome = await handle.promise;
        if (activeSolveId === handle.id) activeSolveId = null;
        if (runId !== fitSeq) return;
        const cur = useStore.getState().solver;
        if (outcome.status === 'done') {
          set({
            solver: { ...cur, status: 'done', result: outcome.result, resultRevision: rev, progressed: null, message: null },
          });
        } else {
          const p = outcome.progress;
          const partial: SolveResult = {
            magnets: p.magnets,
            dataLoss: p.dataLoss,
            fit: p.fit,
            rmsErrorT: p.rmsErrorT,
            rmsTargetT: p.rmsTargetT,
            loss: p.loss,
            iterations: p.iterations,
            restarts: p.restarts,
            seed,
            ms: 0,
            cancelled: true,
          };
          set({
            solver: {
              ...cur,
              status: 'done',
              result: partial,
              resultRevision: rev,
              progressed: null,
              message: 'Stopped early — showing the best fit found so far.',
            },
          });
        }
      } catch (err) {
        if (activeSolveId === handle.id) activeSolveId = null;
        if (runId !== fitSeq) return;
        const cur = useStore.getState().solver;
        set({
          solver: { ...cur, status: 'error', error: err instanceof Error ? err.message : String(err), progressed: null },
        });
      }
    },

    cancelFit: () => {
      const s = get();
      if (s.solver.status !== 'running') return;
      cancelRunningFit();
    },

    applySolution: () => {
      const s = get();
      const res = s.solver.result;
      if (!res) return;
      const eff = effectiveMagnets(res.magnets);
      const objects: SceneObject[] = eff.map((m: MagnetSolution, i: number) => {
        const id = nextId('m');
        return {
          id,
          kind: 'magnet',
          name: `S${i + 1}`,
          position: clampToWorkspace(m.position, 0.96),
          moment: [m.moment[0], m.moment[1], m.moment[2]] as Vec3,
        };
      });
      cancelRunningFit();
      sourceCache = null;
      afterObjectsChanged(objects, { mode: 'sandbox', tool: 'select', selectedId: null });
    },
  };
});

// ------------------------------------------------------------------------------------------------------------
// selectors / derived helpers
// ------------------------------------------------------------------------------------------------------------

/** True when the displayed fit was produced for an older target set than the current one. */
export function isResultStale(s: Pick<AppState, 'solver' | 'targetsRevision'>): boolean {
  return s.solver.result !== null && s.solver.resultRevision !== s.targetsRevision;
}

/** Magnets the Design overlay should show: live best-so-far while running, the final result otherwise. */
export function achievedMagnets(s: Pick<AppState, 'solver'>): MagnetSolution[] | null {
  if (s.solver.status === 'running') return s.solver.progressed?.magnets ?? null;
  return s.solver.result?.magnets ?? null;
}

/** Compiled sources for the current scene (cached by `objects` reference). */
export function sourcesFor(objects: readonly SceneObject[]): Source[] {
  return getSources(objects);
}

// Kick off the first field-line trace as soon as the app module loads in the browser.
if (typeof window !== 'undefined') scheduleFieldLines();
