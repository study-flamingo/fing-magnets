# ADR-0004 — Extended magnet bodies and the preset library

Date: 2026-12-22 · Status: accepted · Owner: Joel (asked for "magnet presets, to mimic common magnet types/models in
the real world" and "ability to save and load preconfigured magnets").

## Context

v0 modelled every permanent magnet as an ideal point dipole. That is honest and fast, but it cannot look like the
magnets people hold: a bar, a cube, a disc, a sphere. Near a real magnet a dipole is simply the wrong field, and a
dipole has no surface where field lines end. The same iteration asked for a library of realistic magnets and for
user-defined presets that persist.

## Decision

**1. Body models.** A magnet object carries a `shape`:

| shape | Physics | Notes |
| --- | --- | --- |
| `dipole` | ideal point dipole | unchanged v0 model; drawn as a bar sized by `|m|^(1/3)` |
| `sphere` | ideal point dipole | outside a uniformly magnetised sphere the field is *exactly* that of a dipole with `m = M·V`; `radius` drives the drawing and the far-field hint only |
| `cuboid` | uniform magnetisation, closed-form field | sides `[W_x, L_y, T_z]`; local +Y is the magnetisation axis |
| `cylinder` | uniform magnetisation along its axis, closed-form field | `radius`, `height`; discs and rods |

- `MagnetObject` gains `shape?`, `size?`, `radius?`, `height?`, `roll?`, `presetId?`. `moment` stays the single
  source of truth for strength **and** axis (local +Y); `roll` twists the body about that axis (so a bar's thin
  side can face a target plane).
- `compileSources` turns objects into `CuboidSource` / `CylinderSource` with an orthonormal `frame`
  (`src/sim/vec.ts: frameFromAxis`) and the polarisation `J = μ0·|m| / V` (tesla). Field cores take local-frame
  points and are rotated in/out. `sphere`/`dipole` compile to `DipoleSource`.
- **Closed forms are ports of the Magpylib core routines** (BSD-3-Clause, © Silicon Austria Labs / Magpylib
  developers): cuboid — surface-charge expression (Yang 1990; Engel-Herbert & Hesjedal 2005; Camacho 2013) with
  Cichon's bottom-quadrant symmetry mapping; cylinder — Derby, Am. J. Phys. 78, 229 (2010), evaluated with
  Bulirsch's `cel()` integral. Attribution: source headers + `docs/THIRD-PARTY.md`. Nothing else is taken from
  Magpylib (no Python, no runtime dependency).
- **Verification (`tests/sim/bodies.test.ts`):** cuboid vs six-face surface-charge quadrature (≤ 0.4 % at
  reference points, inside and outside, general polarisation directions); cylinder vs the analytic on-axis
  expression (< 1e-6) and vs a stack of 220 Biot–Savart rings (≤ 0.6 % off-axis and inside); both vs the
  far-field dipole limit; rotation equivariance; edge/corner points never return NaN (the singular rim is
  skipped, matching Magpylib's on-edge = 0 convention).
- **Forces stay dipole-approximate.** Every source contributes its equivalent moment at its centre
  (`sourceMoment`: `m`, `N I π R² n̂`, `J·V/μ0`), labelled "dipole approximation" in the inspector. A proper
  surface-integrated force on a body is a later refinement (needs a field gradient integrated over the volume).
- **Field lines:** seeds around a body sit on a sphere that encloses it (1.3 × bounding radius, at least the
  usual seed radius); lines stop when they enter the body (exact inside test in the local frame) instead of
  using a capture sphere.

**2. Built-in presets** (`src/model/presets.ts`) — nine magnets people actually buy, with representative
dimensions and mid-range remanence `Br`:

| id | magnet | body | material | `Br` (T) | `|m|` (A·m²) |
| --- | --- | --- | --- | --- | --- |
| `n42-bar-20` | bar 20×10×5 mm | cuboid | NdFeB N42 | 1.30 | 1.03 |
| `n42-bar-50` | bar 50×20×10 mm | cuboid | NdFeB N42 | 1.30 | 10.3 |
| `n42-cube-10` | cube 10 mm | cuboid | NdFeB N42 | 1.30 | 1.03 |
| `n42-disc-15x5` | disc Ø15×5 mm | cylinder | NdFeB N42 | 1.30 | 0.91 |
| `n52-disc-10x2` | disc Ø10×2 mm | cylinder | NdFeB N52 | 1.45 | 0.18 |
| `n35-rod-10x20` | rod Ø10×20 mm | cylinder | NdFeB N35 | 1.17 | 1.46 |
| `n42-sphere-20` | sphere Ø20 mm | sphere | NdFeB N42 | 1.30 | 4.33 |
| `ferrite-bar-50` | bar 50×20×10 mm | cuboid | ferrite Y30 | 0.40 | 3.18 |
| `ferrite-disc-20x5` | fridge disc Ø20×5 mm | cylinder | ferrite Y30 | 0.40 | 0.50 |

`|m| = (Br/μ0)·V` (fully saturated body). Real grades have a `Br` range and do not saturate perfectly; the UI
copy calls these representative values, not datasheet guarantees. Not modelled: diametral cylinder
magnetisation, ring magnets (could be a cylinder difference later), horseshoe shapes.

**3. User presets.** "Save as preset…" in the magnet inspector stores the body (shape, dimensions, `|m|`) plus a
name. Storage: `localStorage` key `fing-magnets.user-presets.v1`; export/import as
`{ format: 'fing-magnets-presets', version: 1, presets: [...] }` through a downloaded file / file picker.
`parseUserPresets` validates shape, dimensions (0.5 mm … 40 cm), moment (1e-9 … 1e4 A·m²), name length, caps the
list at 500 and throws a descriptive per-entry error; import merges by id. Saving a whole scene is *not* this
feature (still an M1/M2 item).

**4. UI.** Sandbox panel: "Presets" block with a grouped picker (NdFeB / Ferrite / Your presets), Add button,
summary line (material, Br, body label, `|m|`, `J`), note, delete for custom presets, Export / Import links.
Inspector: body editor (W/L/T mm for cuboids; diameter/height mm for cylinder/sphere; roll slider), polarisation
note (`J = μ0·M`, volume), "Save as preset…" inline form. List rows show the body label (`bar 20×10×5 mm · m 1.03
A·m²`). 3D meshes: two-tone halves (north red above, south blue below), rounded cuboids, stacked cylinders,
hemispheres — all oriented by `frameFromAxis(dir, roll)`.

## Alternatives considered

- **Bodies as clusters of dipoles** — easy to write, but slow, inaccurate near the surface, and it fabricates a
  physics model that is not the one stated. Rejected.
- **Cuboid only, no cylinder** — a disc is the most common magnet shape people own; Derby's axial formula is
  compact once `cel()` is ported. Included.
- **Diametral cylinder / ring / horseshoe closed forms** — more formulas (elliptic integrals with transposed
  polarisation, compound shapes); deferred until needed.
- **Presets as dipole-only strength shortcuts** — would make the picker a lie near the magnet. Rejected.

## Consequences

- Near-field pictures of bars, discs and spheres now show field lines leaving the pole faces and looping back —
  the point of the feature.
- Bodies are more expensive per field evaluation than a dipole (cuboid ≈ one 48-segment loop, cylinder ≈ four
  `cel()` calls); measured: field lines for a bar + disc 4 ms, slice 144² with a coil + bar + 2 dipoles 105 ms
  (node, 2026-12-22).
- The Design solver still optimises point dipoles; solved magnets are dipoles. A body saved as a preset reloads
  as a body, but the solver does not yet place bodies.
- A 50 mm bar is a quarter of the workspace: it can start with seeds inside? — no: seeds use the enclosing
  sphere; it can overlap other objects (no collision handling).
- `docs/physics.md` §2.3–2.4, §3, §4 and the tests are the reference for the formulas and their measured limits.
