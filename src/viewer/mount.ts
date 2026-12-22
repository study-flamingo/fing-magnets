import { drawnVector } from '../model/patterns';
import { useStore } from '../model/store';
import { Viewport } from './Viewport';
import { attachBridge } from './bridge';

let activeViewport: Viewport | null = null;

/** The mounted viewport (null before mount). Used by chrome buttons such as "Reset view". */
export function getViewport(): Viewport | null {
  return activeViewport;
}

/** Creates the Three.js viewport in `container` and wires it to the store (callbacks + bridge). */
export function mountViewport(container: HTMLElement): { viewport: Viewport; dispose: () => void } {
  const viewport = new Viewport(container, {
    onTransform: (id, position, direction) => useStore.getState().transformObject(id, position, direction),
    onSelect: (id) => useStore.getState().select(id),
    onProbe: (point) => useStore.getState().setProbe(point),
    onDrawTarget: (start, end) => {
      const s = useStore.getState();
      if (s.mode !== 'design') return;
      s.addTarget(start, drawnVector(start, end, s.targetPlane));
    },
    onGizmoKey: (mode) => useStore.getState().setGizmoMode(mode),
    onEscape: () => {
      const s = useStore.getState();
      if (s.tool === 'draw') s.setTool('select');
      else s.select(null);
    },
  });
  const detach = attachBridge(viewport, useStore);
  activeViewport = viewport;
  if (import.meta.env.DEV) {
    // Debug handle for the dev console (stripped from production builds).
    (window as unknown as { __viewport?: Viewport }).__viewport = viewport;
  }
  return {
    viewport,
    dispose: () => {
      if (activeViewport === viewport) activeViewport = null;
      detach();
      viewport.dispose();
    },
  };
}
