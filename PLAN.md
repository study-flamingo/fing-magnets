# PLAN.md — F-ing Magnets! (How Do They Work?)

Official name since 2026-12-22 (Joel): **F-ing Magnets! (How Do They Work?)**; repo / package id `fing-magnets`.
Status: **initialized 2026-12-22** — conventions, plan, scaffold, simulation core, a working v0 of both modes, then
iteration 1 the same day: realistic magnet bodies (sphere / cuboid / cylinder, closed forms), 9 built-in presets +
user presets (save / load / export / import), and a slice view (heat map + in-plane streamlines in a 2D window and
painted on the plane in 3D). Container image 2026-12-23: two-stage `Dockerfile` (node:24-alpine build →
nginx-unprivileged :8080) + `docker-compose.yml`, healthy on <http://localhost:5180> (ADR-0006). Details in §6.

## 1. What we are building

A browser-based 3D magnetic field studio. Two modes, one scene:

- **Sandbox (forward).** Add magnets and current loops — ideal dipoles, realistic bodies (bar, cube, disc, rod,
  sphere) from a preset library or built by hand, or your own saved presets — set their properties, move and rotate
  them, and watch the combined field: field lines with direction arrows and strength colouring, a point probe with
  a live B readout, the force and torque each object feels from the others, and a **slice window** (heat map of
  |B| + streamlines on a cut plane, also painted on the plane in 3D). The point is intuition: change something,
  see the field answer immediately.
- **Design (inverse).** Define the field you want — drag field vectors on a plane or generate a pattern — pick a
  magnet budget, and let the solver place magnets to produce it. The solver shows its work (loss curve, live
  configuration), reports how close it got (fit %, RMS error in mT), can be re-rolled, and its result can be
  applied to the Sandbox to be explored in full.

**What "tries its best" means, precisely.** Design mode is a non-convex, ill-posed inverse problem: a magnet
budget is fixed, the solver returns the best local optimum it found among its starting points, reports the residual
and never claims the target is unreachable. §4 has the math.

**Non-goals (for now).** No full-wave EM, no FEM mesh solver, no thermal/mechanical coupling, no CAD import, no
accounts or cloud storage, no runtime AI calls, no external network requests at all. Export/import is local
(JSON / URL hash) when it lands. **Deployment is local** (Joel, 2026-12-22): no hosting or CI pipeline — the
deliverable is `npm run build` + `npm run preview` (or the dev server), plus a container image
(`docker compose up -d --build`, http://localhost:5180 — ADR-0006) on this machine. **Static analysis only
for now**; dynamics is a later stage (Joel, 2026-12-22). **Soft ferromagnets are saved for the next stage** (Joel,
2026-12-22).

## 2. Prior art and the gap

Quick survey: [docs/research/precedents.md](docs/research/precedents.md). Summary:

- **Forward-mode simulators are everywhere**: PhET and Falstad (2D teaching), FEMM (free 2D FEM), several browser
  3D toys (field lines, iron filings, compasses, probes), Magpylib (Python library, no GUI), COMSOL / Maxwell
  (desktop pro tools). Sandbox mode is table stakes; we build it to be clean, fast and pleasant, not to invent it.
- **Inverse design lives in research and pro tools**: target-field formulations, topology optimization,
  deep-learning inverse design, FEM optimization modules. We found no interactive browser tool where you *draw
  the field you want* and magnets are placed for you in 3D. That is the gap this project aims at.

## 3. Physics scope

Magnetostatics only (no time-varying fields, no radiation). Superposition of analytic sources — no meshing.
Every source states which model produced its field.

| Source | Model | Validity | Status |
| --- | --- | --- | --- |
| Magnet, ideal dipole (`dipole`) | Point dipole `m` (A·m²), exact dipole field | Exact for a point dipole at all `r`; for a real magnet accurate only for `r ≳ 3×` its size. Singular near centre (capture radius used) | **v0** |
| Coil | Circular loop × turns; field by segment-wise Biot–Savart (48 segments) | Thin-wire loops; discretisation error measured in `docs/physics.md`; no wire radius / skin effects | **v0** |
| Sphere magnet (`sphere`) | Exterior field of a uniformly magnetised sphere = point dipole at the centre (`m = M·V`) | Exact outside; inside not shown (lines stop at the surface) | **v1** |
| Bar / cube / block magnet (`cuboid`) | Uniform magnetisation, closed-form surface-charge field (Magpylib port, BSD-3) | Exact for uniform magnetisation everywhere; edges/corners skipped; general polarisation formula, objects use axial | **v1** |
| Disc / rod magnet (`cylinder`) | Axial uniform magnetisation, closed form (Derby 2010 via Bulirsch `cel`, Magpylib port) | Exact for axial magnetisation; rim skipped; diametral magnetisation not modelled | **v1** |
| Current polyline / solenoid (helical path) | Biot–Savart over segments | Thin wires, quasi-static | **v1 candidate** (future body/tool) |
| Soft ferromagnets (iron, steel) | Not modelled | — | **next stage** (Joel, 2026-12-22) |
| Forces and torques | Dipole–dipole analytic pair forces using each object's equivalent moment at its centre (`m`, `N I π R² n̂`, `J·V/μ0`); torque `m × B_ext`; external field exact per source | Far-field for bodies and coils | **v0/v1** (approximation labelled in UI) |
| Dynamics (release, snap, levitation) | None — static analysis only | — | **later stage** (Joel, 2026-12-22) |

Supported by `docs/physics.md` (formulas, constants, numerical choices, measured errors). SI internally; cm and
mT/µT/T in the UI.

## 4. Design mode: how "best effort" works

**Targets.** A target is a set of samples `{(p_i, b_i, w_i)}`: position, desired B vector, weight. v0 places them
on a plane (XZ at y = 0 default; XY / YZ selectable) either by dragging an arrow on the plane (drag direction and
length set in-plane direction and magnitude) or with one-click patterns: uniform field, dipole, radial, vortex,
quadrupole. Targets are 3-vectors: a pattern or later editor can set out-of-plane components. The produced field
is evaluated in full 3D at the target points.

**Loss** (dimensionless):

```
L_data = Σ w_i |B(p_i) − b_i|² / Σ w_i |b_i|²
L_reg  = λ · (1/K) Σ_k (|m_k| / m_ref)²         (prefers weak magnets, λ = 0.003)
L      = L_data + L_reg          reported fit = 100 · (1 − √L_data) %
```

`m_ref = |b|_rms · r_ref³ / (2C)` with `C = μ0/4π` and `r_ref` the weighted RMS distance of the targets from their
centroid (≥ 1 mm); `m_ref` is the moment of a dipole that produces roughly the target RMS field across the target
region, so `λ` is scale-free.

**Solver.** (Full derivation and measurements: `docs/physics.md` §5.)

1. **Greedy matching-pursuit initialisation.** Add dipoles one at a time: sample 72 candidate positions in the
   workspace, and for each candidate solve the (damped) 3×3 least-squares problem for the dipole moment that best
   cancels the current residual. Keep the best candidate. This gives a strong starting configuration in
   milliseconds and makes small budgets usable without any optimisation.
2. **Variable-projection refinement.** For fixed positions the moments are linear in the field, so they are
   re-solved exactly at every step (a `3K × 3K` normal system); only the `3K` positions remain as search
   variables. Positions move by normalised steepest descent with analytic gradients (envelope theorem) and
   backtracking line search, clamped to the workspace, under a Plummer-softened dipole kernel (ε = 2 mm) so
   gradients stay finite near targets. The softened kernel is only the optimiser's working model; final metrics
   and the scene use the exact field.
3. **Multi-start.** Default 2 restarts with different seeds (different candidate samples → different greedy init);
   the lowest-loss run wins. Seeded RNG (mulberry32) → same inputs + seed reproduce the exact result.
4. **Runs in a worker, chunked** (16 iterations per chunk with a macrotask yield) so progress streams ≈30×/s and
   the run can be cancelled at a chunk boundary. Best-so-far parameters are what the UI animates.

*History:* ADR-0003 originally proposed Adam over all `6K` parameters. It was tried and abandoned — the solver
made no progress from the greedy start because positions (metres) and moments (A·m²) are badly scaled for one
global step size. Exact moment re-solve (variable projection) replaced it; see ADR-0003 "amendments".

**Known limits, stated in the UI copy.**

- Local optimum: a re-roll (new seed) can find a different, sometimes better layout.
- Dipoles only in v0: a solved magnet is a point dipole (rendered as a bar handle, growing with `|m|^(1/3)`).
- Fixed budget `K`; the solver is not allowed to add magnets, and spends at most `K` (a magnet with ~zero moment
  is effectively unused).
- Targets on one plane constrain the field on that plane; the field is 3D but unconstrained elsewhere.
- A fit of 100% is not a theorem about real magnets; it is the residual on the sampled targets.

**Next for Design.** Editable target vectors (select, rotate, scale, delete — Joel, 2026-12-22: the drawn target
lines look good; this question was about editing the *targets*, not about the field-line rendering, which stays as
it is); targets in a volume / on arbitrary planes; coil solving (current + position) and fixed/anchored objects;
constraints (on-plane snap, symmetry, min separation); greedy add/drop moves and re-annealing for topology; richer
templates (Helmholtz, gradient, quadrupole, Halbach); "reproduce this hidden field" reference scenes.

## 5. Architecture

```
src/sim/      pure TypeScript physics (no three, no DOM, no React, no worker APIs, no model imports)
  vec.ts        Vec3 + Frame helpers          constants.ts  MU0, C = μ0/4π, LOOP_SEGMENTS
  sources.ts    dipole / loop / cuboid / cylinder sources, moments, inside tests
  field.ts      dipole, loop (Biot–Savart), cuboid (surface-charge closed form), cylinder (Derby/cel), superposition
  forces.ts     dipole–dipole force via equivalent moments, torque, energy
  fieldlines.ts RK4 tracer, seeds (nested loops), capture (dipole spheres, body interiors), output buffers
  slice.ts      plane sampling: |B| grid, log percentile range, in-plane streamlines
  inverse.ts    targets, loss, gradients, greedy init, variable-projection solver
  rng.ts        mulberry32
src/model/    scene objects (MagnetObject with body shape + CoilObject), compile → sources, presets (built-in +
              user + storage/validation), colormap (shared ramp), units/formatters, zustand store (incl. slice)
src/workers/  protocol.ts (typed messages), compute.worker.ts (field lines, slice, solver), client.ts
src/viewer/   Viewport (scene, camera, orbit, raycasting, slice overlay), objects layer (dipole bar / sphere /
              cuboid / cylinder / coil) + TransformControls, field-line layer (LineSegments2 + instanced cones),
              arrow instances (targets / achieved / forces / probe), palette, bridge
src/ui/       App shell, TopBar, SandboxPanel (presets), DesignPanel, Inspector (body editor, save preset),
              SlicePanel (2D slice window), Hud, controls, icons
tests/sim/    vitest: field, bodies, forces, fieldlines, slice, inverse, perf, architecture guard
tests/model/  vitest: presets
```

Flow: the **store** is the single source of truth. React reads it via selectors; `viewer/bridge.ts` diffs store
snapshots into the `Viewport`; viewport callbacks dispatch store actions for transforms, selection, probe and
drawn targets. Field lines and solver runs go through the worker client; `fieldLines` and `solver` results land in
the store. Details and rules: `AGENTS.md`.

## 6. Milestones

v0 was exercised in the browser on 2026-12-22 (Chrome, 1440×900): orbit drag, click-select, gizmo drag, probe
readout, coil add and inspector sliders, target drawing by drag, Dipole and Uniform patterns, solver run
(99.8 % / 82.0 % fits), Apply to Sandbox, keyboard `G` / `R` / `Esc` / `0`, field-line toggle. Console clean
apart from a synthetic-pointer artefact of the test harness.

### M0 — Foundations ✅ 2026-12-22

- [x] Git repo, `AGENTS.md`, `PLAN.md`, ADRs 0001–0003, physics notes, precedents, third-party notes.
- [x] Vite 8 + TypeScript + React 19 + zustand + Three.js 0.188 scaffold; `npm run check` gate.
- [x] Pure sim core: dipole field, loop field (segmented Biot–Savart), superposition, forces, torques.
- [x] Unit tests against closed forms, superposition, invariants, finite-difference gradient checks, planted-target
      solver recovery, architecture guard.
- [x] Worker client with request ids, progress stream, cancellation.

### Iteration 1 — bodies, presets, slice ✅ 2026-12-22 (ADRs 0004, 0005)

Exercised in the browser (Chrome, 1440×900): add cube & disc from presets (two-tone meshes, field lines ending on
the pole faces, sizes in the list), sphere preset, edit sphere diameter in the inspector, save "My lucky cube" as a
preset (localStorage), reload persistence, export note, import of a valid file and rejection of an invalid one
with a readable message, delete custom preset, slice window (heat map, streamlines, markers, legend 14 µH-level
range, hover readout with B and B_normal, axis X/Y/Z, offset slider, Streamlines / In 3D toggles, close), slice in
Design mode next to the solution panel, Uniform fit still 80.2 % / 786 ms with a 3-magnet body scene. Console
clean. 87 tests / 9 files green.

### M1 — Sandbox 🟡 v0 shipped 2026-12-22, iteration 1 adds bodies + slice

- [x] Add / delete / select magnet and coil; drag / rotate with a gizmo; inspector for moment, direction, current,
      radius, turns, position.
- [x] Field-line layer: combined field, log-|B| colour, direction cones, density control, animated recompute in
      worker, debounced.
- [x] Probe: hover a point on the plane, read `|B|` and components live.
- [x] Forces and torques between objects (dipole approximation, labelled), force arrows in the scene.
- [x] Workspace box, floor grid, reset view (animated, key `0`).
- [x] Analytic extended bodies: sphere (exact dipole), cuboid, axial cylinder (Magpylib ports, attribution,
      quadrature/ring-stack reference tests, frame + roll, inspector body editor, two-tone meshes).
- [x] Built-in preset library (9 realistic magnets, N42/N52/N35/Y30) and user presets (save from inspector,
      localStorage, delete, JSON export/import with validation).
- [x] Slice view: axis-aligned cut plane, 144² |B| heat map + in-plane streamlines in a 2D window (markers, legend,
      hover readout incl. normal component), optionally painted on the plane in 3D; worker job, debounced.
- [ ] Field-line seed control per object; slice plane with free orientation / multiple planes.
- [ ] Undo / redo; save / load scene (localStorage + URL hash); screenshot export.
- [ ] Keyboard nudging, numeric transform edits in the viewport, multi-select.

### M2 — Design 🟡 v0 shipped 2026-12-22

- [x] Target plane + drawn target arrows (drag on plane) + pattern generators (uniform, dipole, radial, vortex).
- [x] Solver: greedy matching pursuit → projected Adam, 2 seeded restarts, streaming progress, cancel, loss curve.
- [x] Target (cyan ghost) vs achieved (amber) arrow overlay; fit %, RMS error, "Apply to Sandbox".
- [x] Stale-result notice when targets change after a run.
- [x] Target editing clarification (Joel, 2026-12-22): drawn target lines look good; question 4 was about editing
      targets, not the field-line rendering — numeric/select editing stays a nice-to-have below.
- [ ] Target editing: select / rotate / scale / delete individual vectors; out-of-plane component editing.
- [ ] Constraints: anchor magnets, keep on plane, minimum distance, symmetry; fixed coils.
- [ ] Solver 2.0: coil placement, add/drop topology moves, adaptive restarts, target-field-line templates.
- [ ] Reference scenes: recreate a hidden field; quick presets (Helmholtz pair, uniform-field cube, quadrupole).

### M3 — Depth ⬜

- [ ] Soft ferromagnet approximation — **next stage** (Joel, 2026-12-22); induced dipoles vs. small FEM/BEM study.
- [ ] Dynamics: release objects under force/torque with damping; stability readout — **later stage** (Joel,
      2026-12-22); static analysis only until then.
- [ ] Assemblies / Halbach rings; more body shapes (diametral cylinder, ring, horseshoe).
- [ ] Export: JSON scene, URL share, PNG, short GIF capture.
- [ ] Mobile / touch polish; accessibility pass (keyboard-only editing, reduced motion).
- [x] Local packaging: `npm run build` + `npm run preview` is the delivery (Joel, 2026-12-22: deploy target local;
      no hosting/CI pipeline planned).
- [x] Container image (2026-12-23): two-stage `Dockerfile` + `nginx.conf` + `docker-compose.yml`; unprivileged nginx
      on :8080 (host 5180), SHA-hashed assets immutable / index no-cache / missing assets 404 / gzip / CSP;
      read-only rootfs in compose; runtime image 91.4 MB; healthy and browser-checked (ADR-0006).

## 7. Performance budgets

| Path | Budget | Measured 2026-12-22 (details in docs/physics.md §8) |
| --- | --- | --- |
| Field-line trace, default 2-magnet scene, 14 seeds/source | ≤ 150 ms | 0.4–1.1 ms (node), 822 vertices; coil scene 25–41 ms |
| Field-line trace, bar + disc bodies, 12 seeds each | ≤ 150 ms | 4.0 ms (node), 889 vertices |
| Slice 144² + streamlines (2 dipoles + coil + cuboid) | worker job, debounced 120 ms | 105 ms (node); browser wall ≈ 150–300 ms incl. round-trip |
| Solver: 6 magnets, 96 targets, 2 restarts, 500 iterations | ≤ 1.5 s | 112 ms (node, 80.4 % fit); 202–369 ms wall in the browser worker (25 targets); 786 ms in a slower run |
| Orbit / drag interaction | ~60 fps, no main-thread compute | verified in browser; field-line rebuilds debounced 140 ms |
| Probe | < 1 ms per pointer move | 2.6 µs per point (2 dipoles + 1 coil) |
| Bundle | ≤ 700 KB gzip JS | 251 KB gzip JS + 4.8 KB gzip CSS + 21 KB worker |

## 8. Testing strategy

- **Unit (vitest):** every formula against a closed form or a symmetry/limit; loop vs on-axis series; cuboid vs
  six-face surface-charge quadrature; cylinder vs on-axis closed form and a stacked-ring reference; far-field
  dipole limits; rotation equivariance; superposition linearity; dipole–dipole forces in aligned / side-by-side
  configurations; field-line tangency, boundary behaviour and body-interior exclusion; slice grid vs `fieldAt`,
  streamline tangency and determinism; inverse gradients vs finite differences; solver recovering planted dipoles;
  determinism by seed; preset validation round-trips; architecture guard (no three/DOM imports in `src/sim/`).
- **Browser (manual via Hermes browser tool for now):** load the app, orbit, drag objects, toggle probe/field lines,
  draw targets, run a fit, apply to Sandbox, check console and visuals. Playwright smoke tests come with M1's
  save/load work.
- **Benchmarks:** `tests/sim/perf.test.ts` (part of `npm test`) measures the budgeted paths and prints the numbers
  that go into §7 and `docs/physics.md` (`npx vitest run tests/sim/perf.test.ts --disableConsoleIntercept`).

## 9. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Inverse problem is ill-posed; users read fit % as a guarantee | Report residual honestly, show target vs achieved arrows, copy says "best effort", re-roll, document limits in UI and here |
| Dipole near-field is wrong for real bar magnets | Label model on every source; capture radius keeps lines sane; M1 analytic bodies fix near field |
| Field-line rendering perf (thousands of segments) | One `LineSegments2`; cap steps and seeds; trace in worker; debounce; no geometry churn on transform drag beyond throttle |
| Worker cancellation is impossible mid-loop | Chunked solver yielding to the message queue between chunks; field-line requests are superseded by request id |
| LineMaterial / TransformControls API drift in three releases | Pin three (`~0.188`); visual smoke check; noted pitfalls in docs/physics.md and AGENTS |
| Solver finds zero-moment magnets or magnets on top of targets | Softened kernel + L2 moment regularisation + clamp; minimum separation is an M2 item |
| Scope creep into "COMSOL in a browser" | Non-goals in §1; open questions go to §10 before code |

## 10. Open questions — answered by Joel 2026-12-22

1. **Soft materials** — "save this for the next stage". Not in M1/M2.
2. **Dynamics** — static analysis for now only; dynamics definitely later.
3. **Units** — cm / mT / A·m² defaults approved as they are.
4. **Target editing** — "the lines look good" (the question was about editing target vectors, not field-line
   rendering). Keep drag-on-plane + patterns; numeric / select editing remains an optional nice-to-have.
5. **Name** — official: **F-ing Magnets! (How Do They Work?)**; repo id stays `fing-magnets`.
6. **Deployment** — local (probably); `npm run build` + `npm run preview`, no hosting pipeline. Container image
   added 2026-12-23 on request (`docker compose up -d --build` → http://localhost:5180, ADR-0006).

New questions for later: which soft-material approximation (induced dipoles vs. small BEM) when the next stage
starts; whether bodies should enter the Design solver; whether the solver should honour a magnetic-material
budget (volume) instead of a dipole count.

## 11. Decision log

- [ADR-0001](docs/decisions/0001-stack-threejs-typescript-vite.md) — Stack: Three.js (WebGL2) on Vite + TypeScript,
  React for chrome only, plain CSS, Vitest, workers.
- [ADR-0002](docs/decisions/0002-physics-model.md) — Physics: magnetostatic superposition of analytic sources, SI
  core, dipole + segmented loops in v0, Magpylib closed forms in M1, dipoles for forces.
- [ADR-0003](docs/decisions/0003-inverse-solver.md) — Inverse solver: target samples, normalised loss + L2
  regularisation, greedy matching-pursuit init → variable-projection position refinement (exact moment re-solve,
  backtracking line search), seeded multi-start, streamed and cancellable. Amended: Adam was tried and dropped.
- [ADR-0004](docs/decisions/0004-magnet-bodies-and-presets.md) — Body models (sphere = exact dipole, cuboid and
  axial cylinder closed forms ported from Magpylib with reference tests), frame + roll, forces stay
  dipole-approximate, 9 built-in presets (`|m| = Br/μ0·V`), user presets in localStorage + JSON export/import.
- [ADR-0005](docs/decisions/0005-slice-view.md) — Slice view: axis-aligned cut plane, 144² |B| grid +
  in-plane streamlines in the worker, 2D window + optional textured plane in 3D, shared colour ramp.
- [ADR-0006](docs/decisions/0006-container-image.md) — Container image: two-stage Dockerfile (node:24-alpine build →
  nginx-unprivileged :8080), cache split / CSP / gzip / 404-on-missing-asset nginx.conf, compose on host port 5180
  with read-only rootfs, no volumes, tests stay outside the image build.
