import { useMemo } from 'react';
import { magnetEquivalentSide, objectDirection, objectMomentMagnitude } from '../model/scene';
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
import { anglesFromDir, dirFromAngles } from '../sim/vec';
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

  const forces = useMemo(() => interactions(sourcesFor(objects)), [objects]);
  const obj = objects.find((o) => o.id === selectedId) ?? null;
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

  return (
    <>
      <div className="panel-head inspector-head">
        <div>
          <div className="eyebrow">{obj.kind === 'magnet' ? 'Magnet' : 'Current coil'}</div>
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
          <SectionTitle>Magnetisation</SectionTitle>
          <SliderField
            label="Moment |m|"
            value={Math.min(mag, 8)}
            min={0.05}
            max={8}
            step={0.05}
            format={(v) => fmtMoment(v)}
            onChange={setMomentMagnitude}
          />
          <div className="note">≈ {fmtSig(magnetEquivalentSide(mag) * 100, 2)} cm N42 cube-equivalent (display hint)</div>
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
      <div className="note">Dipole approximation for forces; coils act as their equivalent dipole.</div>
    </>
  );
}
