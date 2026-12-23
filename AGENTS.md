# AGENTS.md — F-ing Magnets! (How Do They Work?)

Official project name: **F-ing Magnets! (How Do They Work?)** — `F-ing Magnets!` in the top bar, the parenthetical
as the subtitle and in the window title (Joel, 2026-12-22). The repo / package id stays `fing-magnets`. It is an
in-joke; keep the spelling exactly as written.

Instructions for any coding agent working in this repository. Read this first, then `PLAN.md`.
Decisions that have hardened live in `docs/decisions/` (ADRs); the physics model and its validity limits live in
`docs/physics.md`; prior art lives in `docs/research/precedents.md`.

**What this is.** A browser-based 3D magnetic field studio with two modes:

- **Sandbox** — add magnets (ideal dipoles, or realistic bodies: bar / cube / disc / rod / sphere from the preset
  library or built by hand), coils, set their properties, move them, and watch the fields interact (field lines,
  probe readout, forces and torques, a slice window with heat map + streamlines). Save your own magnets as presets.
- **Design** — describe a target field; a solver configures objects in the workspace to produce it as well as it
  can, streams its progress, and reports honestly how close it got.

Static site: no backend, no accounts, no runtime network calls, no telemetry.

## North star

- **Instant, physical, honest.** Every edit updates the field fast enough to feel direct. Every number is the
  model's real output with its approximation stated. The solver reports its residual instead of claiming magic.
- **Design mode is why this project exists.** Forward-mode magnet visualizers are a crowded field (PhET, Falstad,
  FEMM, several browser toys — see `docs/research/precedents.md`). The inverse flow — define the field you want,
  let the tool place the magnets — is the differentiator and gets first-class UX. Sandbox exists because Design
  needs it and because people expect it.
- **Craft.** Aim high. A dark instrument look with readable diagrams, restrained chrome and no clutter. Visual
  details (line glow, direction arrows, selection, smooth motion) are part of the product, not decoration.
- **Objective truth over agreement.** If an idea has a problem, say so plainly and early, with the reason.
  (Joel, carried over from his other repos and explicitly asked for.)

## Hard rules

Changing one of these is the owner's decision (Joel), not yours.

1. **SI lives in the core.** Meters, tesla, amperes, A·m² (magnetic moment), radians. Convert only at the UI edge
   (`src/model/units.ts`). Never store display units in state; never mix mm and m in one formula.
2. **`src/sim/` is pure.** No three.js, no React, no DOM, no worker APIs, no imports from `src/viewer`, `src/ui` or
   `src/model`. It runs in vitest (node), in workers and in the browser. Rendering imports the sim, never the
   reverse. `tests/sim/architecture.test.ts` guards this.
3. **State the model.** Every source kind declares its physics model and validity range. The UI labels it. A point
   dipole is exact only in the far field; never present it as the near field of a real bar magnet. Approximations
   are visible, not hidden.
4. **Heavy compute goes to workers.** Field-line tracing, slice sampling and the solver run in `src/workers/`
   behind the typed protocol (`src/workers/protocol.ts`); the UI thread only renders and handles input. A
   one-point probe evaluation on the main thread is the allowed exception.
5. **The solver is honest and reproducible.** Every solve is seeded: same inputs + same seed → same output.
   Progress streams to the UI, the run is cancellable between chunks, and the result reports residual error
   (fit %, RMS error in mT). Never say "exact" or hide the residual. Multi-start beats pretending convexity.
6. **Every formula has a test.** Closed-form checks, limits (r → ∞, on-axis, symmetry), superposition, analytic
   gradients vs finite differences, solver recovery of planted targets. No physics code without a test. Break the
   code on purpose and watch the new test fail before trusting it.
7. **No network at runtime.** Static build, offline-capable, zero analytics, no external fonts/CDNs. Dependencies
   must be MIT / BSD / Apache-2.0; new dependencies need a line in `docs/THIRD-PARTY.md`, and ported code keeps its
   attribution and license header. Web fonts, CDN scripts and remote textures are out.
8. **Performance budgets are part of correctness.** Default scene: field-line recompute ≤ 150 ms; slice sampling
   (144² + streamlines) + a worker round-trip should feel instant (debounced, node ≤ 900 ms guard); solver (6
   magnets, ≤ 96 targets, 2 restarts, 500 iterations) ≤ 1.5 s; interaction stays near 60 fps while dragging. When
   a change blows a budget, measure and either fix it or record the decision.
9. **Docs move with code, in the same change.** Update `PLAN.md` status, `docs/physics.md` for measured limits or
   numerical choices, and add an ADR when a decision hardens. A decision that lives only in a chat does not exist.
10. **Conventional commits, one logical change each.** `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`.
11. **No `any` in `src/sim/`.** TypeScript strict everywhere. Prefer tuple `Vec3` + helpers over classes in the
    hot path; clarity beats cleverness.
12. **Bodies are closed-form physics, not decoration.** The cuboid and cylinder fields are ports of Magpylib's
    formulas (BSD-3, attribution in source + `docs/THIRD-PARTY.md`). Do not "simplify" them without re-running the
    reference tests (`tests/sim/bodies.test.ts`); singular points (edges, rims) skip the contribution — never emit
    NaN; a sphere is *exactly* a dipole outside. Preset `|m| = Br/μ0 · V` values are representative, not datasheets.

## The two modes (product contract)

| Mode | The user does | The system does |
| --- | --- | --- |
| **Sandbox** | Adds a magnet (dipole or body), a preset magnet, or a coil; drags / rotates it; edits moment, body dimensions, roll, current, radius, turns; opens the slice window; saves custom presets | Compiles objects into sources (dipole / cuboid / cylinder / loop), traces combined field lines, samples the slice plane in the worker, shows a live probe readout, computes forces and torques between objects |
| **Design** | Defines target field vectors on a plane (drags arrows, or generates a pattern), picks a magnet budget, runs the fit | Solver places up to *N* dipoles (greedy matching-pursuit init → positions refined with the moments re-solved exactly, multi-start), streams progress, reports fit and residual; **Apply to Sandbox** moves the solution into the scene |

Geometry conventions:

- Right-handed, **Y up**, workspace is a box centred on the origin; default half-extent `0.2 m` (40 cm cube).
- Lengths in the UI are **cm** (positions, radii in mm), fields auto-prefix (T / mT / µT), moments in **A·m²**.
- Magnetic moment **m points from S to N**; the north pole is `+m`. Coil axis follows the right-hand rule for
  positive current.
- A dipole is drawn as a bar whose length grows with `|m|^(1/3)` (equivalent N42-ish volume); it is a point
  source physically, the bar is only a handle.
- A magnet **body** (`shape` = `sphere` | `cuboid` | `cylinder`) keeps `moment` as the source of truth for strength
  **and** axis; local +Y is the magnetisation axis and `roll` (radians) twists the body about it. A **sphere** is
  physically an ideal dipole (same exterior field) — `radius` only drives the drawing. `cuboid.size` is
  `[W_x, L_y, T_z]` (m); `cylinder` has `radius` + `height` (m). `J = μ0·|m|/V` is the polarisation (tesla).
- A **slice plane** is axis-aligned (`axis` = normal X/Y/Z, `offset ∈ [−h, h]`). In-plane basis `e1 × e2 = normal`
  (2D window: e1 right, e2 up; `u, v ∈ [−h, h]`); worker rows are top-down (`v = +h` first), the 3D DataTexture
  flips rows to UV order. Streamlines are the in-plane projection `(B·e1, B·e2)` and stop at point-dipole capture
  spheres (0.04 h) — without that they zigzag through singularities.

Colour semantics (keep them stable — they are how the diagrams are read):

| Meaning | Colour |
| --- | --- |
| North pole / +m side | `#ff5c61` (warm red) |
| South pole / −m side | `#4b8dff` (cool blue) |
| Coil / conductor | copper `#d98a4a` |
| Field lines | magnitude colormap, dark blue → cyan → warm yellow → white (log |B|) |
| Target arrows (Design) | cyan ghost `#39d5ff` |
| Solver / achieved arrows | amber `#ffb454` |
| Selection | white/cyan outline |
| Probe | white marker + readout |
| Slice markers | white dot (bright amber when the plane intersects the object) |
| Preset / body meshes | same red-north / blue-south split; every body half is north above, south below |

## Architecture

```
src/
  sim/        pure physics: vec (Vec3, Frame), constants, sources, field (dipole, loop, cuboid, cylinder),
              forces, fieldlines, slice, inverse, rng                                    (no three/DOM/model)
  model/      scene objects (bodies) → compile to sources, presets (built-in + user, localStorage/JSON),
              units/formatting, colormap (shared colour ramp), zustand store + actions + slice scheduling
  workers/    typed protocol, compute.worker.ts (field lines, slice, solver), client wrapper
  viewer/     Three.js: Viewport (+ slice overlay), objects layer (dipole bar / sphere / cuboid / cylinder / coil),
              field-line layer, target/achieved/force/probe arrows, palette, bridge
  ui/         React shell: TopBar, SandboxPanel (presets), DesignPanel, Inspector (body editor, save preset),
              SlicePanel (2D slice window), Hud, controls + icons
  styles.css  one hand-written stylesheet (CSS variables, no framework)
tests/sim/    vitest: field, bodies, forces, fieldlines, slice, inverse, perf, architecture guard
tests/model/  vitest: presets (built-in values, round-trip, validation)
docs/         decisions/ (ADRs), physics.md, research/precedents.md, THIRD-PARTY.md
Dockerfile    two-stage image: node:24-alpine build (tsc + vite) → nginx-unprivileged serving dist/ on :8080
nginx.conf    cache split (hashed /assets immutable, index.html no-cache), CSP, gzip, SPA fallback
docker-compose.yml  one service, host port 5180 → 8080, read-only rootfs, caps dropped
```

Data flow: **store (zustand)** is the single source of truth. React reads it with fine-grained selectors;
`viewer/bridge.ts` subscribes imperatively and pushes diffs into `Viewport`; the viewport calls back into store
actions for transforms, probes, selections and drawn targets. Field lines, slice sampling and solver runs go
through `workers/client.ts`; results land back in the store (`fieldLines`, `slice`, `solver`). Slice scheduling
lives in the store (`scheduleSlice`, 120 ms debounce, stale responses dropped by sequence number).

## Conventions

- IDs: short prefix + counter (`m1` magnet, `c1` coil, `t1` target, `s1` solved magnet), generated in the store.
  Never derive identity from array index.
- The store never holds Three.js objects; the viewport never owns simulation state.
- Pure helpers for physics and formatting; store actions are the only place that mutates state.
- Numbers shown in the UI use `src/model/units.ts` formatters (`fmtField`, `fmtMoment`, `fmtLengthCm`, …). No ad-hoc
  `toFixed` in components.
- Store subscriptions in the viewport diff by reference; rebuild Three geometry only when the data reference
  changed. Dispose geometries/materials you replace.
- Every worker request carries an `id`; stale responses are dropped by comparing against the latest request id.
- A solver run posts progress at most ~30×/s; `history` is capped (keep the loss curve bounded).
- Colours come from `src/model/colormap.ts` (`fieldColorAt`, `sliceToRgba`) — the worker paints slices with the
  same ramp the 3D field lines use. Do not add a second colour ramp in the viewer.
- User presets are data, not code: validate on every import (`parseUserPresets`) and surface its error message to
  the user; never `JSON.parse` straight into state.
- Body defaults live in `src/model/scene.ts` (`DEFAULT_CUBOID_SIZE`, `DEFAULT_CYLINDER`, `DEFAULT_SPHERE_RADIUS`);
  `objectBodySize/objectRadius/objectHeight` tolerate missing fields.
- The served page is locked down by the CSP in `nginx.conf` (`default-src 'self'`, `worker-src 'self'`,
  `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`): no `eval`, no remote fonts, no cross-origin
  fetches. New top-level directories or root files the build needs must be added to the Dockerfile `COPY` list
  (and taken off `.dockerignore`); anything Vite emits in `dist/` is copied automatically.
- `nginx.conf` caching assumes Vite content hashes: everything under `/assets/` is immutable for a year and
  missing assets must 404 (`try_files $uri =404`) — never put unhashed files there. `map` has no `=` exact-match
  prefix (that is `location` syntax); exact keys are plain strings.

## Commands

```bash
npm install
npm run dev          # Vite dev server, http://localhost:5173
npm run build        # tsc --noEmit && vite build  → dist/
npm run preview      # serve dist/
npm test             # vitest run (physics, solver, architecture guard)
npm run typecheck    # tsc --noEmit
npm run check        # typecheck + tests + build

docker compose up -d --build   # build the image + serve http://localhost:5180 (host port: FING_MAGNETS_PORT)
docker compose ps              # health status
docker compose down            # stop
docker build -t fing-magnets:latest . && docker run --rm -p 5180:8080 fing-magnets:latest   # without compose
```

There is no CI workflow yet; `npm run check` is the gate. Any UI or visual change must actually be exercised in a
browser (not just unit-tested) and screenshots inspected. The container is verified with
`docker compose up -d --build` plus the curl header checks and the browser load listed in ADR-0006 (tests are not
run inside the image build).

## Where new things go

| Thing | Location |
| --- | --- |
| New source kind or analytic field | `src/sim/sources.ts` + `src/sim/field.ts`; test with reference values in `tests/sim/` (see `bodies.test.ts` for the quadrature / ring-stack pattern) |
| New magnet body shape or preset | `MagnetShape` in `src/model/scene.ts`, mesh in `src/viewer/objects.ts`, entry in `BUILTIN_PRESETS` (`src/model/presets.ts`), tests in `tests/model/presets.test.ts` |
| New slice / analysis-view computation | pure function in `src/sim/`, worker message kind, store field + scheduling, view in `src/viewer/` or `src/ui/` |
| Force / torque / energy behaviour | `src/sim/forces.ts` |
| New view visual (lines, arrows, overlays) | `src/viewer/` layer + wire it in `viewer/bridge.ts` |
| New worker job | `src/workers/protocol.ts`, `compute.worker.ts`, `client.ts`; keep computation in `src/sim/` |
| User-facing control | `src/ui/` + store action in `src/model/store.ts` |
| Tunable view default | store initial state (`src/model/store.ts`), named constants at top of file |
| Physics modelling choice / numerical limit | `docs/physics.md` (measured numbers, date) |
| Decision that hardens | `docs/decisions/NNNN-short-name.md` + link from `PLAN.md` |
| Dependency / ported code | `docs/THIRD-PARTY.md` |
| Serving / container config | `Dockerfile`, `nginx.conf`, `docker-compose.yml`; why in ADR-0006; header checks in its Verification section |

## Definition of done

- [ ] `npm run check` passes (typecheck, tests, build).
- [ ] Sim changes have a physical test with a reference value or invariant — and the test fails if the formula is
      deliberately broken.
- [ ] UI / visual changes were exercised in a real browser; no console errors; screenshot looked at; interaction
      works (drag, rotate, select, probe, preset add, slice hover, run fit).
- [ ] Perf budget for the affected path measured (numbers in the change or in `docs/physics.md`).
- [ ] `PLAN.md` status and any affected docs updated in the same commit.
- [ ] No new runtime network calls, no `any` in `src/sim/`, no three.js imports outside `src/viewer` and
      `src/ui` (architecture test).
- [ ] If `Dockerfile`, `nginx.conf`, `docker-compose.yml` or the build inputs changed: `docker compose up -d --build`
      serves the app on <http://localhost:5180> with the cache/CSP headers intact and no `securitypolicyviolation`
      events in the browser console.

## This machine

- Repo: `C:\Users\joelc\Code\Repos\fing-magnets` (Windows 11, git-bash / MSYS shell; Node 24, npm 11). There was no
  pnpm on PATH at initialization — use npm.
- `C:\Users\joelc` (the home directory) accidentally contains its own `.git` repository. `fing-magnets` has its
  own `.git`; before any commit, `git rev-parse --show-toplevel` must print the project directory.
- Paths passed to native Windows tools (node, git, rg) are not MSYS-translated: use `C:/...` forward-slash paths
  or stay inside the project cwd.
- Verification in a browser is done with the Hermes browser tool against the Vite dev server; screenshots are
  inspected directly.
- Working notes are dated; owner decisions carry the date they were made (e.g. "Joel, 2026-12-22").
- Docker 28.1.1 (linux/x86_64) is installed. Host port 8080 is taken by the `Meshtastic-Web` container, so compose
  maps host 5180 → container 8080 (`FING_MAGNETS_PORT` overrides). `npm run dev` on 5173 stays the development loop.
