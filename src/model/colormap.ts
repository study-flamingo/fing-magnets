/** Field-strength colour map shared by the 3D field lines, the slice view and the worker that paints slices. */

export type RGB = [number, number, number];

/** Colour stops: weak (0) → strong (1). Navy → blue → cyan → green → amber → near-white. */
export const FIELD_COLOR_STOPS: readonly [number, RGB][] = [
  [0.0, [0.05, 0.07, 0.3]],
  [0.22, [0.06, 0.27, 0.72]],
  [0.45, [0.04, 0.66, 0.86]],
  [0.66, [0.5, 0.9, 0.62]],
  [0.84, [1.0, 0.8, 0.3]],
  [1.0, [1.0, 0.97, 0.92]],
];

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Field-strength colour map (t = 0 weak … 1 strong). */
export function fieldColorAt(t: number): RGB {
  const x = clamp01(t);
  for (let i = 0; i < FIELD_COLOR_STOPS.length - 1; i++) {
    const [t0, c0] = FIELD_COLOR_STOPS[i];
    const [t1, c1] = FIELD_COLOR_STOPS[i + 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
    }
  }
  return FIELD_COLOR_STOPS[FIELD_COLOR_STOPS.length - 1][1];
}

/** log10 colour range covering the 8th–98.5th percentile of |B| values (field lines). */
export function logRange(magnitudes: Float32Array): [number, number] {
  const n = magnitudes.length;
  if (n === 0) return [0, 1];
  const logs = new Float64Array(n);
  for (let i = 0; i < n; i++) logs[i] = Math.log10(Math.max(magnitudes[i], 1e-30));
  logs.sort();
  let lo = logs[Math.floor(0.08 * (n - 1))];
  let hi = logs[Math.floor(0.985 * (n - 1))];
  if (!(hi > lo + 0.15)) {
    const mid = 0.5 * (lo + hi);
    lo = mid - 0.5;
    hi = mid + 0.5;
  }
  return [lo, hi];
}

/**
 * RGBA pixels for a slice heat map from |B| magnitudes (row-major) and a log10 colour range. Alpha rises with
 * strength so weak-field regions stay translucent when the texture is shown on the 3D slice plane.
 */
export function sliceToRgba(magnitudes: Float32Array, lo: number, hi: number): Uint8ClampedArray {
  const n = magnitudes.length;
  const out = new Uint8ClampedArray(n * 4);
  const span = hi - lo || 1;
  for (let i = 0; i < n; i++) {
    const m = magnitudes[i];
    const l = m > 0 ? Math.log10(Math.max(m, 1e-30)) : lo - 1;
    let t = (l - lo) / span;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const c = fieldColorAt(t);
    out[4 * i] = Math.round(c[0] * 255);
    out[4 * i + 1] = Math.round(c[1] * 255);
    out[4 * i + 2] = Math.round(c[2] * 255);
    out[4 * i + 3] = Math.round(255 * (0.3 + 0.7 * t));
  }
  return out;
}

export function fieldColorFor(magnitude: number, loLog: number, hiLog: number): RGB {
  const m = Math.log10(Math.max(magnitude, 1e-30));
  return fieldColorAt((m - loLog) / (hiLog - loLog));
}
