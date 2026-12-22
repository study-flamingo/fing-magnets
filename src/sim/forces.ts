import { C_DIPOLE } from './constants';
import { addDipoleField, addLoopField } from './field';
import { sourceCenter, sourceMoment } from './sources';
import type { Source } from './sources';
import { cross, dot, sub } from './vec';
import type { Vec3 } from './vec';

/**
 * Force on dipole 1 from dipole 2 (N). `r` points from 1 to 2 (r = x2 − x1).
 *
 *     F₁ = −(3C / r⁴) [ (m₁·r̂) m₂ + (m₂·r̂) m₁ + ( (m₁·m₂) − 5 (m₁·r̂)(m₂·r̂) ) r̂ ],   C = μ0/4π.
 *
 * Head-to-tail aligned dipoles attract (F₁ toward 2); parallel side-by-side dipoles repel.
 */
export function dipoleDipoleForce(m1: Vec3, m2: Vec3, r: Vec3): Vec3 {
  const r2 = dot(r, r);
  if (!(r2 > 0)) return [0, 0, 0];
  const rn = Math.sqrt(r2);
  const rx = r[0] / rn;
  const ry = r[1] / rn;
  const rz = r[2] / rn;
  const a = m1[0] * rx + m1[1] * ry + m1[2] * rz;
  const b = m2[0] * rx + m2[1] * ry + m2[2] * rz;
  const c = m1[0] * m2[0] + m1[1] * m2[1] + m1[2] * m2[2];
  const k = (-3 * C_DIPOLE) / (r2 * r2);
  const t = c - 5 * a * b;
  return [
    k * (a * m2[0] + b * m1[0] + t * rx),
    k * (a * m2[1] + b * m1[1] + t * ry),
    k * (a * m2[2] + b * m1[2] + t * rz),
  ];
}

export interface Interaction {
  /** Net force on the object (N). */
  force: Vec3;
  /** Net torque about its centre (N·m): m × B_ext. */
  torque: Vec3;
  /** Orientation energy U = −m·B_ext (J). */
  energy: number;
  /** External field at the object's centre from all other sources (T). */
  bExt: Vec3;
}

/**
 * Net magnetic force, torque and orientation energy on `sources[index]` due to all other sources.
 *
 * Model: exact dipole–dipole pair forces for dipoles; a current loop is represented by its equivalent dipole
 * moment at its centre (N I π R² n̂) for both the force and the torque (far-field approximation, labelled in UI).
 * The external field used for torque and energy is evaluated exactly per source kind.
 */
export function interactionOn(sources: readonly Source[], index: number): Interaction {
  const a = sources[index];
  const ma = sourceMoment(a);
  const xa = sourceCenter(a);
  let fx = 0;
  let fy = 0;
  let fz = 0;
  const bExt: Vec3 = [0, 0, 0];
  for (let j = 0; j < sources.length; j++) {
    if (j === index) continue;
    const b = sources[j];
    const mb = sourceMoment(b);
    const xb = sourceCenter(b);
    const f = dipoleDipoleForce(ma, mb, sub(xb, xa));
    fx += f[0];
    fy += f[1];
    fz += f[2];
    const r = sub(xa, xb);
    if (b.kind === 'dipole') addDipoleField(bExt, b.moment, r);
    else addLoopField(bExt, b, xa);
  }
  const torque = cross(ma, bExt);
  const energy = -dot(ma, bExt) || 0; // normalise −0 to 0
  return { force: [fx, fy, fz], torque, energy, bExt };
}

/** Net force and torque on every source, in order. */
export function interactions(sources: readonly Source[]): Interaction[] {
  const out: Interaction[] = [];
  for (let i = 0; i < sources.length; i++) out.push(interactionOn(sources, i));
  return out;
}
