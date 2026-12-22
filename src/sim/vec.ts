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
