# Third-party software, licenses and references

Updated 2026-12-22. Keep in sync when a dependency is added or code is ported (AGENTS.md hard rule 7).

## Runtime dependencies

| Package | Version | License | Used for |
| --- | --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) (`three/addons/*`: OrbitControls, TransformControls, LineSegments2, RoundedBoxGeometry) | 0.188.0 | MIT | WebGL2 scene, controls, fat lines, instancing |
| [react](https://github.com/facebook/react) / react-dom | 19.3.1 | MIT | 2D UI chrome |
| [zustand](https://github.com/pmndrs/zustand) | 5.1.1 | MIT | Application store |

## Development dependencies

| Package | Version | License | Used for |
| --- | --- | --- | --- |
| [vite](https://github.com/vitejs/vite) | 8.4.5 | MIT | Dev server and build |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | 6.4.0 | MIT | React fast refresh / JSX transform |
| [typescript](https://github.com/microsoft/TypeScript) | 7.1.2 (native compiler) | Apache-2.0 | Type checking |
| [vitest](https://github.com/vitest-dev/vitest) | 5.1.2 | MIT | Unit tests, performance guards |
| [@types/three](https://github.com/DefinitelyTyped/DefinitelyTyped) | 0.188.0 | MIT | Three.js types |
| @types/react 19.3.4, @types/react-dom | 19 | MIT | React types |
| @types/node | 24.19.5 | MIT | Node APIs in tests (fs, path) |

No npm package from the list above is vendored; they are consumed through npm. Two field routines in
`src/sim/field.ts` are **ports of Magpylib code** (see below). CDN scripts, external fonts, analytics and remote
assets are prohibited (AGENTS.md rule 7).

## Ported code (attribution + license)

| Source | License | What was ported | Where |
| --- | --- | --- | --- |
| [Magpylib](https://github.com/magpylib/magpylib) — `src/magpylib/_src/fields/field_BH_cuboid.py`, `field_BH_cylinder.py` (axial function only), `special_cel.py`; © 2022 Silicon Austria Labs, Magpylib developers | BSD-3-Clause | scalar TypeScript ports of `magnet_cuboid_Bfield`, `magnet_cylinder_axial_Bfield` and `_cel` (Bulirsch) | `src/sim/field.ts`: `bulirschCel`, `cylinderFieldLocal`, `cuboidFieldLocal` (attribution header on each block; reference tests in `tests/sim/bodies.test.ts`) |

BSD-3-Clause requires keeping the copyright notice and license text with redistributed source; the header in
`src/sim/field.ts` cites the origin and license, and the full Magpylib license text is available at
<https://github.com/magpylib/magpylib/blob/main/LICENSE>. No other Magpylib code (Python, object model, tests) is
used.

## Container base images

| Image | Used for | License |
| --- | --- | --- |
| `node:24-alpine` (Docker Official Image) | **build stage only** — not present in the runtime image | Node.js MIT; Alpine Linux and its bundled packages under their own OSS licenses |
| `nginxinc/nginx-unprivileged:stable-alpine` | runtime: nginx 1.30 serving `dist/` on :8080 as a non-root user | nginx BSD-2-Clause; the unprivileged image definitions Apache-2.0; Alpine base as above |

Both are pulled at image build time only; the running container makes no outbound network calls.

## References used for formulas and methods

- **Magpylib** — closed-form fields for uniformly magnetised cuboids, cylinders, spheres, loops, polylines and
  triangles, plus its published validation work.
- **Cuboid field**: Yang, *Supercond. Sci. Technol.* 3(12):591 (1990); Engel-Herbert & Hesjedal, *J. Appl. Phys.*
  97(7):074504 (2005); Camacho, *Rev. Mex. Fís. E* 59 (2013) 8–17; bottom-quadrant symmetry mapping from Cichon,
  *IEEE Sensors J.* 19(7):2509 (2019).
- **Cylinder field**: Derby, "Cylindrical magnets and ideal solenoids", *Am. J. Phys.* 78(3):229–235 (2010).
- **Elliptic integral**: Bulirsch, "Numerical calculation of elliptic integrals and elliptic functions. III",
  *Numer. Math.* 13:305–315 (1969); `cel()` definition per DLMF §19.2.
- **Textbook magnetostatics**: dipole field and dipole–dipole force (e.g. Furlani, *Permanent Magnet and
  Electromechanical Devices*; Jackson, *Classical Electrodynamics*); finite-segment Biot–Savart (Hanson & Hirshman,
  "Compact expressions for the Biot–Savart fields of a filamentary segment", *Phys. Plasmas* 9, 4410 (2002)).
- **Numerical methods**: RK4 integration (any standard text); matching pursuit (Mallat & Zhang, 1993); Bulirsch
  `cel` duplication; mulberry32 seeded PRNG (public domain algorithm). Adam (Kingma & Ba, 2014) was tried and
  dropped (ADR-0003 amendments).
- **Preset data**: remanence values (N42 ≈ 1.30 T, N52 ≈ 1.45 T, N35 ≈ 1.17 T, ferrite Y30 ≈ 0.40 T) are typical
  mid-range figures from magnet vendor catalogue tables; they are representative, not qualified datasheet values.
