import { N42_MAGNETIZATION } from '../sim/constants';
import type { Source } from '../sim/sources';
import { normalize, scale } from '../sim/vec';
import type { Vec3 } from '../sim/vec';

/** Workspace half-extent in metres (the box is 0.4 m = 40 cm on a side). */
export const WORKSPACE_HALF = 0.2;

/** A permanent magnet. Physically a point dipole (v0); `moment` is in A·m² and points from S to N. */
export interface MagnetObject {
  id: string;
  kind: 'magnet';
  name: string;
  position: Vec3;
  moment: Vec3;
}

/** Thin circular coil: `axis` is the loop normal (right-hand rule), current in A, radius in m. */
export interface CoilObject {
  id: string;
  kind: 'coil';
  name: string;
  position: Vec3;
  axis: Vec3;
  radius: number;
  turns: number;
  current: number;
}

export type SceneObject = MagnetObject | CoilObject;

export type ObjectPatch = Partial<Pick<MagnetObject, 'position' | 'moment'>> &
  Partial<Pick<CoilObject, 'axis' | 'radius' | 'turns' | 'current'>>;

/** Unit direction: moment direction for a magnet, loop axis for a coil. */
export function objectDirection(o: SceneObject): Vec3 {
  return normalize(o.kind === 'magnet' ? o.moment : o.axis);
}

/** Equivalent magnetic dipole moment (A·m²): the moment itself, or N I π R² n̂ for a coil. */
export function objectMoment(o: SceneObject): Vec3 {
  if (o.kind === 'magnet') return o.moment;
  return scale(normalize(o.axis), o.turns * o.current * Math.PI * o.radius * o.radius);
}

export function objectMomentMagnitude(o: SceneObject): number {
  const m = objectMoment(o);
  return Math.hypot(m[0], m[1], m[2]);
}

/** Compiles scene objects into pure simulation sources. */
export function compileSources(objects: readonly SceneObject[]): Source[] {
  return objects.map((o): Source =>
    o.kind === 'magnet'
      ? {
          kind: 'dipole',
          id: o.id,
          position: [o.position[0], o.position[1], o.position[2]],
          moment: [o.moment[0], o.moment[1], o.moment[2]],
        }
      : {
          kind: 'loop',
          id: o.id,
          position: [o.position[0], o.position[1], o.position[2]],
          axis: normalize(o.axis),
          radius: o.radius,
          current: o.current,
          turns: o.turns,
        },
  );
}

/**
 * Display length of the bar that represents a dipole magnet (m): three times the side of an N42 cube with the
 * same moment, clamped to a readable range. The bar is only a handle; the physics is a point dipole.
 */
export function magnetHandleLength(momentMagnitude: number): number {
  const side = magnetEquivalentSide(momentMagnitude);
  return Math.min(0.105, Math.max(0.026, 4.2 * side + 0.01));
}

/** Side length (m) of the N42 cube that carries the same magnetic moment. */
export function magnetEquivalentSide(momentMagnitude: number): number {
  return Math.cbrt(Math.max(momentMagnitude, 0) / N42_MAGNETIZATION);
}

export function objectLabel(o: SceneObject): string {
  if (o.kind === 'magnet') {
    const m = objectMomentMagnitude(o);
    return `m ${m.toFixed(2)} A·m² · dipole`;
  }
  return `${o.turns} turns · ${o.current} A · R ${Math.round(o.radius * 1000)} mm`;
}

/** Builds a magnet object from a strength and direction. */
export function magnetWithDirection(id: string, name: string, position: Vec3, direction: Vec3, strength: number): MagnetObject {
  const d = normalize(direction);
  return { id, kind: 'magnet', name, position, moment: scale(d, strength) };
}

export function coilWithDirection(id: string, name: string, position: Vec3, direction: Vec3, radius: number, turns: number, current: number): CoilObject {
  return { id, kind: 'coil', name, position, axis: normalize(direction), radius, turns, current };
}
