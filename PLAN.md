# PLAN.md — Fing Magnets

Working title. Status: **initialized 2026-12-22** — conventions, plan, scaffold, simulation core and a first
working v0 of both modes are in place (details in §6).

## 1. What we are building

A browser-based 3D magnetic field studio. Two modes, one scene:

- **Sandbox (forward).** Add magnets and current loops, set their properties, move and rotate them, and watch the
  combined field: field lines with direction arrows and strength colouring, a point probe with a live B readout,
  and the force and torque each object feels from the others. The point is intuition: change something, see the
  field answer immediately.
- **Design (inverse).** Define the field you want — drag field vectors on a plane or generate a pattern — pick a
  magnet budget, and let the solver place magnets to produce it. The solver shows its work (loss curve, live
  configuration), reports how close it got (fit %, RMS error in mT), can be re-rolled, and its result can be
  applied to the Sandbox to be explored in full.

**What "tries its best" means, precisely.** Design mode is a non-convex, ill-posed inverse problem: a magnet
budget is fixed, the solver returns the best local optimum it found among its starting points, reports the residual
and never claims the target is unreachable. §4 has the math.

**Non-goals (for now).** No full-wave EM, no FEM mesh solver, no thermal/mechanical coupling, no CAD import, no
accounts or cloud storage, no runtime AI calls, no external network requests at all. Export/import is local
(JSON / URL hash) when it lands.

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
| Magnet | Point dipole `m` (A·m²), exact dipole field | Exact for a point dipole at all `r`; for a real magnet accurate only for `r ≳ 3×` its size. Singular near centre (capture radius used) | **v0** |
| Coil | Circular loop × turns; field by segment-wise Biot–Savart (48 segments) | Thin-wire loops; discretisation error measured in `docs/physics.md`; no wire radius / skin effects | **v0** |
| Uniformly magnetised sphere, cuboid, cylinder | Closed forms (Magpylib formulas, BSD-3 attribution) | Exact for uniform magnetisation, inside and outside | M1 |
| Current polyline / solenoid (helical path) | Biot–Savart over segments | Thin wires, quasi-static | M2 |
| Soft ferromagnets (iron, steel) | Not modelled | — | open question §10 |
| Forces and torques | Dipole–dipole analytic pair forces; torque `m × B_ext`; coils treated as dipoles at their centre for force purposes | Far-field | **v0** (approximation labelled in UI) |
| Dynamics (release, snap, levitation) | None — static analysis only | — | M3 / open question |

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

**Next for Design.** Editable target vectors (select, rotate, scale, delete); targets in a volume / on arbitrary
planes; coil solving (current + position) and fixed/anchored objects; constraints (on-plane snap, symmetry,
min separation); greedy add/drop moves and re-annealing for topology; richer templates (Helmholtz, gradient,
quadrupole, Halbach); "reproduce this hidden field" reference scenes.

## 5. Architecture

```
src/sim/      pure TypeScript physics (no three, no DOM, no React, no worker APIs)
  vec.ts        Vec3 tuple helpers           constants.ts  MU0, C = μ0/4π
  sources.ts    DipoleSource, LoopSource     field.ts      dipole / loop (Biot–Savart) / superposition
  forces.ts     dipole–dipole force, torque  fieldlines.ts RK4 tracer, seeds, capture, output buffers
  inverse.ts    targets, loss, gradients, greedy init, Adam, seeded solver
  rng.ts        mulberry32
src/model/    scene objects (MagnetObject, CoilObject), compile → sources, units/formatters, zustand store
src/workers/  protocol.ts (typed messages), compute.worker.ts, client.ts (promises, progress, cancel, request ids)
src/viewer/   Viewport (scene, camera, orbit, raycasting), objects layer + TransformControls, field-line layer
              (LineSegments2 + instanced cones), arrow instances (targets / achieved / probe), palette, bridge
src/ui/       App shell, TopBar, SandboxPanel, DesignPanel, Inspector, controls, icons
tests/sim/    vitest: field, forces, fieldlines, inverse, architecture guard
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

### M1 — Sandbox 🟡 v0 shipped 2026-12-22

- [x] Add / delete / select magnet and coil; drag / rotate with a gizmo; inspector for moment, direction, current,
      radius, turns, position.
- [x] Field-line layer: combined field, log-|B| colour, direction cones, density control, animated recompute in
      worker, debounced.
- [x] Probe: hover a point on the plane, read `|B|` and components live.
- [x] Forces and torques between objects (dipole approximation, labelled), force arrows in the scene.
- [x] Workspace box, floor grid, reset view (animated, key `0`).
- [ ] Analytic extended bodies: sphere, cuboid, cylinder (Magpylib formulas + attribution + reference tests).
- [ ] Slice heatmap on the target plane; field-line seed control (per object, add/remove).
- [ ] Undo / redo; save / load scene (localStorage + URL hash); screenshot export.
- [ ] Keyboard nudging, numeric transform edits in the viewport, multi-select.

### M2 — Design 🟡 v0 shipped 2026-12-22

- [x] Target plane + drawn target arrows (drag on plane) + pattern generators (uniform, dipole, radial, vortex).
- [x] Solver: greedy matching pursuit → projected Adam, 2 seeded restarts, streaming progress, cancel, loss curve.
- [x] Target (cyan ghost) vs achieved (amber) arrow overlay; fit %, RMS error, "Apply to Sandbox".
- [x] Stale-result notice when targets change after a run.
- [ ] Target editing: select / rotate / scale / delete individual vectors; out-of-plane component editing.
- [ ] Constraints: anchor magnets, keep on plane, minimum distance, symmetry; fixed coils.
- [ ] Solver 2.0: coil placement, add/drop topology moves, adaptive restarts, target-field-line templates.
- [ ] Reference scenes: recreate a hidden field; quick presets (Helmholtz pair, uniform-field cube, quadrupole).

### M3 — Depth ⬜

- [ ] Soft ferromagnet approximation (induced dipoles vs. small FEM/BEM study — needs Joel's call, §10).
- [ ] Dynamics: release objects under force/torque with damping; stability readout.
- [ ] Assemblies / Halbach rings; magnetic-field line "iron filing" slice view.
- [ ] Export: JSON scene, URL share, PNG, short GIF capture.
- [ ] Mobile / touch polish; accessibility pass (keyboard-only editing, reduced motion).

## 7. Performance budgets

| Path | Budget | v0 measured 2026-12-22 (details in docs/physics.md §7) |
| --- | --- | --- |
| Field-line trace, default 2-magnet scene, 14–16 seeds/source | ≤ 150 ms | 0.4 ms (node), 822 vertices; coil scene 25.5 ms |
| Solver: 6 magnets, 96 targets, 2 restarts, 500 iterations | ≤ 1.5 s | 97 ms (node, 80.4 % fit); 202–369 ms wall in the browser worker (25 targets) |
| Orbit / drag interaction | ~60 fps, no main-thread compute | verified in browser; field-line rebuilds debounced 140 ms |
| Probe | < 1 ms per pointer move | 2.7 µs per point (2 dipoles + 1 coil) |
| Bundle | ≤ 700 KB gzip JS | 242 KB gzip JS + 4 KB CSS + 13 KB worker |

## 8. Testing strategy

- **Unit (vitest):** every formula against a closed form or a symmetry/limit; loop vs on-axis series; superposition
  linearity; dipole–dipole forces in aligned / side-by-side configurations; field-line tangency and boundary
  behaviour; inverse gradients vs finite differences; solver recovering planted dipoles; determinism by seed;
  architecture guard (no three/DOM imports in `src/sim/`).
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

## 10. Open questions (for Joel)

1. **Soft materials.** Should iron / steel (field-shaping, attraction) be modelable? Proper treatment is a
   boundary-value problem (FEM/BEM); a cheap induced-dipole approximation is possible but only qualitatively right.
   Current plan: permanent magnets + coils first.
2. **Dynamics.** Static analysis only, or should objects be releasable (snap together, levitate, oscillate)?
3. **Units.** cm for lengths, mT for fields, A·m² for moment as defaults? Or mm / µT for small-magnet work?
4. **Target editing.** Is drag-on-plane + patterns the right first interaction, or would you rather type vectors /
   paint field lines / upload a target field?
5. **Name.** "Fing Magnets" is the repo name; is it the product name in the UI?
6. **Deployment target.** Static hosting (GitHub Pages / Netlify / local file) — any preference?

## 11. Decision log

- [ADR-0001](docs/decisions/0001-stack-threejs-typescript-vite.md) — Stack: Three.js (WebGL2) on Vite + TypeScript,
  React for chrome only, plain CSS, Vitest, workers.
- [ADR-0002](docs/decisions/0002-physics-model.md) — Physics: magnetostatic superposition of analytic sources, SI
  core, dipole + segmented loops in v0, Magpylib closed forms in M1, dipoles for forces.
- [ADR-0003](docs/decisions/0003-inverse-solver.md) — Inverse solver: target samples, normalised loss + L2
  regularisation, greedy matching-pursuit init → variable-projection position refinement (exact moment re-solve,
  backtracking line search), seeded multi-start, streamed and cancellable. Amended: Adam was tried and dropped.
