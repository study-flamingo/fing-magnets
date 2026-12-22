# Fing Magnets

A browser-based 3D magnetic field studio.

- **Sandbox** — place magnets and current loops, set their magnetic properties, drag them around, and see the
  combined field as coloured field lines with a live probe and force arrows.
- **Design** — sketch the field you want on a plane, pick a magnet budget, and let the solver place magnets to
  produce it as well as it can. It streams its progress, reports its residual honestly, and the result can be
  applied to the Sandbox.

Working title; v0. No backend, no accounts, no network calls.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # physics, solver and architecture tests
npm run check      # typecheck + tests + production build
```

Requires Node 24+ (built and tested on Node 24.1, Windows 11 / git-bash).

## Using it

| Where | Action | How |
| --- | --- | --- |
| Viewport | Orbit / pan / zoom | Left-drag / right-drag / wheel (while the Draw tool is active, left-drag draws and right-drag orbits) |
| Viewport | Select an object | Click it |
| Viewport | Move / rotate selection | Gizmo handle, or `G` (move) and `R` (rotate); `Esc` deselects |
| Sandbox | Add objects | **+ Magnet**, **+ Coil** in the left panel |
| Sandbox | Field lines, probe, forces | Toggles in the top bar; with Probe on, move the pointer over the middle plane |
| Design | Add targets | **Draw** tool: drag on the plane (drag direction = field direction, drag length = field strength), or pick a pattern |
| Design | Fit magnets | Set the budget, press **Run fit**; watch the fit rise; the dice button re-rolls with a new seed; **Apply to Sandbox** to explore the result |
| Top bar | Reset view | The "Reset view" button (or press `0`) |

## How it works, in one paragraph

Everything is magnetostatics by superposition. A magnet is a point dipole `m` (A·m²); a coil is a circular loop
(× turns) whose field is summed from 48 straight Biot–Savart segments. Field lines are RK4-integrated along the
combined B field in a Web Worker and drawn as one fat-line batch with a log-|B| colour map and direction cones. The
Design solver builds magnets greedily (least-squares moment at candidate positions) and then refines the positions
with the moments re-solved exactly at every step (variable projection, backtracking line search), seeded and
multi-start; it reports `fit = 100 (1 − √(Σ|B−b|²/Σ|b|²))` and RMS error. Details: [docs/physics.md](docs/physics.md).

## Docs

- [AGENTS.md](AGENTS.md) — conventions, hard rules, architecture, definition of done.
- [PLAN.md](PLAN.md) — scope, milestones, budgets, risks, open questions.
- [docs/physics.md](docs/physics.md) — models, formulas, numerical choices, measured limits.
- [docs/decisions/](docs/decisions/) — ADRs 0001–0003.
- [docs/research/precedents.md](docs/research/precedents.md) — similar tools and the gap.
- [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md) — dependencies, licenses, references.

## Status

v0 (2026-12-22): both modes work and were exercised in the browser on the dipole + loop model — orbit, select,
gizmo drag, probe, force readout, coil editing, drawn targets, Dipole / Uniform / Radial / Vortex patterns, solver
with streamed progress, apply-to-sandbox. Next: analytic extended magnets (sphere / cuboid / cylinder), target
editing, constraints, slice heatmap, save/load. See [PLAN.md](PLAN.md) §6.
