# F-ing Magnets! (How Do They Work?)

A browser-based 3D magnetic field studio. Repo and package id: `fing-magnets`.

- **Sandbox** — place magnets and current loops, set their magnetic properties, drag them around, and see the
  combined field as coloured field lines with a live probe, force arrows and a slice window (heat map of |B| plus
  streamlines on a cut plane). Magnets can be ideal point dipoles or realistic bodies — bar, cube, disc, rod,
  sphere — picked from a preset library of real-world magnets, built by hand, or saved as your own presets.
- **Design** — sketch the field you want on a plane, pick a magnet budget, and let the solver place magnets to
  produce it as well as it can. It streams its progress, reports its residual honestly, and the result can be
  applied to the Sandbox.

No backend, no accounts, no network calls. Runs locally: Vite dev server, `npm run build` + `npm run preview`, or the
container image (`docker compose up -d --build`, <http://localhost:5180>).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # physics, solver, presets and architecture tests (87 tests)
npm run check      # typecheck + tests + production build
npm run preview    # serve the production build in dist/
```

Requires Node 24+ (built and tested on Node 24.1, Windows 11 / git-bash).

## Docker

```bash
docker compose up -d --build     # build and serve at http://localhost:5180
docker compose ps                # health: healthy
docker compose down              # stop and remove the container
```

Or without compose:

```bash
docker build -t fing-magnets:latest .
docker run --rm -p 5180:8080 fing-magnets:latest
```

The image is a two-stage build: `node:24-alpine` type-checks and bundles the app, then
`nginxinc/nginx-unprivileged:stable-alpine` serves `dist/` on port 8080 as a non-root user (runtime image 91 MB).
Host port defaults to 5180 — override with `FING_MAGNETS_PORT=9000 docker compose up -d`. Hashed bundles under
`/assets/` are cached for a year (`immutable`), `index.html` is `no-cache`, missing assets 404, gzip is on, and a
CSP allows only same-origin resources (inline styles and the inline SVG favicon excepted). No volumes: saved
presets stay in your browser's localStorage. The tests are not run inside the image build — `npm run check` is
the gate. Why these choices: [ADR-0006](docs/decisions/0006-container-image.md).

## Using it

| Where | Action | How |
| --- | --- | --- |
| Viewport | Orbit / pan / zoom | Left-drag / right-drag / wheel (while the Draw tool is active, left-drag draws and right-drag orbits) |
| Viewport | Select an object | Click it |
| Viewport | Move / rotate selection | Gizmo handle, or `G` (move) and `R` (rotate); `Esc` deselects |
| Sandbox | Add objects | **+ Magnet** (ideal dipole), **+ Coil**, or pick a **Preset** (bar, cube, disc, rod, sphere, ferrite…) and press **Add** |
| Sandbox | Edit a magnet body | Select it: **Body** (width / length / thickness or diameter / height, roll about the axis), **Magnetisation** (moment, polarisation J), **Direction** |
| Sandbox | Save / load magnets | Inspector → **Save as preset…**; Sandbox panel → **Export** / **Import** (JSON), delete custom presets from the presets block |
| Sandbox | Field lines, probe, forces | Toggles in the top bar; with Probe on, move the pointer over the plane |
| Both | Slice view | **Slice** chip in the top bar: heat map + streamlines on a cut plane in a floating window; hover for `|B|` and components; normal X/Y/Z, position slider, Streamlines and In 3D toggles |
| Design | Add targets | **Draw** tool: drag on the plane (drag direction = field direction, drag length = field strength), or pick a pattern |
| Design | Fit magnets | Set the budget, press **Run fit**; watch the fit rise; the dice button re-rolls with a new seed; **Apply to Sandbox** to explore the result |
| Top bar | Reset view | The "Reset view" button (or press `0`) |

## How it works, in one paragraph

Everything is magnetostatics by superposition. A magnet can be an ideal point dipole `m` (A·m²), a uniformly
magnetised sphere (exactly a dipole outside), a bar/cube/block (`cuboid`, closed-form surface-charge field) or an
axially magnetised disc/rod (`cylinder`, Derby's closed form with Bulirsch's `cel`); a coil is a circular loop
(× turns) summed from 48 straight Biot–Savart segments. The body formulas are ports of Magpylib's core routines
(BSD-3, see `docs/THIRD-PARTY.md`). Field lines are RK4-integrated along the combined B field in a Web Worker and
drawn as one fat-line batch with a log-|B| colour map and direction cones; they end on magnet bodies. The slice
view samples |B| on a 144² grid and traces in-plane streamlines in the same worker. The Design solver builds
magnets greedily (least-squares moment at candidate positions) and then refines the positions with the moments
re-solved exactly at every step (variable projection, backtracking line search), seeded and multi-start; it reports
`fit = 100 (1 − √(Σ|B−b|²/Σ|b|²))` and RMS error. Formulas, validity limits and measured errors:
[docs/physics.md](docs/physics.md).

## Model cheat sheet

| Object | Field model | Where it is approximate |
| --- | --- | --- |
| Dipole (bar handle) | ideal point dipole | only exact for a point dipole; fine for `r ≳ 3×` body size |
| Sphere | exact dipole outside (`m = M·V`) | inside the sphere not shown |
| Bar / cube / block | uniform magnetisation, closed form | edges/corners are singular (skipped); uniform M assumed |
| Disc / rod | uniform axial magnetisation, closed form | axial only; rim singular; uniform M assumed |
| Coil | 48-segment thin loop | thin wire, no skin/proximity effect; ~0.1–0.8 % discretisation error |
| Forces / torques | dipole–dipole with each object's equivalent moment at its centre | far-field for bodies and coils (labelled in the inspector) |
| Presets | `|m| = (Br/μ0)·V` with a mid-range `Br` per grade | representative values, not datasheet guarantees |

## Docs

- [AGENTS.md](AGENTS.md) — conventions, hard rules, architecture, definition of done.
- [PLAN.md](PLAN.md) — scope, milestones, budgets, risks, open questions.
- [docs/physics.md](docs/physics.md) — models, formulas, numerical choices, measured limits.
- [docs/decisions/](docs/decisions/) — ADRs 0001–0006.
- [docs/research/precedents.md](docs/research/precedents.md) — similar tools and the gap.
- [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md) — dependencies, licenses, references.

## Status

v1, iteration 1 (2026-12-22): both modes work and were exercised in the browser. Sandbox has dipole, sphere,
cuboid and cylinder magnets; a 9-magnet preset library (N42 / N52 / N35 / ferrite); user presets saved in
localStorage with JSON export/import; field lines, probe, forces; a slice window with heat map + streamlines and
an optional painted plane in 3D. Design has targets, patterns, the seeded solver, solution panel and apply. Next:
target editing, constraints, solver topology moves, scene save/load, and (later stages) soft materials and
dynamics. See [PLAN.md](PLAN.md) §6.

Container image (2026-12-23): two-stage `Dockerfile` + `docker-compose.yml`, healthy on
<http://localhost:5180>, browser-checked under the CSP (ADR-0006).

## License

CC0 1.0 Universal (public-domain dedication) — see [LICENSE](LICENSE).
