# Prior art — similar tools and the gap

Survey date: 2026-12-22. Method: web search plus reading the pages' own titles/descriptions (not a hands-on trial
of each tool). Not exhaustive; the point is to know what Sandbox is up against and where Design fits. Revisit when
Design mode ships and before any public launch.

## Forward-mode simulators (field from given objects)

| Tool | What it is | Model / limits | Our read |
| --- | --- | --- | --- |
| [PhET — Magnets and Electromagnets](https://phet.colorado.edu/en/simulations/magnets-and-electromagnets) | Classroom sim: bar magnet + compass, electromagnet with coil/battery | 2D, teaching-level, field-line drawing | The canonical teaching sim. Forward only, 2D, not a design tool |
| [Falstad applets](https://www.falstad.com/mathphysics.html) (magnets, currents) | 2D field-line and current sims | 2D, applet-style UI | Great physics, dated UX |
| [FEMM](https://www.femm.info/) | Free 2D finite-element magnetics / electrostatics / heat, Windows | FEM, 2D, desktop | Accuracy reference for 2D; not 3D, not interactive design |
| [Magnetism 3D Lab](https://electromagnetism3d.com/) | Browser "electromagnetic field lab": wires, solenoids, magnets; 2D and 3D views; classroom focus | Web, forward mode | Closest browser competitor for Sandbox. Forward only — no target-field design |
| [Magnet Simulator (bionichaos)](https://bionichaos.com/magnets/) | Browser 2D bar magnets: drag, flip, field lines, attraction/repulsion/torque, scenarios | Web, 2D, forward | Strong interaction polish on forces; still forward, 2D |
| [ScienceTinker 3D Magnetic Field Simulator](https://sciencetinker.com/magnetic-field-simulator/) | Browser 3D: bar magnets, wire, solenoid, iron filings, compasses, 2D map, probe | Web, forward | Another forward 3D toy; validates the table-stakes feature list (lines, filings, probe) |
| [Magpylib](https://github.com/magpylib/magpylib) (Python) | Library of closed-form magnetostatic fields: dipoles, spheres, cuboids, cylinders, loops, polylines, triangles; plotting helpers | Scripting only (no GUI), BSD-3-Clause | Reference implementation for our M1 extended-body formulas |
| COMSOL / Ansys Maxwell / Opera | Commercial multiphysics / magnetostatic FEM suites with optimisation add-ons | Desktop, heavy, expensive | The "real" answer for engineering; not instant, not browser |
| Elmer FEM, GetDP, Radia | Open scientific FEM/BEM codes for magnet design | Script/desktop, expert tools | Out of scope; confirms inverse magnet design is a research topic |

## Inverse design (field → objects)

| Work | What it does | Our read |
| --- | --- | --- |
| "Target-field design of surface permanent magnets", *Phys. Rev. Applied* 22, 034015 (2024) | Analytic design of permanent magnets with magnetisation bound to a surface, from a target field | Offline, specialised formulation; strong evidence that field-first design is a wanted workflow |
| Topology optimisation of magnonic devices (*npj Spintronics*-family, 2025) | Level-set + adjoint topology optimisation for micromagnetics | Research; not interactive |
| "Inverse Design of Magnetic Fields using Deep Learning" (IEEE Trans. Magn., 2021) | Neural network maps target fields to permanent-magnet structures | Needs training data and offline inference; not reproducible in a static tool |
| FEM suites' optimisation modules | Parameter sweeps / optimisation over geometry in COMSOL, Maxwell, etc. | Professional, slow, desktop |

**The gap we are aiming at:** no browser tool found in this survey lets you *define a desired field interactively in
3D* (draw vectors or pick a pattern), choose a magnet budget, and get a placed configuration with streamed
progress and an honest residual — in the same scene where you can then explore the result with field lines and a
probe. Forward-mode visualizers are table stakes; Design mode plus a clean, modern 3D Sandbox is the bet.

Notes for later studies (M2/M3): Magpylib's validation paper and docs for extended-body accuracy tests; Radia for
BEM/FEM hybrid ideas if soft materials ever enter scope.
