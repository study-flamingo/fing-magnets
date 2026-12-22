# ADR-0003 — Inverse solver: target samples, greedy matching pursuit, projected Adam

Date: 2026-12-22 · Status: accepted (v0) · Owner: Joel (product: "design a field and the system tries its best to
configure objects"), method chosen at initialization.

## Context

Design mode: the user defines a desired field; the system configures objects in the workspace to produce it as
well as it can. The mapping from magnet placements to field is non-linear in positions and non-convex; there is no
guarantee of a global optimum; some targets are simply not reachable with `K` dipoles in a bounded box. The tool
must be responsive (stream progress, cancellable), deterministic when seeded, and honest about the residual.

Alternatives considered: black-box optimisers (Nelder–Mead, CMA-ES, simulated annealing — slow, no gradients, poor
for 6K-dimensional continuous problems); l-BFGS after random init (fast but random starts are poor and it has no
natural streaming/cancel points); pure greedy placement (fast, no refinement); trained neural inverse models
(offline training, opaque, out of scope for a static tool); FEM topology optimisation (the research standard, but
not interactive in a browser).

## Decision

1. **Target = weighted samples** `{(p_i, b_i, w_i)}` on a plane for v0; loss is evaluated with full 3D fields.
2. **Loss**: `L = Σ w|B−b|² / Σ w|b|² + λ (1/K) Σ (|m_k|/m_ref)²`, `λ = 0.003`, `m_ref = |b|_rms h³ / (2C)`.
   Reported fit: `100 (1 − √L_data)`.
3. **Initialisation**: greedy matching pursuit. Add one dipole at a time; for each of ~72 seeded candidate
   positions in the workspace solve the 3×3 least-squares problem for the moment that best cancels the residual and
   keep the candidate with the largest loss reduction.
4. **Refinement**: projected Adam on all `6K` parameters (position + moment vector per magnet), analytic gradients
   (checked against finite differences), separate learning rates for positions and moments, cosine decay, positions
   clamped to the workspace, Plummer softening `ε = 5 mm` for the optimiser only.
5. **Restarts**: 2 by default, different seeded candidate sets → different greedy initialisations; best final loss
   wins. The RNG is mulberry32 with an explicit seed stored in the result.
6. **Execution**: in a Web Worker, 16 iterations per chunk with a macrotask yield between chunks; progress posts
   the best-so-far parameters and loss at most ~30×/s; cancel is honoured at chunk boundaries; the UI animates the
   best-so-far configuration and keeps a bounded loss history.
7. **Result includes** magnets (position, moment), data loss, fit %, RMS error in tesla, target RMS, iterations,
   restarts, seed, elapsed ms — enough to audit and reproduce.
8. **Apply to Sandbox** replaces the scene objects with solved magnets (named `S1…`) and switches modes.

## Why

- The greedy initialisation turns a hard non-convex problem into "least squares plus local polish": for fixed
  positions the problem is linear in the moments, and the 3×3 solve uses that. Small budgets become useful
  immediately, and Adam starts near a good basin.
- Adam is cheap per iteration, needs no line search, tolerates the multi-scale parameters (metres vs. A·m²) with
  per-group step sizes, streams naturally and is trivial to seed.
- Normalising by target energy makes fit % independent of units and strength; the `m_ref` scaling makes the
  regulariser dimensionless.

## Consequences / known limits

- Local optima are a feature of the problem; the UI offers re-roll and the copy says "best effort".
- v0 solves dipoles only; coils, constraints, topology moves (add/drop) and volume targets are M2 items.
- A 100% fit is a statement about the sampled targets, not proof that the field is right everywhere.
- Fixed `K`: the solver never exceeds the budget; near-zero-moment magnets may remain as unused slots.
