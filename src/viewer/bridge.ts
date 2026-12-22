import type { AppState, useStore } from '../model/store';
import { achievedMagnets, sourcesFor } from '../model/store';
import { interactions } from '../sim/forces';
import type { Vec3 } from '../sim/vec';
import type { SceneObject } from '../model/scene';
import type { ForceArrow, Viewport } from './Viewport';

type Store = typeof useStore;

function forceArrowsFor(objects: readonly SceneObject[]): ForceArrow[] {
  const sources = sourcesFor(objects);
  const list = interactions(sources);
  return sources.map((s, i) => ({
    origin: [s.position[0], s.position[1], s.position[2]] as Vec3,
    vector: list[i].force,
  }));
}

/**
 * Pushes store snapshots into the imperative Viewport by reference-diffing consecutive states. The first call
 * performs a full sync, so callers never need to prime the viewport. Returns an unsubscribe function.
 */
export function attachBridge(viewport: Viewport, store: Store): () => void {
  let prev: AppState | null = null;

  const applySlice = (s: AppState): void => {
    const sl = s.slice;
    if (sl.open && sl.result && sl.rgba) {
      viewport.setSliceOverlay({ result: sl.result, rgba: sl.rgba, show3d: sl.show3d, streamlines: sl.streamlines });
    } else {
      viewport.setSliceOverlay(null);
    }
  };

  const apply = (s: AppState): void => {
    if (prev === null) {
      // Full initial sync.
      viewport.syncObjects(s.objects, s.selectedId, s.gizmoMode);
      viewport.setFieldLines(s.view.fieldLines ? s.fieldLines : null);
      viewport.setMode(s.mode);
      viewport.setPlane(s.mode === 'design' ? s.targetPlane : null);
      viewport.setTargets(s.mode === 'design' ? s.targets : [], s.mode === 'design' ? achievedMagnets(s) : null);
      viewport.setTool(s.mode === 'design' ? s.tool : 'select');
      viewport.setProbeVisible(s.view.probe);
      viewport.setProbe(s.probe);
      viewport.setForces(s.view.forces && s.mode === 'sandbox' ? forceArrowsFor(s.objects) : null);
      applySlice(s);
      prev = s;
      return;
    }

    const p = prev;
    if (s.objects !== p.objects || s.selectedId !== p.selectedId || s.gizmoMode !== p.gizmoMode) {
      viewport.syncObjects(s.objects, s.selectedId, s.gizmoMode);
    }
    if (s.fieldLines !== p.fieldLines || s.view.fieldLines !== p.view.fieldLines) {
      viewport.setFieldLines(s.view.fieldLines ? s.fieldLines : null);
    }
    if (s.mode !== p.mode) viewport.setMode(s.mode);
    if (s.mode !== p.mode || s.targetPlane !== p.targetPlane) {
      viewport.setPlane(s.mode === 'design' ? s.targetPlane : null);
    }
    const achieved = s.mode === 'design' ? achievedMagnets(s) : null;
    const prevAchieved = p.mode === 'design' ? achievedMagnets(p) : null;
    if (
      s.mode !== p.mode ||
      s.targets !== p.targets ||
      s.targetPlane !== p.targetPlane ||
      achieved !== prevAchieved
    ) {
      viewport.setTargets(s.mode === 'design' ? s.targets : [], achieved);
    }
    viewport.setTool(s.mode === 'design' ? s.tool : 'select');
    if (s.view.probe !== p.view.probe) viewport.setProbeVisible(s.view.probe);
    if (s.probe !== p.probe) viewport.setProbe(s.probe);
    if (s.view.forces !== p.view.forces || s.objects !== p.objects || s.mode !== p.mode) {
      viewport.setForces(s.view.forces && s.mode === 'sandbox' ? forceArrowsFor(s.objects) : null);
    }
    if (s.slice !== p.slice) applySlice(s);
    prev = s;
  };

  apply(store.getState());
  return store.subscribe((s) => {
    if (s !== prev) apply(s);
  });
}
