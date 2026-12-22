/** Colour and visual-scale helpers shared by the Three.js layers. Colour ramp lives in model/colormap (also used by workers). */

import { clamp01, FIELD_COLOR_STOPS, fieldColorAt } from '../model/colormap';
import type { RGB } from '../model/colormap';

export type { RGB };
export { clamp01, FIELD_COLOR_STOPS, fieldColorAt };

export const TARGET_COLOR: RGB = [0.24, 0.84, 1.0]; // cyan ghost
export const ACHIEVED_COLOR: RGB = [1.0, 0.71, 0.33]; // amber
export const PROBE_COLOR: RGB = [0.95, 0.99, 1.0];
export const FORCE_COLOR: RGB = [0.78, 0.57, 0.92]; // violet
export const PREVIEW_COLOR: RGB = [0.88, 0.96, 1.0];

/** Field-strength colour map (t = 0 weak … 1 strong). */
export function fieldColor(t: number): RGB {
  return fieldColorAt(t);
}

/** log10 range covering the 8th–98.5th percentile of |B| values (for colour mapping of field lines). */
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

export function fieldColorFor(magnitude: number, loLog: number, hiLog: number): RGB {
  const m = Math.log10(Math.max(magnitude, 1e-30));
  const t = (m - loLog) / (hiLog - loLog);
  return fieldColorAt(t);
}

/** Visual arrow length (m) for a field vector relative to a reference magnitude (max in the set). */
export function vectorLength(magnitude: number, reference: number): number {
  const t = reference > 0 ? clamp01(magnitude / reference) : 0;
  return 0.014 + 0.044 * t;
}

/** Log-scaled visual length for the probe vector. */
export function probeArrowLength(b: number): number {
  const lo = Math.log10(1e-5);
  const hi = Math.log10(5e-2);
  const t = clamp01((Math.log10(Math.max(b, 1e-30)) - lo) / (hi - lo));
  return 0.022 + 0.1 * t;
}
