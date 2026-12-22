import { MU0 } from '../sim/constants';
import type { Vec3 } from '../sim/vec';
import { DEFAULT_CUBOID_SIZE, DEFAULT_CYLINDER, DEFAULT_SPHERE_RADIUS } from './scene';
import type { MagnetObject, MagnetShape } from './scene';

/**
 * Magnet library: built-in presets that mimic common real magnets (neodymium / ferrite bars, cubes, discs,
 * spheres, rods) with realistic dimensions and remanence, plus user presets that are saved in localStorage and
 * can be exported / imported as JSON.
 *
 * Moment model: |m| = (Br / μ0) · V for a fully magnetised body with remanence Br. Real magnets of a given grade
 * have a Br range and do not saturate perfectly, so these are representative values, not datasheet guarantees.
 */

export type PresetShape = 'cuboid' | 'cylinder' | 'sphere';
export type PresetGroup = 'NdFeB' | 'Ferrite';

export interface MagnetPreset {
  id: string;
  /** Full display name, e.g. "Bar magnet, 20×10×5 mm". */
  name: string;
  /** Short label for the picker. */
  short: string;
  group: PresetGroup;
  shape: PresetShape;
  /** Cuboid: full extents along local X, Y (axis), Z (m). */
  size?: Vec3;
  radius?: number;
  height?: number;
  material: string;
  /** Remanence Br in tesla (mid-range value for the grade). */
  br: number;
  note: string;
  builtin: true;
}

export interface UserPreset {
  id: string;
  name: string;
  savedAt?: string;
  shape: MagnetShape;
  size?: Vec3;
  radius?: number;
  height?: number;
  /** Moment magnitude |m| in A·m². */
  moment: number;
}

export type AnyPreset = MagnetPreset | UserPreset;

export const PRESET_GROUPS: readonly { id: PresetGroup; label: string }[] = [
  { id: 'NdFeB', label: 'Neodymium (NdFeB)' },
  { id: 'Ferrite', label: 'Ferrite (ceramic)' },
];

/** Built-in magnet presets. Sizes in metres; `size` is [width X, length Y = magnetisation axis, thickness Z]. */
export const BUILTIN_PRESETS: readonly MagnetPreset[] = [
  {
    id: 'n42-bar-20',
    name: 'Bar magnet, 20×10×5 mm',
    short: 'Bar 20×10×5 mm',
    group: 'NdFeB',
    shape: 'cuboid',
    size: [0.01, 0.02, 0.005],
    material: 'NdFeB N42',
    br: 1.3,
    note: 'Everyday neodymium bar, magnetised along its 20 mm length.',
    builtin: true,
  },
  {
    id: 'n42-bar-50',
    name: 'Big bar magnet, 50×20×10 mm',
    short: 'Bar 50×20×10 mm',
    group: 'NdFeB',
    shape: 'cuboid',
    size: [0.02, 0.05, 0.01],
    material: 'NdFeB N42',
    br: 1.3,
    note: 'Pulls hard from across a desk; 10× the volume of the small bar.',
    builtin: true,
  },
  {
    id: 'n42-cube-10',
    name: 'Cube magnet, 10 mm',
    short: 'Cube 10 mm',
    group: 'NdFeB',
    shape: 'cuboid',
    size: [0.01, 0.01, 0.01],
    material: 'NdFeB N42',
    br: 1.3,
    note: 'Magnetised through the body; the cube has six equivalent faces.',
    builtin: true,
  },
  {
    id: 'n42-disc-15x5',
    name: 'Disc magnet, Ø15 × 5 mm',
    short: 'Disc Ø15×5 mm',
    group: 'NdFeB',
    shape: 'cylinder',
    radius: 0.0075,
    height: 0.005,
    material: 'NdFeB N42',
    br: 1.3,
    note: 'Axially magnetised disc: both flat faces are poles.',
    builtin: true,
  },
  {
    id: 'n52-disc-10x2',
    name: 'Small disc, Ø10 × 2 mm (N52)',
    short: 'Disc Ø10×2 mm',
    group: 'NdFeB',
    shape: 'cylinder',
    radius: 0.005,
    height: 0.002,
    material: 'NdFeB N52',
    br: 1.45,
    note: 'Thin high-grade disc for sensors and small assemblies.',
    builtin: true,
  },
  {
    id: 'n35-rod-10x20',
    name: 'Rod magnet, Ø10 × 20 mm (N35)',
    short: 'Rod Ø10×20 mm',
    group: 'NdFeB',
    shape: 'cylinder',
    radius: 0.005,
    height: 0.02,
    material: 'NdFeB N35',
    br: 1.17,
    note: 'Long cylinder magnetised along its axis.',
    builtin: true,
  },
  {
    id: 'n42-sphere-20',
    name: 'Sphere magnet, Ø20 mm',
    short: 'Sphere Ø20 mm',
    group: 'NdFeB',
    shape: 'sphere',
    radius: 0.01,
    material: 'NdFeB N42',
    br: 1.3,
    note: 'Outside a uniformly magnetised sphere the field is exactly that of a point dipole.',
    builtin: true,
  },
  {
    id: 'ferrite-bar-50',
    name: 'Ferrite bar, 50×20×10 mm',
    short: 'Bar 50×20×10 mm',
    group: 'Ferrite',
    shape: 'cuboid',
    size: [0.02, 0.05, 0.01],
    material: 'Ferrite Y30',
    br: 0.4,
    note: 'Ceramic magnet from a whiteboard or old speaker; weak but cheap.',
    builtin: true,
  },
  {
    id: 'ferrite-disc-20x5',
    name: 'Fridge magnet, Ø20 × 5 mm',
    short: 'Disc Ø20×5 mm',
    group: 'Ferrite',
    shape: 'cylinder',
    radius: 0.01,
    height: 0.005,
    material: 'Ferrite Y30',
    br: 0.4,
    note: 'Flat ceramic disc with a low remanence; gentle field.',
    builtin: true,
  },
];

export function presetVolume(p: Pick<AnyPreset, 'shape' | 'size' | 'radius' | 'height'>): number {
  switch (p.shape) {
    case 'cuboid': {
      const s = p.size ?? DEFAULT_CUBOID_SIZE;
      return s[0] * s[1] * s[2];
    }
    case 'cylinder': {
      const r = p.radius ?? DEFAULT_CYLINDER.radius;
      const h = p.height ?? DEFAULT_CYLINDER.height;
      return Math.PI * r * r * h;
    }
    case 'sphere': {
      const r = p.radius ?? DEFAULT_SPHERE_RADIUS;
      return (4 / 3) * Math.PI * r * r * r;
    }
    default:
      return 0;
  }
}

export function isBuiltinPreset(p: AnyPreset): p is MagnetPreset {
  return (p as MagnetPreset).builtin === true;
}

/** Moment magnitude |m| = (Br/μ0)·V of a built-in preset, or the stored moment of a user preset. */
export function presetMoment(p: AnyPreset): number {
  if (isBuiltinPreset(p)) return (p.br / MU0) * presetVolume(p);
  return p.moment;
}

/** Builds a scene magnet object from a preset, pointing along +Y at `position`. */
export function presetToMagnet(p: AnyPreset, id: string, name: string, position: Vec3): MagnetObject {
  const o: MagnetObject = {
    id,
    kind: 'magnet',
    name,
    position: [position[0], position[1], position[2]],
    moment: [0, presetMoment(p), 0],
    shape: p.shape,
    roll: 0,
    presetId: p.id,
  };
  if (p.shape === 'cuboid') {
    const s = p.size ?? DEFAULT_CUBOID_SIZE;
    o.size = [s[0], s[1], s[2]];
  } else if (p.shape === 'cylinder') {
    o.radius = p.radius ?? DEFAULT_CYLINDER.radius;
    o.height = p.height ?? DEFAULT_CYLINDER.height;
  } else if (p.shape === 'sphere') {
    o.radius = p.radius ?? DEFAULT_SPHERE_RADIUS;
  }
  return o;
}

// ------------------------------------------------------------------------------------------------ user presets

const STORAGE_KEY = 'fing-magnets.user-presets.v1';
const EXPORT_FORMAT = 'fing-magnets-presets';
const EXPORT_VERSION = 1;
const SHAPES: readonly MagnetShape[] = ['dipole', 'sphere', 'cuboid', 'cylinder'];

export function newPresetId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') {
    try {
      return `u-${c.randomUUID()}`;
    } catch {
      /* randomUUID needs a secure context; fall through */
    }
  }
  return `u-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

function reqNumber(v: unknown, label: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}`);
  }
  return v;
}

function parseUserPreset(raw: unknown, index: number): UserPreset {
  const where = `Preset ${index + 1}`;
  if (!raw || typeof raw !== 'object') throw new Error(`${where}: not an object`);
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 48) : '';
  if (!name) throw new Error(`${where}: missing name`);
  const shape = r.shape as MagnetShape;
  if (!SHAPES.includes(shape)) throw new Error(`${where}: shape must be one of ${SHAPES.join(', ')}`);
  const out: UserPreset = {
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : newPresetId(),
    name,
    shape,
    moment: reqNumber(r.moment, `${where}: moment (A·m²)`, 1e-9, 1e4),
  };
  if (typeof r.savedAt === 'string') out.savedAt = r.savedAt.slice(0, 40);
  if (shape === 'cuboid') {
    const s = r.size;
    if (!Array.isArray(s) || s.length !== 3) throw new Error(`${where}: cuboid needs size [x, y, z] in metres`);
    out.size = [
      reqNumber(s[0], `${where}: size X (m)`, 0.0005, 0.4),
      reqNumber(s[1], `${where}: size Y (m)`, 0.0005, 0.4),
      reqNumber(s[2], `${where}: size Z (m)`, 0.0005, 0.4),
    ];
  } else if (shape === 'cylinder') {
    out.radius = reqNumber(r.radius, `${where}: radius (m)`, 0.0005, 0.2);
    out.height = reqNumber(r.height, `${where}: height (m)`, 0.0005, 0.4);
  } else if (shape === 'sphere') {
    out.radius = reqNumber(r.radius, `${where}: radius (m)`, 0.0005, 0.2);
  }
  return out;
}

/**
 * Validates and normalises preset data from localStorage or an import file. Accepts an array of presets or an
 * export object `{ format: 'fing-magnets-presets', version: 1, presets: [...] }`. Throws a descriptive Error.
 */
export function parseUserPresets(data: unknown): UserPreset[] {
  let list: unknown;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object' && Array.isArray((data as { presets?: unknown }).presets)) {
    const obj = data as { format?: unknown; presets: unknown[] };
    if (obj.format !== undefined && obj.format !== EXPORT_FORMAT) throw new Error(`Unknown preset file format "${String(obj.format)}"`);
    list = obj.presets;
  } else {
    throw new Error('Expected a list of presets or a F-ing Magnets preset file');
  }
  const arr = list as unknown[];
  if (arr.length > 500) throw new Error('Too many presets (limit 500)');
  const out: UserPreset[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < arr.length; i++) {
    const p = parseUserPreset(arr[i], i);
    while (ids.has(p.id)) p.id = newPresetId();
    ids.add(p.id);
    out.push(p);
  }
  return out;
}

export function serializeUserPresets(presets: readonly UserPreset[]): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, presets }, null, 2);
}

/** Reads saved user presets from localStorage (empty list when unavailable or corrupt). */
export function loadUserPresets(): UserPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return parseUserPresets(JSON.parse(raw));
  } catch (err) {
    console.warn('[presets] could not read saved presets:', err);
    return [];
  }
}

/** Writes user presets to localStorage (best effort). */
export function persistUserPresets(presets: readonly UserPreset[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, presets }));
  } catch (err) {
    console.warn('[presets] could not save presets:', err);
  }
}
