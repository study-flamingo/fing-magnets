import { useEffect, useMemo, useState } from 'react';
import {
  bodyLabel,
  magnetEquivalentSide,
  magnetShape,
  magnetVolume,
  objectBodySize,
  objectDirection,
  objectHeight,
  objectMomentMagnitude,
  objectRadius,
  polarizationOf,
} from '../model/scene';
import { sourcesFor, useStore } from '../model/store';
import {
  cmValue,
  fmtDegrees,
  fmtField,
  fmtForce,
  fmtForceVec,
  fmtMoment,
  fmtSig,
  fmtTorque,
  fmtVecCm,
} from '../model/units';
import { interactions } from '../sim/forces';
import { anglesFromDir, DEG2RAD, dirFromAngles, RAD2DEG } from '../sim/vec';
import type { Vec3 } from '../sim/vec';
import { NumberField, SectionTitle, Segmented, SliderField } from './controls';
import { Icon } from './icons';

export function Inspector() {
  const objects = useStore((s) => s.objects);
  const selectedId = useStore((s) => s.selectedId);
  const gizmoMode = useStore((s) => s.gizmoMode);
  const setGizmoMode = useStore((s) => s.setGizmoMode);
  const patchObject = useStore((s) => s.patchObject);
  const transformObject = useStore((s) => s.transformObject);
  const removeObject = useStore((s) => s.removeObject);
  const saveSelectedAsPreset = useStore((s) => s.saveSelectedAsPreset);

  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetStatus, setPresetStatus] = useState<string | null>(null);

  const forces = useMemo(() => interactions(sourcesFor(objects)), [objects]);
  const obj = objects.find((o) => o.id === selectedId) ?? null;

  useEffect(() => {
    setSavingPreset(false);
    setPresetStatus(null);
    setPresetName('');
  }, [selectedId]);

  if (!obj) return null;

  const me = forces[objects.findIndex((o) => o.id === obj.id)];
  const dir = objectDirection(obj);
  const { azimuthDeg, elevationDeg } = anglesFromDir(dir);
  const mag = objectMomentMagnitude(obj);

  const setPosition = (axis: 0 | 1 | 2, cm: number): void => {
    const p: [number, number, number] = [obj.position[0], obj.position[1], obj.position[2]];
    p[axis] = cm / 100;
    patchObject(obj.id, { position: p });
  };
  const setDirection = (azDeg: number, elDeg: number): void => {
    transformObject(obj.id, obj.position, dirFromAngles(azDeg, elDeg));
  };
  const setMomentMagnitude = (value: number): void => {
    patchObject(obj.id, { moment: [dir[0] * value, dir[1] * value, dir[2] * value] });
  };

  const shape = obj.kind === 'magnet' ? magnetShape(obj) : null;
  const volume = obj.kind === 'magnet' ? magnetVolume(obj) : 0;
  const polarization = obj.kind === 'magnet' ? polarizationOf(mag, volume) : 0;
  const rollDeg = obj.kind === 'magnet' ? (obj.roll ?? 0) * RAD2DEG : 0;

  const setCuboidDim = (i: 0 | 1 | 2, mm: number): void => {
    if (obj.kind !== 'magnet') return;
    const s = objectBodySize(obj);
    const next: Vec3 = [s[0], s[1], s[2]];
    next[i] = Math.max(0.001, mm / 1000);
    patchObject(obj.id, { size: next });
  };

  const commitPreset = (): void => {
    const clean = presetName.trim() || `My ${obj.kind === 'magnet' ? bodyLabel(obj) : 'coil'}`;
    const id = saveSelectedAsPreset(clean);
    if (id) {
      setSavingPreset(false);
      setPresetStatus(`Saved “${clean}” to Presets`);
    }
  };

  return (
    <>
      <div className="panel-head inspector-head">
        <div>
          <div className="eyebrow">
            {obj.kind === 'magnet' ? (shape === 'dipole' ? 'Magnet · dipole' : `Magnet · ${bodyLabel(obj)}`) : 'Current coil'}
          </div>
          <h1>{obj.name}</h1>
        </div>
        <button type="button" className="icon-btn danger" title="Delete object" aria-label="Delete object" onClick={() => removeObject(obj.id)}>
          <Icon name="trash" size={16} />
        </button>
      </div>

      <Segmented
        options={[
          { id: 'translate', label: (<><Icon name="move" size={14} /> Move</>), title: 'Move (G)' },
          { id: 'rotate', label: (<><Icon name="rotate" size={14} /> Rotate</>), title: 'Rotate (R)' },
        ]}
        value={gizmoMode}
        onChange={(v) => setGizmoMode(v)}
      />

      <SectionTitle>Position</SectionTitle>
      <div className="xyz-row">
        {(['X', 'Y', 'Z'] as const).map((ax, i) => (
          <label key={ax} className="xyz-field">
            <span>{ax}</span>
            <NumberField
              value={cmValue(obj.position[i])}
              step={0.5}
              min={-20}
              max={20}
              suffix="cm"
              digits={2}
              onChange={(v) => setPosition(i as 0 | 1 | 2, v)}
              ariaLabel={`${ax} position in centimetres`}
            />
          </label>
        ))}
      </div>

      {obj.kind === 'magnet' ? (
        <>
          <SectionTitle>Body</SectionTitle>
          {shape === 'dipole' ? (
            <div className="note">
              Ideal point dipole — no size. Drawn as a bar whose length grows with |m|^(1/3); exact only in the far
              field. Pick a preset to get a real magnet body with a closed-form field.
            </div>
          ) : null}
          {shape === 'cuboid'
            ? (['W X', 'L Y · axis', 'T Z'] as const).map((label, i) => {
                const s = objectBodySize(obj);
                return (
                  <div key={label} className="body-dim-row">
                    <span className="body-dim-label">{label}</span>
                    <NumberField
                      value={s[i] * 1000}
                      step={1}
                      min={1}
                      max={200}
                      suffix="mm"
                      digits={1}
                      onChange={(v) => setCuboidDim(i as 0 | 1 | 2, v)}
                      ariaLabel={`${label} size in millimetres`}
                    />
                  </div>
                );
              })
            : null}
          {shape === 'sphere' ? (
            <div className="body-dim-row">
              <span className="body-dim-label">Diameter</span>
              <NumberField
                value={objectRadius(obj) * 2000}
                step={1}
                min={2}
                max={80}
                suffix="mm"
                digits={1}
                onChange={(v) => patchObject(obj.id, { radius: Math.max(0.001, v / 2000) })}
                ariaLabel="Sphere diameter in millimetres"
              />
            </div>
          ) : null}
          {shape === 'cylinder' ? (
            <>
              <div className="body-dim-row">
                <span className="body-dim-label">Diameter</span>
                <NumberField
                  value={objectRadius(obj) * 2000}
                  step={1}
                  min={2}
                  max={160}
                  suffix="mm"
                  digits={1}
                  onChange={(v) => patchObject(obj.id, { radius: Math.max(0.001, v / 2000) })}
                  ariaLabel="Cylinder diameter in millimetres"
                />
              </div>
              <div className="body-dim-row">
                <span className="body-dim-label">Height</span>
                <NumberField
                  value={objectHeight(obj) * 1000}
                  step={1}
                  min={1}
                  max={200}
                  suffix="mm"
                  digits={1}
                  onChange={(v) => patchObject(obj.id, { height: Math.max(0.0005, v / 1000) })}
                  ariaLabel="Cylinder height in millimetres"
                />
              </div>
            </>
          ) : null}
          {shape === 'cuboid' || shape === 'cylinder' ? (
            <SliderField
              label="Roll about axis"
              value={Math.round(rollDeg)}
              min={-180}
              max={180}
              step={1}
              format={(v) => fmtDegrees(v)}
              onChange={(v) => patchObject(obj.id, { roll: v * DEG2RAD })}
            />
          ) : null}

          <SectionTitle>Magnetisation</SectionTitle>
          <SliderField
            label="Moment |m|"
            value={Math.min(mag, Math.max(10, Math.ceil(mag * 1.1)))}
            min={0.05}
            max={Math.max(10, Math.ceil(mag * 1.1))}
            step={0.05}
            format={(v) => fmtMoment(v)}
            onChange={setMomentMagnitude}
          />
          {shape === 'dipole' || shape === 'sphere' ? (
            <div className="note">≈ {fmtSig(magnetEquivalentSide(mag) * 100, 2)} cm N42 cube-equivalent (display hint)</div>
          ) : (
            <div className="note">
              J = μ0·M = {fmtSig(polarization, 3)} T · V = {fmtSig(volume * 1e6, 3)} cm³ · uniform magnetisation
            </div>
          )}

          <div className="save-preset">
            {!savingPreset ? (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setSavingPreset(true);
                  setPresetStatus(null);
                  setPresetName(`My ${bodyLabel(obj)}`);
                }}
              >
                <Icon name="save" size={13} /> Save as preset…
              </button>
            ) : (
              <div className="save-preset-form">
                <input
                  type="text"
                  className="text-input"
                  value={presetName}
                  maxLength={48}
                  autoFocus
                  aria-label="Preset name"
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitPreset();
                    if (e.key === 'Escape') setSavingPreset(false);
                  }}
                />
                <button type="button" className="btn small primary" onClick={commitPreset}>
                  Save
                </button>
                <button type="button" className="btn small" onClick={() => setSavingPreset(false)}>
                  Cancel
                </button>
              </div>
            )}
            {presetStatus ? <div className="note preset-status">{presetStatus}</div> : null}
          </div>
        </>
      ) : (
        <>
          <SectionTitle>Coil</SectionTitle>
          <SliderField
            label="Radius"
            value={obj.radius * 1000}
            min={4}
            max={80}
            step={1}
            format={(v) => `${Math.round(v)} mm`}
            onChange={(v) => patchObject(obj.id, { radius: v / 1000 })}
          />
          <SliderField
            label="Turns"
            value={obj.turns}
            min={1}
            max={120}
            step={1}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => patchObject(obj.id, { turns: Math.round(v) })}
          />
          <SliderField
            label="Current"
            value={obj.current}
            min={-20}
            max={20}
            step={0.5}
            format={(v) => `${v.toFixed(1)} A`}
            onChange={(v) => patchObject(obj.id, { current: v })}
          />
          <div className="note">Equivalent moment N·I·πR² = {fmtMoment(mag)}</div>
        </>
      )}

      <SectionTitle>Direction (S → N)</SectionTitle>
      <SliderField
        label="Azimuth"
        value={Math.round(azimuthDeg)}
        min={-180}
        max={180}
        step={1}
        format={(v) => fmtDegrees(v)}
        onChange={(v) => setDirection(v, elevationDeg)}
      />
      <SliderField
        label="Elevation"
        value={Math.round(elevationDeg)}
        min={-90}
        max={90}
        step={1}
        format={(v) => fmtDegrees(v)}
        onChange={(v) => setDirection(azimuthDeg, v)}
      />

      <SectionTitle>Interaction</SectionTitle>
      <div className="stat-grid">
        <div className="stat">
          <span className="stat-k">Force on {obj.name}</span>
          <span className="stat-v">{fmtForce(Math.hypot(me.force[0], me.force[1], me.force[2]))}</span>
          <span className="stat-sub">{fmtForceVec(me.force)}</span>
        </div>
        <div className="stat">
          <span className="stat-k">Torque</span>
          <span className="stat-v">{fmtTorque(Math.hypot(me.torque[0], me.torque[1], me.torque[2]))}</span>
          <span className="stat-sub">at {fmtVecCm(obj.position)}</span>
        </div>
        <div className="stat">
          <span className="stat-k">Field from others</span>
          <span className="stat-v">{fmtField(Math.hypot(me.bExt[0], me.bExt[1], me.bExt[2]))}</span>
          <span className="stat-sub">at the object centre</span>
        </div>
      </div>
      <div className="note">Dipole approximation for forces: every object contributes its equivalent moment at its centre.</div>
    </>
  );
}
