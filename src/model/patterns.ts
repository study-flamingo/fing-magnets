import { fieldAt } from '../sim/field';
import type { TargetSample } from '../sim/inverse';
import type { DipoleSource } from '../sim/sources';
import { cross, normalize } from '../sim/vec';
import type { Vec3 } from '../sim/vec';

export type PatternKind = 'uniform' | 'dipole' | 'radial' | 'vortex';
export type TargetPlane = 'xz' | 'xy' | 'yz';

export const TARGET_PLANES: readonly { id: TargetPlane; label: string }[] = [
  { id: 'xz', label: 'XZ' },
  { id: 'xy', label: 'XY' },
  { id: 'yz', label: 'YZ' },
];

/** Pattern field magnitude (T) used for uniform / radial / vortex templates. */
export const PATTERN_FIELD = 0.002;
/** Moment (A·m²) of the template dipole used by the "Dipole" pattern. */
export const PATTERN_DIPOLE_MOMENT = 0.8;

/** In-plane basis (u, v) and outward normal for a target plane through the origin. */
export function planeBasis(plane: TargetPlane): { u: Vec3; v: Vec3; normal: Vec3 } {
  switch (plane) {
    case 'xz':
      return { u: [1, 0, 0], v: [0, 0, 1], normal: [0, 1, 0] };
    case 'xy':
      return { u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, 1] };
    case 'yz':
      return { u: [0, 1, 0], v: [0, 0, 1], normal: [1, 0, 0] };
  }
}

/**
 * One-click target patterns on a plane: a 5×5 grid spanning ±0.62 · halfExtent.
 * - uniform: every sample points along +X with magnitude PATTERN_FIELD
 * - dipole: the field of a dipole at the origin along +Y (samples near the origin skipped)
 * - radial: pointing away from the centre in the plane
 * - vortex: circulating around the plane normal (right-handed about `normal`)
 */
export function makePattern(kind: PatternKind, plane: TargetPlane, halfExtent: number): TargetSample[] {
  const { u, v, normal } = planeBasis(plane);
  const grid = 5;
  const extent = 0.62 * halfExtent;
  const out: TargetSample[] = [];

  const dipoleSource: DipoleSource = {
    kind: 'dipole',
    id: 'pattern',
    position: [0, 0, 0],
    moment: [0, PATTERN_DIPOLE_MOMENT, 0],
  };

  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const a = -extent + (2 * extent * i) / (grid - 1);
      const b = -extent + (2 * extent * j) / (grid - 1);
      const position: Vec3 = [a * u[0] + b * v[0], a * u[1] + b * v[1], a * u[2] + b * v[2]];
      const r = Math.hypot(a, b);
      let vector: Vec3;
      switch (kind) {
        case 'uniform':
          vector = [PATTERN_FIELD, 0, 0];
          break;
        case 'dipole': {
          if (r < 0.3 * halfExtent) continue;
          vector = fieldAt([dipoleSource], position);
          break;
        }
        case 'radial': {
          if (r < 0.12 * halfExtent) continue;
          const dir = normalize([a * u[0] + b * v[0], a * u[1] + b * v[1], a * u[2] + b * v[2]]);
          vector = [dir[0] * PATTERN_FIELD, dir[1] * PATTERN_FIELD, dir[2] * PATTERN_FIELD];
          break;
        }
        case 'vortex': {
          if (r < 0.12 * halfExtent) continue;
          const radial = normalize([a * u[0] + b * v[0], a * u[1] + b * v[1], a * u[2] + b * v[2]]);
          const tang = cross(normal, radial);
          vector = [tang[0] * PATTERN_FIELD, tang[1] * PATTERN_FIELD, tang[2] * PATTERN_FIELD];
          break;
        }
      }
      out.push({ position, vector, weight: 1 });
    }
  }
  return out;
}

/** Freehand target from a drag on the plane: vector = (end − start) · gain, so 10 cm of drag = 8 mT. */
export const DRAW_GAIN_T_PER_M = 0.08;

export function drawnVector(start: Vec3, end: Vec3, plane: TargetPlane): Vec3 {
  const d: Vec3 = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
  // Project onto the plane to ignore any raycast jitter.
  const { normal } = planeBasis(plane);
  const dn = d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];
  d[0] -= dn * normal[0];
  d[1] -= dn * normal[1];
  d[2] -= dn * normal[2];
  return [d[0] * DRAW_GAIN_T_PER_M, d[1] * DRAW_GAIN_T_PER_M, d[2] * DRAW_GAIN_T_PER_M];
}
