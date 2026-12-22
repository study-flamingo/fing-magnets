# ADR-0003 — Inverse solver: target samples, greedy matching pursuit, variable-projection refinement

Date: 2026-12-22 · Status: accepted (v0, amended the same day — see "Amendments") · Owner: Joel (product: "design a
field and the system tries its best to configure objects"), method chosen and revised at initialization.

## Context

Design mode: the user defines a desired field; the system configures objects in the workspace to produce it as
well as it can. The mapping from magnet placements to field is non-linear in positions and non-convex; there is no
guarantee of a global optimum; some targets are simply not reachable with `K` dipoles in a bounded box. The tool
must be responsive (stream progress, cancellable), deterministic when seeded, and honest about the residual.

Alternatives considered: black-box optimisers (Nelder–Mead, CMA-ES, simulated annealing — slow, no gradients, poor
for `6K`-dimensional continuous problems); gradient descent / Adam / l-BFGS on all `6K` parameters after random
init (ill-conditioned: positions in 10⁻² m vs moments in 10⁰–10² A·m², and random starts are poor); pure greedy
placement (fast, no refinement); trained neural inverse models (offline training, opaque, out of scope for a static
tool); FEM topology optimisation (the research standard, but not interactive in a browser).

## Decision

1. **Target = weighted samples** `{(p_i, b_i, w_i)}` on a plane for v0; loss is evaluated with full 3D fields.
2. **Loss**: `L = Σ w|B−b|² / Σ w|b|² + λ (1/K) Σ (|m_k|/m_ref)²`, `λ = 0.003`,
   `m_ref = |b|_rms r_ref³ / (2C)` with `r_ref` the weighted RMS target distance from the centroid.
   Reported fit: `100 (1 − √L_data)`.
3. **Optimiser working model**: Plummer-softened dipole kernel `s = |r|² + ε²`, `ε = 2 mm`; exact metrics and the
   displayed scene use the unsoftened field.
4. **Initialisation**: greedy matching pursuit. Add one dipole at a time; for each of 72 seeded candidate positions
   in the workspace solve the 3×3 least-squares problem for the moment that best cancels the residual — with
   Levenberg damping `1e-3 · mean(diag)` plus the regulariser ridge on the diagonal — and keep the candidate with
   the largest `m·d`.
5. **Refinement (variable projection)**: for fixed positions the moments are linear in the field, so at every
   evaluation the `3K × 3K` normal system is solved exactly for all moments (ridge included, Gaussian elimination
   with partial pivoting). Only the `3K` positions are searched: normalised steepest descent with analytic
   gradients (envelope theorem), step `α h` clamped to ±0.94 h, backtracking line search (`α` grows ×1.25 up to
   0.2, shrinks ×0.4 up to 10 retries), a restart ends on a stall or after 500 iterations. Analytic gradients are
   tested against central finite differences of the full projected loss.
6. **Restarts**: 2 by default; restart `r` seeds `mulberry32(seed + r·0x9e3779b9)` for its candidate samples, so
   each restart gets a different greedy initialisation; the best exact loss wins. The seed is stored in the result.
7. **Execution**: in a Web Worker, 16 iterations per chunk with a macrotask yield between chunks; progress posts
   the best-so-far parameters and exact metrics at most ~30×/s; cancel is honoured at chunk boundaries; the UI
   animates the best-so-far configuration and keeps a bounded loss history.
8. **Result includes** magnets (position, moment), data loss, fit %, RMS error in tesla, target RMS, iterations,
   restarts, seed, elapsed ms — enough to audit and reproduce.
9. **Apply to Sandbox** replaces the scene objects with the effective solved magnets (|m| ≥ 2 % of the largest,
   named `S1…`) and switches modes.

## Why

- For fixed positions the moment problem is linear: solving it exactly (variable projection) removes the worst
  scaling problem and turns a hard `6K` non-convex search into a `3K` position search with a well-scaled loss.
- Greedy placement with least-squares moments gives a strong start in milliseconds; small budgets are useful
  before any refinement runs.
- Normalised steepest descent with backtracking is monotone, needs no tuning per scene, streams naturally, and is
  trivial to seed and chunk.

## Amendments (2026-12-22, same day — evidence in docs/physics.md §5)

- **Adam dropped.** The first implementation refined all `6K` parameters with Adam. Measured outcome: from the
  greedy start Adam made no progress (loss never went below the initial value — one global step size cannot serve
  coordinates that differ by 3–4 orders of magnitude), and from random starts it crawled. Replaced by variable
  projection (item 5). The regulariser's `λ`, `m_ref` and the greedy step are unchanged.
- **ε lowered** from 5 mm to 2 mm after a sweep on a planted dipole: 98.8 % (5 mm) → 99.7 % (2 mm) fit, with no
  cost in speed.
- **Greedy damping added** (`1e-3 · mean(diag)`): without it, candidates whose field across the targets is nearly
  uniform were picked with 50–100 A·m² moments that cancel far away, which then stalled the refinement.
- **Bug caught by the finite-difference test**: the position gradient's residual used one magnet's field instead
  of the total field. Tests for `K > 1` failed; fixed. (Lesson kept in AGENTS.md rule 6: gradients are always
  checked against finite differences before anything else is tuned.)

## Consequences / known limits

- Local optima are a feature of the problem; the UI offers "Run again" (new seed) and the copy says "best effort".
- v0 solves dipoles only; coils, constraints, topology moves (add/drop) and volume targets are M2 items.
- A 100 % fit is a statement about the sampled targets, not proof that the field is right everywhere.
- Fixed `K`: the solver never exceeds the budget; near-zero-moment magnets may remain as unused slots and are
  filtered out when the result is applied.
- Uniform-field targets are fitted with large, far-away dipoles (the far-field limit of a uniform field). That is
  mathematically right but may surprise; the solution panel shows the moment magnitudes.
