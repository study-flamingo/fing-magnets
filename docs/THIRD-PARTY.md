# Third-party software, licenses and references

Updated 2026-12-22. Keep in sync when a dependency is added or code is ported (AGENTS.md hard rule 7).

## Runtime dependencies

| Package | Version | License | Used for |
| --- | --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) | ~0.188 | MIT | WebGL2 scene, controls, lines, instancing |
| [react](https://github.com/facebook/react) / react-dom | ^19.3 | MIT | 2D UI chrome |
| [zustand](https://github.com/pmndrs/zustand) | ^5.1 | MIT | Application store |

## Development dependencies

| Package | Version | License | Used for |
| --- | --- | --- | --- |
| [vite](https://github.com/vitejs/vite) | ^8.4 | MIT | Dev server and build |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | ^6.4 | MIT | React fast refresh / JSX transform |
| [typescript](https://github.com/microsoft/TypeScript) | ^7.1 | Apache-2.0 | Type checking |
| [vitest](https://github.com/vitest-dev/vitest) | ^5.1 | MIT | Unit tests |
| [@types/three](https://github.com/DefinitelyTyped/DefinitelyTyped) | ~0.188 | MIT | Three.js types |
| @types/react, @types/react-dom | ^19 | MIT | React types |

No runtime code from third parties is vendored in `src/` at v0. CDN scripts, external fonts, analytics and remote
assets are prohibited (AGENTS.md rule 7).

## References used for formulas (not copied code)

- **Magpylib** (Silicon Austria Labs, BSD-3-Clause) — closed-form fields for uniformly magnetised cuboids, cylinders,
  spheres, loops, polylines and triangles, plus its published validation work. M1 will port the cuboid / cylinder /
  sphere formulas with attribution headers in the ported files.
- **Textbook magnetostatics**: dipole field and dipole–dipole force (e.g. Furlani, *Permanent Magnet and
  Electromechanical Devices*; Jackson, *Classical Electrodynamics*); finite-segment Biot–Savart (Hanson & Hirshman,
  "Compact expressions for the Biot–Savart fields of a filamentary segment", *Phys. Plasmas* 9, 4410 (2002)).
- **Numerical methods**: RK4 integration (any standard text); Adam (Kingma & Ba, 2014); matching pursuit (Mallat &
  Zhang, 1993); mulberry32 seeded PRNG (public domain algorithm).
