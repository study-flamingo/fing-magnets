# Physics notes

Magnetostatics by superposition of analytic sources. This file records the model, the formulas, the numerical
choices and the measured limits. Update it in the same change as any physics or numerical change
(AGENTS.md rule 9). Numbers marked *measured* were taken on 2026-12-22, Node 24.1 / Windows 11, or in the dev
browser build. Sources: point dipole, thin current loop, uniformly magnetised sphere, cuboid and axial cylinder
(§2); slice sampling and streamlines (§6).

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

### 2.3 Uniformly magnetised sphere (`shape: 'sphere'`)

For a sphere with uniform magnetisation `M`, the exterior field is **exactly** the dipole field with
`m = M · (4/3)πR³` at the centre (shell theorem for the 1/r² kernel). There is therefore no separate formula: a
sphere compiles to a `dipole` source with the same moment, and `radius` only affects the drawing, the seed
sphere of field lines and the "as large as the dipole far-field assumption allows" intuition. Inside the sphere
the dipole model is wrong (`B = μ0(2/3)M` uniform), which is not visible because field lines stop at the surface.

### 2.4 Cuboid / bar / cube magnet (`kind: 'cuboid'`)

Local frame: sides `sx × sy × sz` along local X, Y, Z, centre at the origin, uniform polarisation
`J = μ0·M = μ0·m / V` along local +Y (tesla). The field is the magnetic surface-charge solution in closed form
(ported from Magpylib's `magnet_cuboid_Bfield`, BSD-3-Clause):

- charge sheets of density `σ = ±J/μ0` on the two faces normal to Y (the code evaluates the general
  three-component polarisation formula, specialised to `J = (0, J, 0)` when compiling an object);
- each face contributes `atan2` terms (the `ff1*` group) and difference-of-logarithms terms (`ff2*`) built from
  the eight corner distances `mmm, pmp, pmm, mmp, mpm, ppp, ppm, mpp`, with the signed-square-root identity
  `sqrt(q² + t²) + q = t² / (sqrt(q² + t²) − q)` for `q < 0` to avoid cancellation;
- observers are mirrored into the bottom quadrant (`x ≤ 0, y ≤ 0, z ≤ 0`) and the sign table of Cichon
  (IEEE Sensors J. 19, 2509, 2019) restores the field components; this avoids indeterminate `log(0)` forms along
  edge extensions;
- the result is `B` (not `H`) everywhere, including inside the body (where `B = μ0 H + J`).

Singularities: edges and corners are measure-zero; those points return no contribution (Magpylib's on-edge = 0
convention) and never NaN. A face point returns the principal value of the surface integral.

Verification (*measured*, `tests/sim/bodies.test.ts`, cuboid 20×10×5 mm):

| Check | Result |
| --- | --- |
| vs six-face surface-charge quadrature (56² cells/face), 7 points incl. inside and 0.5 mm above a pole, J = 1.3 T | ≤ 0.4 % |
| same, general polarisation directions (x, z, mixed) at 3 points each | ≤ 0.4 % |
| far field at 33 cm vs dipole with `m = J·V/μ0` | ≤ 0.4 % (≈ 0.1 % measured) |
| edges / corners | finite (zero contribution), no NaN |

Validity: uniform magnetisation only (no demagnetisation, no coatings); the leading finite-size correction far
away is `O((a/r)²)`.

### 2.5 Axially magnetised cylinder / disc / rod (`kind: 'cylinder'`)

Local frame: radius `R`, height `L`, axis = local +Y = magnetisation, polarisation `J` (tesla). Equivalent to an
ideal solenoid: surface current `K = M × n̂` on the side wall. Closed form for the axial case, ported from
Magpylib's `magnet_cylinder_axial_Bfield`, which follows Derby, *Am. J. Phys.* 78, 229 (2010):

```
z0 = (L/2)/R,  r = ρ/R,  z = y/R          (dimensionless; ρ = √(x²+z²) in the local frame)
zph = z + z0, zmh = z − z0,  dpr = 1 + r,  dmr = 1 − r
sq1 = √(zph² + dpr²),  sq0 = √(zmh² + dpr²)
k1 = √((zph² + dmr²)/(zph² + dpr²)),  k0 = √((zmh² + dmr²)/(zmh² + dpr²)),  γ = dmr / dpr

B_ρ = J/π · ( cel(k1, 1, 1, −1)/sq1 − cel(k0, 1, 1, −1)/sq0 )
B_y = J/π · (1/dpr) · ( zph·cel(k1, γ², 1, γ)/sq1 − zmh·cel(k0, γ², 1, γ)/sq0 )
```

`cel(kc, p, c, s)` is Bulirsch's complete elliptic integral (Numer. Math. 13, 305, 1969), computed by the
duplication algorithm (≤ 64 iterations, relative tolerance 1e-8). On the axis (`ρ → 0`) the radial component is
zero and the field is the analytic `B_y = J/2 · [ (z+z0)/√((z+z0)²+1) − (z−z0)/√((z−z0)²+1) ]`. The rim
(`ρ = R`, `y = ±L/2`) is singular and skipped; hull and face points are finite.

Verification (*measured*, `tests/sim/bodies.test.ts`, R = 8 mm, L = 10 mm, J = 1.3 T):

| Check | Result |
| --- | --- |
| on-axis closed form vs analytic expression, 7 points from y = −40 mm to 90 mm | < 1e-6 relative |
| off-axis vs reference: 220 current rings × 160 Biot–Savart segments, 8 points incl. inside the body | ≤ 0.6 % |
| far field at 37 cm vs dipole `m = J·πR²L/μ0` | ≤ 0.3 % (≈ 0.02 % measured) |
| hull / face points | finite; rim skipped |

Validity: **axial** magnetisation only. Diametral (side-pole) cylinder magnetisation, rings and horseshoes are not
modelled (ring = difference of two cylinders is a possible cheap extension). The ideal-solenoid equivalence
ignores the end-face current closure at atomic scale — exact for the continuum model.

### 2.6 Superposition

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
at the object's centre. Every source is represented by its **equivalent dipole moment at its centre** for the
pair force and the torque — `m` for dipoles, `N I π R² n̂` for coils, `J·V/μ0` for magnetised bodies — a
far-field estimate for everything except point dipoles, labelled "dipole approximation" in the inspector. Newton's
third law holds pairwise by construction (tested for body pairs).

## 4. Field lines (`src/sim/fieldlines.ts`)

1. **Seeds.** Each active source gets `seedsPerSource` seeds on a sphere of radius
   `r0 = 0.15 h` — `max(0.15 h, 1.35 R)` for coils (outside the wire ring), `max(0.15 h, 1.3 × body bounding radius)`
   for cuboids and cylinders (the sphere encloses the body, so no seed ever starts inside material). A dipole's field lines obey
   `r = r_max sin²θ` around its axis, so a seed at polar angle `θ0` on the sphere belongs to a loop of outer radius
   `r_max = r0 / sin²θ0`. Seeds are placed at `sinθ0 = sqrt(r0 / r_max)` with `r_max` spaced linearly from
   `max(0.3 h, 2 r0)` to `1.2 h`, azimuth `k · golden angle` — the familiar nested-loop family, evenly filled,
   instead of a ball of tiny curls near the source. (Rejected first attempt: uniform Fibonacci sphere; almost all
   seeds landed on small loops of size ≈ `r0`.)
2. **Integration.** RK4 on the unit direction field: `dx/ds = ±B/|B|`, step
   `ds = clamp(0.22 · d_nearest, 0.006 h, 0.07 h)` where `d_nearest` is the distance to the closest source centre.
   Each seed is integrated forward (+B) and backward (−B); the backward half is reversed and joined, so every
   polyline runs along +B.
3. **Stops.** Leaves the `1.3 h` box; enters the capture sphere of radius `0.05 h` around a **dipole** centre;
   enters the body of a **cuboid / cylinder** (exact inside test in the body frame, so lines end on the pole faces
   and never draw through material); coils have no capture (lines pass through the loop's hole); arc length > `8 h`;
   `|B| < 1e-12 T`; 800 steps per direction.
4. **Rendering.** Line segments are coloured by `t = (log10|B| − P8) / (P98.5 − P8)` of the vertex magnitudes
   through the palette in `src/viewer/palette.ts`. Direction cones sit every 0.085 m of arc length.

Measured (14 seeds/source, two 0.8 A·m² dipoles 12 cm apart): **0.4–1.1 ms**, 28 polylines, 822 vertices in node.
One coil (R = 30 mm, 10 turns, 8 A, 12 seeds): **25–41 ms**, 2192 vertices — loop Biot–Savart dominates. A 20×10×5 mm
bar + a Ø15×5 mm disc (12 seeds each): **4.0 ms**, 889 vertices.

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

## 6. Slice view (`src/sim/slice.ts`)

- Plane: normal along X, Y or Z at `offset ∈ [−h, h]`; basis `e1 × e2 = normal` (X: `e1 = −Z, e2 = +Y`; Y:
  `e1 = +X, e2 = −Z`; Z: `e1 = +X, e2 = +Y`). Grid 144² samples of `|B|` over `[−h, h]²`, row 0 = `v = +h`.
- Colour range: 3rd–99.5th percentile of `log10|B|`; `RGB = ramp(t)`, `alpha = 0.30 + 0.70 t`
  (`src/model/colormap.ts`, shared with the 3D field lines).
- Streamlines: in-plane field `f = (B·e1, B·e2)`, RK4 on the unit in-plane direction, `ds = 0.55 · cell`,
  ≤ `2.4 h` long, 25 jittered seeds, both directions, stopped at the window edge, where `|f| → 0`, and at a
  capture radius `0.04 h` around point-dipole centres (needed: segments crossing a singularity zigzag — tangent
  agreement 73 % → 100 % of 1487 segments after the capture stop). On non-symmetry planes the lines are the
  projection of B onto the plane, not 3D field lines.
- Determinism: same sources + plane → identical magnitudes, range and streamlines (tested).
- Measured (node, 2026-12-22): 144² + streamlines, 2 dipoles + 48-segment coil + cuboid: **105 ms**, 25 streamlines
  (one per seed).

## 7. What is not modelled

- Soft ferromagnetic materials (iron, steel): no induced magnetisation, no attraction to iron, no shielding.
- Extended magnet shapes are implemented for sphere / cuboid / axial cylinder (§2.3–2.5) with uniform
  magnetisation; diametral cylinder magnetisation, rings, horseshoes and soft materials are not.
- Time dependence, induction, eddy currents, radiation.
- Finite wire radius, insulation, skin and proximity effects.
- Non-uniform magnetisation, demagnetisation, temperature.
- Dynamics: forces and torques are reported; objects never move on their own.

## 8. Performance summary (measured 2026-12-22)

| Path | Measured | Budget |
| --- | --- | --- |
| Field lines, default 2-magnet scene, 14 seeds/source | 0.4–1.1 ms (node), 28 polylines, 822 vertices | ≤ 150 ms |
| Field lines, one coil (R = 30 mm, 12 seeds) | 25–41 ms (node) | ≤ 150 ms |
| Field lines, bar 20×10×5 mm + disc Ø15×5 mm, 12 seeds each | 4.0 ms (node), 889 vertices | ≤ 150 ms |
| Slice 144² + 25 streamlines, 2 dipoles + coil + cuboid | 105 ms (node) | worker job, debounced 120 ms |
| Solver, 6 magnets, 96 targets, 2 restarts × 500 iters | 112 ms (node), 80.4 % fit | ≤ 1.5 s |
| Solver, 25 targets, browser worker incl. greedy + messaging | 202 – 369 ms wall (v0); 786 ms in a slower run | ≤ 1.5 s |
| Probe `fieldAt` with 2 dipoles + 1 coil (48 segments) | 2.6 µs per point | < 1 ms |
| Production bundle | 934 kB raw / 251 kB gzip JS, 19 kB CSS (4.8 kB gzip), 21 kB worker | ≤ 700 kB gzip JS |
