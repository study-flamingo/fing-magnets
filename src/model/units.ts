/** Display formatting. The simulation core is SI; everything user-facing goes through these helpers. */

function stripZeros(s: string): string {
  if (!s.includes('.')) return s;
  return s.replace(/\.?0+$/, '');
}

/** Significant-digit formatting with scientific notation for extreme magnitudes. */
export function fmtSig(x: number, sig = 3): string {
  if (!Number.isFinite(x)) return '—';
  if (x === 0) return '0';
  const abs = Math.abs(x);
  if (abs >= 1e6 || abs < 1e-5) {
    const [mant, exp] = x.toExponential(Math.max(0, sig - 1)).split('e');
    return `${stripZeros(mant)}e${exp}`;
  }
  return stripZeros(x.toPrecision(sig));
}

function prefixValue(value: number, units: readonly string[], factors: readonly number[]): { value: number; unit: string } {
  const a = Math.abs(value);
  for (let i = 0; i < factors.length; i++) {
    if (a >= factors[i] || i === factors.length - 1) return { value: value / factors[i], unit: units[i] };
  }
  return { value, unit: units[0] };
}

const FIELD_UNITS = ['T', 'mT', 'µT', 'nT'] as const;
const FIELD_FACTORS = [1, 1e-3, 1e-6, 1e-9] as const;

/** Splits a field in tesla into a rounded value and an auto-prefixed unit (T / mT / µT / nT). */
export function fmtFieldParts(tesla: number): { value: string; unit: string } {
  if (!Number.isFinite(tesla)) return { value: '—', unit: '' };
  const { value, unit } = prefixValue(tesla, FIELD_UNITS, FIELD_FACTORS);
  return { value: fmtSig(value, 3), unit };
}

export function fmtField(tesla: number): string {
  const p = fmtFieldParts(tesla);
  return `${p.value} ${p.unit}`;
}

/** Compiled 3-vector field readout, e.g. "(0.80, 0.00, −0.95) mT". */
export function fmtFieldVec(v: readonly [number, number, number], digits = 2): string {
  const unit = fmtFieldParts(Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) || 1e-12);
  const factor = FIELD_FACTORS[FIELD_UNITS.indexOf(unit.unit as (typeof FIELD_UNITS)[number])];
  const comp = (x: number) => {
    const val = x / factor;
    return (Math.abs(val) < 0.5 * 10 ** -digits ? 0 : val).toFixed(digits);
  };
  return `(${comp(v[0])}, ${comp(v[1])}, ${comp(v[2])}) ${unit.unit}`;
}

/** Metres → "12.5 cm" (or with more digits). */
export function fmtLengthCm(metres: number, digits = 1): string {
  const v = metres * 100;
  return `${(Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)} cm`;
}

/** Metres → number in cm rounded for an input field. */
export function cmValue(metres: number, digits = 2): number {
  const v = metres * 100;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function fmtMoment(ampereSquareMetres: number): string {
  return `${fmtSig(ampereSquareMetres, 3)} A·m²`;
}

const FORCE_UNITS = ['N', 'mN', 'µN', 'nN'] as const;
const FORCE_FACTORS = [1, 1e-3, 1e-6, 1e-9] as const;

export function fmtForce(newtons: number): string {
  const { value, unit } = prefixValue(newtons, FORCE_UNITS, FORCE_FACTORS);
  return `${fmtSig(value, 3)} ${unit}`;
}

/** Compiled 3-vector force readout, e.g. "(−2.10, 0.00, 0.30) mN". */
export function fmtForceVec(v: readonly [number, number, number], digits = 2): string {
  const maxAbs = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) || 1e-12;
  const { unit } = prefixValue(maxAbs, FORCE_UNITS, FORCE_FACTORS);
  const factor = FORCE_FACTORS[FORCE_UNITS.indexOf(unit as (typeof FORCE_UNITS)[number])];
  const comp = (x: number) => {
    const val = x / factor;
    return (Math.abs(val) < 0.5 * 10 ** -digits ? 0 : val).toFixed(digits);
  };
  return `(${comp(v[0])}, ${comp(v[1])}, ${comp(v[2])}) ${unit}`;
}

export function fmtTorque(newtonMetres: number): string {
  const { value, unit } = prefixValue(newtonMetres, FORCE_UNITS, FORCE_FACTORS);
  return `${fmtSig(value, 3)} ${unit}·m`;
}

export function fmtVecCm(v: readonly [number, number, number], digits = 1): string {
  const f = (x: number) => (Math.abs(x * 100) < 0.5 * 10 ** -digits ? 0 : x * 100).toFixed(digits);
  return `(${f(v[0])}, ${f(v[1])}, ${f(v[2])}) cm`;
}

export function fmtPercent(x: number): string {
  return `${x.toFixed(1)}%`;
}

export function fmtDegrees(deg: number, digits = 0): string {
  return `${(Math.abs(deg) < 0.5 * 10 ** -digits ? 0 : deg).toFixed(digits)}°`;
}

export function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
