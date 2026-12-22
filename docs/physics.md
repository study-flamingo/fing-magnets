# Physics notes

Magnetostatics by superposition of analytic sources. This file records the model, the formulas, the numerical
choices and the measured limits. Update it in the same change as any physics or numerical change
(AGENTS.md rule 9). Numbers marked *measured* were taken on 2026-12-22, Node 24.1 / Windows 11, or in the dev
browser build.

## 1. Units and conventions

| Quantity | Core (SI) | UI |
| --- | --- | --- |
| Length | metre | cm (positions), mm (coil radius) |
| Magnetic field `B` | tesla | auto-prefixed T / mT / µT / nT |
| Magnetic moment `m` | A·m² | A·m² |
| Current / turns | A / – | A / – |
| Force / torque | N / N·m | auto-prefixed (mN, µN, …) |
| Angles | radians | degrees |

- Right-handed, **Y up**, workspace half-extent `h = 0.2 m` (40 cm box centred on the origin).
- `m` points from **S to N**; the north pole is `+m`. A coil's axis is the loop normal by the right-hand rule
  for positive current.
- `C = μ0 / 4π = 1e-7 T·m/A`; `MU0 = 4π × 1e-7`.
- Display-only hints: N42 remanence `Br = 1.3 T`, magnetisation `M = Br/μ0 ≈ 1.03e6 A/m`; equivalent cube side
  `a = (|m|/M)^(1/3)`; bar handle length `clamp(4.2 a + 1 cm, 2.6 cm, 10.5 cm)`.

## 2. Sources

### 2.1 Point dipole (`kind: 'dipole'`)

```
B(r) = C [ 3 (m·r̂) r̂ − m ] / r³,     r = p − x
```

On-axis: `2C m / r³` along `+m`; equatorial: `−C m / r³`. Singular at `x` (skipped) — field lines stop at a
capture radius instead (0.05 h = 1 cm by default).

Validity: exact for an ideal point dipole at every distance. A real uniformly magnetised body of size `a` is
well approximated only for `r ≳ 3a` (leading multipole error `O((a/r)²)`). v0 treats every magnet as a dipole and
says so in the UI; analytic extended bodies are the M1 upgrade.

### 2.2 Current loop (`kind: 'loop'`)

A thin circular loop of radius `R`, `N` turns and current `I` is replaced by a circle of **48 straight segments**
carrying `N·I`, summed with the finite-segment Biot–Savart formula (Hanson & Hirshman 2002):

```
B_seg = (μ0 I / 4π) · (r1 × r2) · (|r1| + |r2|) / ( |r1| |r2| (|r1| |r2| + r1·r2) )
        r1 = p − a,  r2 = p − b        (segment a → b)
```

Degenerate points on the wire line are skipped. Equivalent dipole moment used for forces and display:
`m = N I π R² n̂`.

Discretisation error, 48 segments vs a 960-segment reference (`R = 30 mm`, *measured*):

| Point | Error |
| --- | --- |
| On axis, z = 0.5 R | 0.06 % |
| On axis, z = R | −0.07 % |
| On axis, z = 2 R | −0.20 % |
| On axis, z = 5 R | −0.27 % |
| Off-axis (ρ, z) = (0.5 R, 0), (0.9 R, 0.1 R), (2 R, 0), (2 R, R), (0.5 R, R) | 0.12 – 0.83 % |
| In the loop plane, 3 mm / 1 mm from the wire | 1.2 % / 3.1 % |

The far-field −0.27 % is the 48-gon's area deficit: `πR² · sin(2π/N)/(2π/N) ≈ πR² (1 − 0.29 %)`. Scaling the
segment current by the inverse factor would remove it; left as a documented ~0.3 % bias for now.

Validity: thin wire (no wire radius, no skin/proximity effect), quasi-static. Points on or inside the conductor
are meaningless.

### 2.3 Superposition

`B(p) = Σ_s B_s(p)` over all sources (`src/sim/field.ts`). Sources do not interact with their own field and do not
change each other: there is no induced magnetisation.

## 3. Forces, torques and energy (`src/sim/forces.ts`)

Force on dipole 1 from dipole 2, with `r` from 1 to 2:

```
F₁ = −(3C / r⁴) [ (m₁·r̂) m₂ + (m₂·r̂) m₁ + ( (m₁·m₂) − 5 (m₁·r̂)(m₂·r̂) ) r̂ ]
```

Sanity checks from the unit tests (`m₁ = m₂ = m x̂`, separation `r`):

| Configuration | Force on dipole 1 |
| --- | --- |
| Head-to-tail, parallel moments | `6 C m² / r⁴` toward dipole 2 |
| Side-by-side, parallel moments | `3 C m² / r⁴` away from dipole 2 |
| Head-to-tail, anti-parallel moments | `6 C m² / r⁴` away from dipole 2 |
| Side-by-side, anti-parallel moments | `3 C m² / r⁴` toward dipole 2 |

Torque `τ = m × B_ext` and orientation energy `U = −m·B_ext` use the exact external field (sum of other sources)
at the object's centre. A coil is represented by its equivalent dipole moment at its centre for both force and
torque — a far-field estimate, labelled "dipole approximation" in the inspector. Newton's third law holds for
dipole pairs (tested).

## 4. Field lines (`src/sim/fieldlines.ts`)

1. **Seeds.** Each active source gets `seedsPerSource` seeds on a sphere of radius
   `r0 = 0.15 h` (`max(0.15 h, 1.35 R)` for coils, so seeds sit outside the wire ring). A dipole's field lines obey
   `r = r_max sin²θ` around its axis, so a seed at polar angle `θ0` on the sphere belongs to a loop of outer radius
   `r_max = r0 / sin²θ0`. Seeds are placed at `sinθ0 = sqrt(r0 / r_max)` with `r_max` spaced linearly from
   `max(0.3 h, 2 r0)` to `1.2 h`, azimuth `k · golden angle` — the familiar nested-loop family, evenly filled,
   instead of a ball of tiny curls near the source. (Rejected first attempt: uniform Fibonacci sphere; almost all
   seeds landed on small loops of size ≈ `r0`.)
2. **Integration.** RK4 on the unit direction field: `dx/ds = ±B/|B|`, step
   `ds = clamp(0.22 · d_nearest, 0.006 h, 0.07 h)` where `d_nearest` is the distance to the closest source centre.
   Each seed is integrated forward (+B) and backward (−B); the backward half is reversed and joined, so every
   polyline runs along +B.
3. **Stops.** Leaves the `1.3 h` box; enters the capture sphere of radius `0.05 h` around a **dipole** centre
   (coils have none — lines pass through the loop's hole); arc length > `8 h`; `|B| < 1e-12 T`; 800 steps per
   direction.
4. **Rendering.** Line segments are coloured by `t = (log10|B| − P8) / (P98.5 − P8)` of the vertex magnitudes
   through the palette in `src/viewer/palette.ts`. Direction cones sit every 0.085 m of arc length.

Measured (14 seeds/source, two 0.8 A·m² dipoles 12 cm apart): **0.4 ms**, 28 polylines, 822 vertices in node.
One coil (R = 30 mm, 10 turns, 8 A, 12 seeds): **25.5 ms**, 2192 vertices — loop Biot–Savart dominates.

Note: lines converging on a point dipole fan into its centre (a dipole has no body). With the M1 closed-form bodies
the near region will look like a real magnet's surface.

## 5. Inverse solver (`src/sim/inverse.ts`, Design mode)

**Targets.** Weighted samples `{(p_i, b_i, w_i)}` (`w = 1` by default), on a plane in the UI, full 3D fields in
the math.

**Loss.** With `E = Σ w_i |b_i|²` and `r_ref` = weighted RMS distance of targets from their centroid (floored at
1 mm), `m_ref = |b|_rms r_ref³ / (2C)`:

```
L_data = Σ w_i |B(p_i) − b_i|² / E
L_reg  = λ · (1/K) Σ_k (|m_k| / m_ref)²          λ = 0.003
L      = L_data + L_reg
fit %  = 100 · (1 − √L_data)          rmsError = √(Σ w |B − b|² / Σw)
```

`fit %` is the residual on the sampled targets, nothing more.

**Working kernel.** The optimiser evaluates the dipole field with Plummer softening `s = |r|² + ε²`, `ε = 2 mm`
(5 mm was tried first: planted-dipole recovery stalled at 98.8 %; 2 mm reaches 99.7 %; 1.5 mm adds nothing).

**Step 1 — greedy matching-pursuit initialisation.** Add dipoles one at a time. For each of 72 seeded candidate
positions (¾ uniform in the box, ¼ jittered near random targets) build the 3×3 normal equations for the moment
and solve them with Levenberg damping `1e-3 · mean(diag)` plus `ridge = E λ / (K m_ref²)` on the diagonal
(relative damping stops far-away candidates from being chosen with absurd cancelling moments). Keep the candidate
with the largest `m·d`, subtract its field from the residual, repeat up to `K`.

**Step 2 — variable-projection refinement.** For fixed positions the moments are a linear least-squares problem,
so they are solved exactly at every step: a `3K × 3K` normal matrix `A = Σ_i w_i J_iᵀ J_i + ridge·I`
(`J_i = ∂B/∂m` per magnet, 3×3, softened) solved by Gaussian elimination with partial pivoting. Only the `3K`
positions remain as search variables. With `g_i = 2 w_i (B_i − b_i)` and `m` at the solved optimum:

```
∂L/∂x_k = −(C / E) Σ_i [ 3(r·g) m_k + 3(m·g) r + 3(m·r_k) g − 15 (m·r_k)(r·g) r / s ] s^(−5/2)
```

(Envelope theorem: `∂L/∂m = 0` at the moment solution, also after the regulariser, which is folded into `ridge`.)
Positions move by normalised steepest descent `x ← clamp(x − α h ĝ, ±0.94 h)` with backtracking: accept if the
loss drops by more than `1e-12 · max(1, L)`, grow `α ← min(0.2, 1.25 α)`; otherwise `α ← 0.4 α`, up to 10
retries per iteration. A restart ends when no step is accepted (stall) or after 500 iterations.
The gradient is verified against central finite differences of the full projected loss (positions perturbed,
moments re-solved) to < 2e-3 relative.

*Why not Adam?* ADR-0003 originally proposed Adam on all `6K` parameters. It was implemented and measured: from a
greedy start it made no progress at all (per-coordinate normalised steps of one global size are badly scaled when
positions live at 10⁻² m and moments at 10⁰–10² A·m²), and from a random start it crawled. Solving the linear block
exactly removes the conditioning problem and made the solver both simpler and much better.

**Step 3 — restarts.** `restarts = 2` by default; restart `r` uses `mulberry32(seed + r·0x9e3779b9)` for its
candidate samples, so each restart starts the greedy phase differently. The best exact loss wins. Same inputs +
seed → identical output (tested).

**Reporting.** `evaluateMagnets` computes exact (unsoftened) metrics. Result fields: `dataLoss`, `fit`,
`rmsErrorT`, `rmsTargetT`, `loss`, `magnets`, `iterations`, `restarts`, `seed`, `ms`.

**Measured accuracy** (unit tests + browser runs):

| Case | Result |
| --- | --- |
| Planted dipole (pos (4, 6, −2) cm, m (0.5, 0.8, −0.3) A·m²), budget 1, 2×400 iters | fit 99.7 %, position within 8 mm, moment within 0.05 A·m² |
| Planted dipole, budget 3, 300 iters | fit 99.7 %, 3 magnets stay inside ±0.94 h |
| "Dipole" pattern (25 samples, template dipole 0.8 A·m²), budget 6, 2×500 iters | fit 99.8 %, 2 active magnets, 369 ms in the browser (dev build) |
| Uniform 2 mT field on the XZ plane (25 samples), budget 6, 2×500 iters | fit 80 – 82 %, 6 magnets of 50–65 A·m² at the workspace corners, 202 ms in the browser |
| Uniform 2 mT field, 96 samples, budget 6, 2 restarts × 500 iters, seed 11 | 97 ms in node, fit 80.4 %, rms 0.392 mT |

The uniform-field result is physically sensible: only distant dipoles produce a nearly uniform field over a
region, so the solver spends large moments at the corners of the box.

## 6. What is not modelled

- Soft ferromagnetic materials (iron, steel): no induced magnetisation, no attraction to iron, no shielding.
- Extended magnet shapes: sphere / cuboid / cylinder closed forms are M1 (see ADR-0002); v0 magnets are dipoles.
- Time dependence, induction, eddy currents, radiation.
- Finite wire radius, insulation, skin and proximity effects.
- Non-uniform magnetisation, demagnetisation, temperature.
- Dynamics: forces and torques are reported; objects never move on their own.

## 7. Performance summary (measured 2026-12-22)

| Path | Measured | Budget |
| --- | --- | --- |
| Field lines, default 2-magnet scene, 14 seeds/source | 0.4 ms (node), 28 polylines, 822 vertices | ≤ 150 ms |
| Field lines, one coil (R = 30 mm, 12 seeds) | 25.5 ms (node) | ≤ 150 ms |
| Solver, 6 magnets, 96 targets, 2 restarts × 500 iters | 97 ms (node), 80.4 % fit | ≤ 1.5 s |
| Solver, 25 targets, browser worker incl. greedy + messaging | 202 – 369 ms wall | ≤ 1.5 s |
| Probe `fieldAt` with 2 dipoles + 1 coil (48 segments) | 2.7 µs per point | < 1 ms |
| Production bundle | 906 kB raw / 242 kB gzip JS, 15 kB CSS, 13 kB worker | ≤ 700 kB gzip |
