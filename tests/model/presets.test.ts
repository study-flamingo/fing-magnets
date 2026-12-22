import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PRESETS,
  PRESET_GROUPS,
  isBuiltinPreset,
  parseUserPresets,
  presetMoment,
  presetToMagnet,
  presetVolume,
  serializeUserPresets,
} from '../../src/model/presets';
import type { UserPreset } from '../../src/model/presets';
import { MU0 } from '../../src/sim/constants';
import { compileSources, magnetShape } from '../../src/model/scene';

describe('built-in magnet presets', () => {
  it('have unique ids, known groups and physical dimensions', () => {
    const ids = new Set<string>();
    for (const p of BUILTIN_PRESETS) {
      expect(ids.has(p.id), p.id).toBe(false);
      ids.add(p.id);
      expect(PRESET_GROUPS.map((g) => g.id)).toContain(p.group);
      expect(p.br).toBeGreaterThan(0.2);
      expect(p.br).toBeLessThan(1.6);
      const v = presetVolume(p);
      expect(v).toBeGreaterThan(1e-8);
      expect(v).toBeLessThan(2e-5);
      const m = presetMoment(p);
      expect(m).toBeGreaterThan(0.05);
      expect(m).toBeLessThan(20);
    }
  });

  it('use m = (Br/μ0)·V', () => {
    const cube = BUILTIN_PRESETS.find((p) => p.id === 'n42-cube-10');
    expect(cube).toBeDefined();
    if (!cube) return;
    expect(presetVolume(cube)).toBeCloseTo(1e-6, 12);
    expect(presetMoment(cube)).toBeCloseTo((1.3 / MU0) * 1e-6, 9);
    expect(presetMoment(cube)).toBeCloseTo(1.0346, 3);
    const disc = BUILTIN_PRESETS.find((p) => p.id === 'n42-disc-15x5');
    expect(disc).toBeDefined();
    if (!disc) return;
    expect(presetMoment(disc)).toBeCloseTo(0.914, 2);
  });

  it('presetToMagnet builds a magnet object that compiles to the right body source', () => {
    const bar = BUILTIN_PRESETS.find((p) => p.id === 'n42-bar-20');
    const disc = BUILTIN_PRESETS.find((p) => p.id === 'n42-disc-15x5');
    const sphere = BUILTIN_PRESETS.find((p) => p.id === 'n42-sphere-20');
    expect(bar && disc && sphere).toBeTruthy();
    if (!bar || !disc || !sphere) return;

    const objBar = presetToMagnet(bar, 'm1', 'M1', [0.01, 0.02, 0.03]);
    expect(magnetShape(objBar)).toBe('cuboid');
    expect(objBar.moment).toEqual([0, presetMoment(bar), 0]);
    const srcBar = compileSources([objBar])[0];
    expect(srcBar.kind).toBe('cuboid');
    if (srcBar.kind === 'cuboid') {
      expect(srcBar.size).toEqual([0.01, 0.02, 0.005]);
      expect(srcBar.polarization).toBeCloseTo(1.3, 9);
      expect(srcBar.moment[1]).toBeCloseTo(presetMoment(bar), 12);
    }

    const objDisc = presetToMagnet(disc, 'm2', 'M2', [0, 0, 0]);
    const srcDisc = compileSources([objDisc])[0];
    expect(srcDisc.kind).toBe('cylinder');
    if (srcDisc.kind === 'cylinder') {
      expect(srcDisc.radius).toBeCloseTo(0.0075, 12);
      expect(srcDisc.height).toBeCloseTo(0.005, 12);
      expect(srcDisc.polarization).toBeCloseTo(1.3, 9);
    }

    // A sphere is an exact dipole outside: it compiles to a dipole source with the same moment.
    const objSphere = presetToMagnet(sphere, 'm3', 'M3', [0, 0, 0]);
    const srcSphere = compileSources([objSphere])[0];
    expect(srcSphere.kind).toBe('dipole');
  });

  it('roll twists the cuboid/cylinder frame only', () => {
    const bar = BUILTIN_PRESETS.find((p) => p.id === 'n42-cube-10');
    if (!bar) return;
    const a = presetToMagnet(bar, 'm1', 'M1', [0, 0, 0]);
    const b = { ...a, roll: Math.PI / 2 };
    const sa = compileSources([a])[0];
    const sb = compileSources([b])[0];
    expect(sa.kind).toBe('cuboid');
    expect(sb.kind).toBe('cuboid');
    if (sa.kind === 'cuboid' && sb.kind === 'cuboid') {
      expect(sa.frame[1]).toEqual(sb.frame[1]);
      expect(sa.frame[0][0]).toBeCloseTo(1, 12);
      expect(sb.frame[0][2]).toBeCloseTo(1, 12);
    }
  });
});

describe('user presets (save / load / import)', () => {
  const sample: UserPreset[] = [
    { id: 'u-1', name: 'My bar', shape: 'cuboid', size: [0.012, 0.024, 0.006], moment: 1.5, savedAt: '2026-12-22T10:00:00.000Z' },
    { id: 'u-2', name: 'My disc', shape: 'cylinder', radius: 0.006, height: 0.003, moment: 0.4 },
    { id: 'u-3', name: 'Ideal', shape: 'dipole', moment: 0.8 },
  ];

  it('round-trips through serializeUserPresets → parseUserPresets', () => {
    const parsed = parseUserPresets(JSON.parse(serializeUserPresets(sample)));
    expect(parsed).toEqual(sample);
  });

  it('accepts a bare array and keeps custom ids unique', () => {
    const parsed = parseUserPresets([
      { name: 'A', shape: 'dipole', moment: 1 },
      { name: 'B', shape: 'dipole', moment: 2, id: 'same' },
      { name: 'C', shape: 'dipole', moment: 3, id: 'same' },
    ]);
    expect(parsed.length).toBe(3);
    expect(new Set(parsed.map((p) => p.id)).size).toBe(3);
  });

  it('rejects malformed data with a descriptive error', () => {
    expect(() => parseUserPresets(null)).toThrow(/Expected a list/);
    expect(() => parseUserPresets({ format: 'other', presets: [] })).toThrow(/format/);
    expect(() => parseUserPresets([{ name: '', shape: 'dipole', moment: 1 }])).toThrow(/missing name/);
    expect(() => parseUserPresets([{ name: 'X', shape: 'blob', moment: 1 }])).toThrow(/shape/);
    expect(() => parseUserPresets([{ name: 'X', shape: 'dipole', moment: -1 }])).toThrow(/moment/);
    expect(() => parseUserPresets([{ name: 'X', shape: 'cuboid', moment: 1 }])).toThrow(/size/);
    expect(() => parseUserPresets([{ name: 'X', shape: 'cylinder', moment: 1, radius: 0.01 }])).toThrow(/height/);
    expect(() => parseUserPresets([{ name: 'X', shape: 'cylinder', moment: 1, radius: 5, height: 0.01 }])).toThrow(/radius/);
  });

  it('a parsed user preset builds a working magnet object', () => {
    const [p] = parseUserPresets([sample[1]]);
    const obj = presetToMagnet(p, 'm9', 'M9', [0, 0, 0]);
    expect(isBuiltinPreset(p)).toBe(false);
    expect(obj.shape).toBe('cylinder');
    expect(obj.moment[1]).toBeCloseTo(0.4, 12);
    expect(compileSources([obj])[0].kind).toBe('cylinder');
  });
});
