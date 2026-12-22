# ADR-0001 — Stack: Three.js (WebGL2) on Vite + TypeScript, React for chrome only

Date: 2026-12-22 · Status: accepted · Owner: Joel (question "ThreeJS or WebGL?"), decided at initialization.

## Context

A 3D, browser-based magnetic field studio: interactive camera, hundreds of field-line vertices, instanced arrows,
drag gizmos, raycasting, sliders and panels, plus a Web Worker solver. It must run on ordinary laptops, ship as a
static site and stay fast while dragging objects.

"Three.js or WebGL?" is not a choice between two libraries: WebGL2 is the browser API; Three.js is the library that
turns it into a scene graph, camera controls, raycasting, materials, instancing and shaders we do not want to write
ourselves. The real options were: raw WebGL2, Three.js (WebGLRenderer), Three.js with WebGPURenderer, and
React Three Fiber on top of either.

## Decision

1. **Three.js `~0.188` with `WebGLRenderer` (WebGL2).** No raw WebGL. No WebGPURenderer for v0.
2. **Vite 8 + TypeScript 7 (strict)** for the app and the dev server; **Vitest 5** for tests.
3. **React 19 for 2D chrome only** (panels, sliders, lists, HUD), with **zustand 5** as the single store. The
   Three.js scene is an imperative `Viewport` class mounted in one effect and wired to the store through
   `src/viewer/bridge.ts`. **No React Three Fiber.**
4. **Hand-written CSS** (one stylesheet, CSS variables). No Tailwind, no component library.
5. **Web Workers** for field-line tracing and the solver, behind a typed request/response protocol.
6. **Pure `src/sim/`** with no Three.js, React, DOM or worker imports — testable in node and reusable in workers.

## Why

- **Raw WebGL** would mean re-implementing cameras, picking, lines with screen-space width, instancing and
  materials before drawing a single field line. Three.js is MIT, mature, and its `addons` (OrbitControls,
  TransformControls, LineSegments2 with fat lines, RoundedBoxGeometry) cover exactly what this app needs.
- **WebGL2 over WebGPU**: WebGL2 is available on every target browser today, Three.js's WebGL path is the
  best-tested, and the scene is tiny by GPU standards. Three's WebGPU renderer would add risk with no visual gain
  here. Rendering is isolated in `src/viewer/`, so revisiting this later is cheap.
- **React for chrome, not for the scene**: the hot paths are imperative and typed-array based — rebuilding line
  geometry from worker buffers, matrix updates for instanced arrows, `TransformControls` drag events, an animated
  render loop. A reconciler in the middle of that buys nothing; React earns its place for the panels, where
  selectors keep re-renders narrow. The scene also stays inspectable and testable without React.
- **zustand** is the smallest store that works from both React and imperative code (`getState()` / `subscribe()`),
  which is exactly the bridge this architecture needs.
- **Plain CSS** keeps the visual system explicit (custom properties for the palette, spacing, panel glass), with
  no extra toolchain. The UI is small enough to own.
- **Vitest** shares the Vite config and runs the pure sim in node in under a second.

## Consequences

- `three` may be imported only from `src/viewer/` and `src/ui/` (architecture test enforces `src/sim/` purity).
- Three.js and React dominate the bundle (~200 KB gzipped together); budget set at 700 KB gzipped in `PLAN.md` §7.
- Three.js release drift is a real risk: pin `~0.188` and smoke-test visuals after any bump. Known API notes from
  this version: `TransformControls` is added to the scene via `getHelper()`; `LineMaterial` needs
  `resolution.set(width, height)` on every resize.
- A future Three.js WebGPU migration only touches `src/viewer/`.
