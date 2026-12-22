/**
 * 3-vectors as plain tuples + allocation-light helpers.
 * All simulation code works in SI (metres, tesla, A·m², radians).
 */
export type Vec3 = [number, number, number];

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return [x, y, z];
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/** a + b * s */
export function addScaled(a: Vec3, b: Vec3, s: number): Vec3 {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function len2(a: Vec3): number {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

export function len(a: Vec3): number {
  return Math.sqrt(len2(a));
}

export function dist(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Unit vector; zero vector stays zero. */
export function normalize(a: Vec3): Vec3 {
  const l = len(a);
  return l > 1e-300 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

export function negate(a: Vec3): Vec3 {
  return [-a[0], -a[1], -a[2]];
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clampVec(a: Vec3, lo: number, hi: number): Vec3 {
  return [clamp(a[0], lo, hi), clamp(a[1], lo, hi), clamp(a[2], lo, hi)];
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function isFiniteVec(a: Vec3): boolean {
  return Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2]);
}

export function approxEqual(a: Vec3, b: Vec3, tol = 1e-9): boolean {
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
}

/** A rotated orthonormal frame in world space: the images of the local X, Y and Z axes. */
export type Frame = [Vec3, Vec3, Vec3];

/**
 * Orthonormal frame [X, Y, Z] (right-handed, X × Y = Z) whose Y axis is `axis` and whose X/Z axes are twisted
 * by `roll` radians about Y. With `axis = +Y` and `roll = 0` this is the world frame.
 */
export function frameFromAxis(axis: Vec3, roll = 0): Frame {
  const d = normalize(axis);
  if (!(len(d) > 0.5)) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const helper: Vec3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u0 = normalize(cross(helper, d));
  const w0 = cross(d, u0);
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  const X: Vec3 = [c * w0[0] + s * u0[0], c * w0[1] + s * u0[1], c * w0[2] + s * u0[2]];
  const Z: Vec3 = [c * u0[0] - s * w0[0], c * u0[1] - s * w0[1], c * u0[2] - s * w0[2]];
  return [X, d, Z];
}

/** Local → world: v = X·vx + Y·vy + Z·vz for frame columns [X, Y, Z]. */
export function frameToWorld(f: Frame, v: Vec3): Vec3 {
  return [
    f[0][0] * v[0] + f[1][0] * v[1] + f[2][0] * v[2],
    f[0][1] * v[0] + f[1][1] * v[1] + f[2][1] * v[2],
    f[0][2] * v[0] + f[1][2] * v[1] + f[2][2] * v[2],
  ];
}

/** World → local: v = (X·w, Y·w, Z·w). */
export function frameToLocal(f: Frame, v: Vec3): Vec3 {
  return [dot(f[0], v), dot(f[1], v), dot(f[2], v)];
}

/**
 * Direction from azimuth θ (degrees, measured from +X toward +Z around Y) and elevation φ
 * (degrees, from the XZ plane toward +Y). Y-up, right-handed.
 */
export function dirFromAngles(azDeg: number, elDeg: number): Vec3 {
  const az = azDeg * DEG2RAD;
  const el = elDeg * DEG2RAD;
  const c = Math.cos(el);
  return [c * Math.cos(az), Math.sin(el), c * Math.sin(az)];
}

/** Inverse of dirFromAngles: returns azimuth in (−180, 180], elevation in [−90, 90]. */
export function anglesFromDir(dir: Vec3): { azimuthDeg: number; elevationDeg: number } {
  const n = normalize(dir);
  const elevationDeg = Math.asin(clamp(n[1], -1, 1)) * RAD2DEG;
  const azimuthDeg = Math.atan2(n[2], n[0]) * RAD2DEG;
  return { azimuthDeg, elevationDeg };
}
