import { MU0, N42_MAGNETIZATION } from '../sim/constants';
import type { Source } from '../sim/sources';
import { frameFromAxis, normalize, scale } from '../sim/vec';
import type { Vec3 } from '../sim/vec';

/** Workspace half-extent in metres (the box is 0.4 m = 40 cm on a side). */
export const WORKSPACE_HALF = 0.2;

/**
 * Body model of a magnet object.
 * - `dipole`: ideal point dipole, drawn as a bar whose length grows with |m|^(1/3).
 * - `sphere`: uniformly magnetised sphere — outside the sphere its field is exactly that of a dipole, so the
 *   physics is the dipole source and `radius` only drives the drawing and the far-field validity hint.
 * - `cuboid`: homogeneously magnetised bar / cube / block (closed-form field, see src/sim/field.ts).
 * - `cylinder`: homogeneously magnetised disc / rod, axial magnetisation (closed-form field).
 */
export type MagnetShape = 'dipole' | 'sphere' | 'cuboid' | 'cylinder';

export interface MagnetObject {
  id: string;
  kind: 'magnet';
  name: string;
  position: Vec3;
  /** Magnetic moment in A·m², pointing from S to N. For bodies this is also the local +Y (magnetisation) axis. */
  moment: Vec3;
  /** Body shape; absent means 'dipole'. */
  shape?: MagnetShape;
  /** Cuboid: full extents (m) along local X, Y (magnetisation axis), Z. */
  size?: Vec3;
  /** Sphere / cylinder: radius (m). */
  radius?: number;
  /** Cylinder: height along the magnetisation axis (m). */
  height?: number;
  /** Twist of the body about its magnetic axis (radians); affects cuboid / cylinder orientation only. */
  roll?: number;
  /** Library preset this object was created from (display only). */
  presetId?: string;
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

export type ObjectPatch = Partial<
  Pick<MagnetObject, 'position' | 'moment' | 'size' | 'radius' | 'height' | 'roll' | 'name'>
> &
  Partial<Pick<CoilObject, 'axis' | 'radius' | 'turns' | 'current'>>;

/** Default body dimensions (m) used when a body field is missing (defensive; presets & inspector always set them). */
export const DEFAULT_CUBOID_SIZE: Vec3 = [0.01, 0.02, 0.005];
export const DEFAULT_CYLINDER = { radius: 0.0075, height: 0.005 };
export const DEFAULT_SPHERE_RADIUS = 0.01;

export function magnetShape(o: { shape?: MagnetShape }): MagnetShape {
  return o.shape ?? 'dipole';
}

export function objectBodySize(o: BodySpec): Vec3 {
  return o.size ?? DEFAULT_CUBOID_SIZE;
}

export function objectRadius(o: BodySpec): number {
  return o.radius ?? (magnetShape(o) === 'sphere' ? DEFAULT_SPHERE_RADIUS : DEFAULT_CYLINDER.radius);
}

export function objectHeight(o: BodySpec): number {
  return o.height ?? DEFAULT_CYLINDER.height;
}

/** Volume of the magnet body (m³); for an ideal dipole, the volume of the equal-moment N42 cube (display only). */
export function magnetVolume(o: MagnetObject): number {
  switch (magnetShape(o)) {
    case 'cuboid': {
      const s = objectBodySize(o);
      return s[0] * s[1] * s[2];
    }
    case 'cylinder': {
      const r = objectRadius(o);
      return Math.PI * r * r * objectHeight(o);
    }
    case 'sphere': {
      const r = objectRadius(o);
      return (4 / 3) * Math.PI * r * r * r;
    }
    case 'dipole': {
      const side = magnetEquivalentSide(objectMomentMagnitude(o));
      return side * side * side;
    }
  }
}

/** Uniform polarisation J = μ0·M (tesla) of a body with moment |m| and the given volume. */
export function polarizationOf(momentMagnitude: number, volume: number): number {
  return volume > 0 ? (MU0 * momentMagnitude) / volume : 0;
}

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
  return objects.map((o): Source => {
    const position: Vec3 = [o.position[0], o.position[1], o.position[2]];
    if (o.kind === 'coil') {
      return {
        kind: 'loop',
        id: o.id,
        position,
        axis: normalize(o.axis),
        radius: o.radius,
        current: o.current,
        turns: o.turns,
      };
    }
    const shape = magnetShape(o);
    const moment: Vec3 = [o.moment[0], o.moment[1], o.moment[2]];
    if (shape === 'cuboid') {
      const size = objectBodySize(o);
      const volume = size[0] * size[1] * size[2];
      return {
        kind: 'cuboid',
        id: o.id,
        position,
        frame: frameFromAxis(normalize(moment), o.roll ?? 0),
        size: [size[0], size[1], size[2]],
        moment,
        polarization: polarizationOf(Math.hypot(moment[0], moment[1], moment[2]), volume),
      };
    }
    if (shape === 'cylinder') {
      const radius = objectRadius(o);
      const height = objectHeight(o);
      const volume = Math.PI * radius * radius * height;
      return {
        kind: 'cylinder',
        id: o.id,
        position,
        frame: frameFromAxis(normalize(moment), o.roll ?? 0),
        radius,
        height,
        moment,
        polarization: polarizationOf(Math.hypot(moment[0], moment[1], moment[2]), volume),
      };
    }
    // 'dipole' and 'sphere': the exterior field of a uniformly magnetised sphere is exactly a point dipole.
    return { kind: 'dipole', id: o.id, position, moment };
  });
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

function mm(x: number): string {
  const v = x * 1000;
  return v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, '');
}

/** Structural fields that describe a magnet body (objects and presets both satisfy this). */
export interface BodySpec {
  shape?: MagnetShape;
  size?: Vec3;
  radius?: number;
  height?: number;
}

/** One-line body description for lists, e.g. "bar 20×10×5 mm" or "disc Ø15×5 mm". */
export function bodyLabel(o: BodySpec): string {
  const shape = magnetShape(o);
  switch (shape) {
    case 'dipole':
      return 'dipole';
    case 'sphere':
      return `sphere Ø${mm(2 * objectRadius(o))} mm`;
    case 'cuboid': {
      const s = objectBodySize(o);
      return `bar ${mm(s[1])}×${mm(s[0])}×${mm(s[2])} mm`;
    }
    case 'cylinder': {
      const r = objectRadius(o);
      const h = objectHeight(o);
      return `${h <= 2.4 * r ? 'disc' : 'rod'} Ø${mm(2 * r)}×${mm(h)} mm`;
    }
  }
}

export function objectLabel(o: SceneObject): string {
  if (o.kind === 'magnet') {
    const m = objectMomentMagnitude(o);
    return `${bodyLabel(o)} · m ${m.toFixed(2)} A·m²`;
  }
  return `${o.turns} turns · ${o.current} A · R ${Math.round(o.radius * 1000)} mm`;
}

/** Builds a magnet object from a strength and direction (ideal dipole). */
export function magnetWithDirection(id: string, name: string, position: Vec3, direction: Vec3, strength: number): MagnetObject {
  const d = normalize(direction);
  return { id, kind: 'magnet', name, position, moment: scale(d, strength) };
}

export function coilWithDirection(id: string, name: string, position: Vec3, direction: Vec3, radius: number, turns: number, current: number): CoilObject {
  return { id, kind: 'coil', name, position, axis: normalize(direction), radius, turns, current };
}
