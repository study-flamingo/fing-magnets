# ADR-0005 — Slice view: a cut plane sampled in the worker, painted in a 2D window and optionally in 3D

Date: 2026-12-22 · Status: accepted · Owner: Joel ("slice view: create a plane, and in a special window you can see
force lines and all that neat stuff").

## Context

Field lines in 3D give shape but not magnitude. Users of FEMM-style tools expect a cut plane: a heat map of `|B|`
with field lines drawn inside the plane and a way to read values. The app already has a worker, a shared colour
ramp and a floating-HUD visual language to reuse.

"Force lines" is read as **field streamlines on the cut** (lines tangent to the in-plane field). No separate force
field is computed — the magnetic force on a test dipole is `∇(m·B)`, not a field line of `B`.

## Decision

**Plane.** One axis-aligned slice plane: normal along X, Y or Z (`y` default — a horizontal cut) at an `offset`
slider within `±h` (the workspace half-extent). In-plane basis `(e1, e2)` with `e1 × e2 = normal`; in the 2D
window `e1` points right and `e2` points up; `(u, v) ∈ [−h, h]²`. Arbitrary orientations are deferred.

**Computation** (`src/sim/slice.ts`, pure; runs in the compute worker as a `slice` request):

1. **Heat map:** `|B|` on a 144 × 144 grid (default) covering the plane; row 0 = top (`v = +h`). Values are
   guarded to be finite. Colour range = 3rd–99.5th percentile of `log10|B|` (`logPercentileRange`), so a plane
   through a pole does not wash out the far field.
2. **Streamlines** (toggle, default on): the in-plane component `f(u, v) = (B·e1, B·e2)`; RK4 along `f/|f|`
   (step `0.55 × cell`, at most `2.4 h` long) both ways from a 5 × 5 grid of deterministically jittered seeds;
   stopped at the window edge, where `|f|` vanishes, and at a capture radius `0.04 h` around **point-dipole**
   centres (the direction flips across the singularity; without this, segments through the centre zigzag —
   measured tangent agreement went from 73 % to 100 % of segments after adding it). Aspect ratio 1, so the
   in-plane direction is the true direction.
3. **Pixels:** the worker builds RGBA with the shared colour ramp (`src/model/colormap.ts`, moved there from
   `viewer/palette.ts` so the worker and the 3D layer use one definition): `RGB = ramp(t)`,
   `alpha = 0.30 + 0.70 t`. Buffers (`magnitudes`, `streamlines`, `rgba`) are transferred, not copied.

**Presentation.**

- **Slice window** (`src/ui/SlicePanel.tsx`), opened from the **Slice** chip in the top bar (both modes):
  square canvas (the worker RGBA via `ImageData`, then streamlines stroked on top), DOM markers for objects
  projected onto the plane (bright when the plane intersects the object, dim otherwise), crosshair + hover
  readout (`|B|`, vector, normal component, point), legend (ramp + range in tesla), normal selector (X/Y/Z),
  offset slider, Streamlines and In 3D toggles. While open, the hint bar hides and the probe HUD keeps its place.
- **3D overlay** (toggle "In 3D", default on): the same RGBA as a `DataTexture` on a `PlaneGeometry(2h, 2h)` at
  the plane position with a border loop; streamlines as thin additive `LineSegments` lifted `0.9 mm` along the
  normal. Worker rows are top-down, UV rows are bottom-up → the viewport flips rows once when building the
  texture. Render order: plane 1, border 1.2, streamlines 1.4, field lines 2, cones 3.
- **Store:** `slice { open, axis, offset, streamlines, show3d, result, rgba, pending }`. Any change of plane or
  sources re-schedules a worker request (120 ms debounce, 140 ms for field lines); stale responses are dropped by
  request id; the bridge pushes the overlay into the viewport when `slice` changes.

## Alternatives considered

- **3D-textured plane only** — no room for a legend, hover readout or a steady square view; hard to read numbers.
  Rejected: the 2D window is the primary surface, 3D is a bonus.
- **Sampling on the main thread** — breaks rule 4 (heavy compute in workers); 20 k field evaluations with a coil
  would jank a drag. Rejected.
- **Streamlines that follow the full 3D field from in-plane seeds** — only stay in the plane on symmetry planes;
  misleading otherwise. Rejected in favour of the projected in-plane field.
- **LIC / line-integral-convolution texture** — pretty, but opaque and expensive; direction is less explicit.
- **Arbitrary plane orientation** — more UI and basis bookkeeping; axis-aligned cuts cover the common views.
  Deferred.

## Consequences

- One more worker message kind (`slice`), one more sim module (`slice.ts`), one more overlay group in the
  viewport; field-line and solver paths unchanged.
- Cost: 105 ms in node for 144² + streamlines with 2 dipoles + a 48-segment coil + a cuboid (perf guard ≤ 900 ms);
  browser wall includes worker round-trip. Debounced, so dragging a slider coalesces.
- Streamlines show the in-plane projection only; the out-of-plane component appears in the hover readout
  (`B_normal`), not in the picture.
- 2D-only colouring: the slice is not written into any probe HUD; hover readout is local to the window.
