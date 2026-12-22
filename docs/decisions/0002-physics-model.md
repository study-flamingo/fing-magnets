# ADR-0002 — Physics model: magnetostatic superposition of analytic sources, SI core

Date: 2026-12-22 · Status: accepted (v0); extended bodies scheduled for M1 · Owner: Joel (scope), implemented at
initialization.

## Context

The studio needs a field that is physically right, computed fast enough to feel live in the browser, and
differentiable for the Design solver. Candidate approaches:

- **Full-wave / FEM / BEM** (COMSOL, Maxwell, FEMM, Elmer, Radia). Accurate for arbitrary geometry and soft
  materials, but needs meshing/assembly, runs in seconds to minutes, and is far beyond a static browser tool.
- **Analytic closed forms for uniform magnets and thin currents** (Magpylib and the literature behind it). Exact
  within the model assumptions (uniform magnetisation, thin wires), microseconds per evaluation, trivially
  superposable, and simple enough to differentiate analytically.
- **Point dipoles only.** Cheapest, exact far field, wrong near field, but ideal for the inverse solver's inner
  loop and for fast forces.

## Decision

1. **Magnetostatics, superposition of analytic sources.** `B(p) = Σ B_s(p)`; sources do not interact with their own
   field. No time dependence, no radiation, no displacement current.
2. **SI in the core**: metres, tesla, amperes, A·m² magnetic moment, radians, newtons, N·m. Conversion lives only in
   `src/model/units.ts`; state never stores display units.
3. **v0 sources:**
   - `dipole` — point dipole, `B = C (3(m·r̂)r̂ − m)/r³`, `C = μ0/4π`.
   - `loop` — circular loop with `turns` and `current`, field by summing the finite-segment Biot–Savart formula over
     48 straight segments; dipole moment for forces/display `m = N I π R² n̂` with `n̂` the right-hand-rule axis.
4. **v0 forces and torques** use the dipole–dipole pair formula (`F = −(3C/r⁴)[(m₁·r̂)m₂ + (m₂·r̂)m₁ + (m₁·m₂ −
   5(m₁·r̂)(m₂·r̂))r̂]`, `r̂` from 1 to 2) and `τ = m × B_ext`; a coil is treated as a dipole at its centre for
   force purposes. The UI labels forces as dipole-approximation.
5. **Field lines** integrate the combined field with RK4 on the unit direction field, seeded on Fibonacci spheres
   around each source and stopped at a capture radius around any source centre, the workspace margin, or a step
   cap. A point dipole's "magnet body" is a visual handle whose length scales as `|m|^(1/3)`.
6. **No soft ferromagnets in v0.** A linear permeability body is a boundary-value problem; the cheap induced-dipole
   picture is only qualitative. This is an open question for Joel (PLAN.md §10).
7. **M1 extension**: port the closed-form fields for uniformly magnetised **sphere, cuboid, cylinder** from
   Magpylib's published formulas (BSD-3-Clause, Silicon Austria Labs) with attribution headers, `docs/THIRD-PARTY.md`
   entries and tests against Magpylib-generated reference numbers. Keep behind the same `Source` union.
8. **Solver-only softening**: the inverse solver evaluates a Plummer-softened dipole (`r² → r² + ε²`) so gradients
   stay finite; the forward field, final metrics and displayed scene always use the exact (unsoftened) field.

## Why

- Uniform-magnet closed forms are exact under the model's assumptions, so "labeled approximations" stay honest:
  dipole far field vs. exact-body closed form vs. segmented current — each source type says which one it is.
- Everything is superposable and analytically differentiable, which is what makes the inverse solver interactive.
- SI everywhere removes the classic unit bug class; the UI can show cm/mT without any physics code knowing about it.

## Consequences

- Point-dipole near fields are visibly wrong for real bars; the UI model badge and `docs/physics.md` must say so,
  and M1 analytic bodies are the fix, not a tweak.
- Biot–Savart discretisation error is small (< 1% with 48 segments in tested regions) but grows for points near
  the wire; a point on a wire is singular, so the probe clamps or skips (documented in `docs/physics.md`).
- Force readouts for coils are dipole estimates, labelled as such; exact coil–dipole force is an M2+ item.
- Attractive extension without new physics: representing any magnet as a cloud of dipoles in its volume gives
  arbitrary shapes, at `O(n_dipoles · n_eval)` cost.
