import { useRef, useState } from 'react';
import { MU0 } from '../sim/constants';
import { BUILTIN_PRESETS, PRESET_GROUPS, isBuiltinPreset, parseUserPresets, presetMoment, presetVolume, serializeUserPresets } from '../model/presets';
import type { AnyPreset } from '../model/presets';
import { bodyLabel, objectLabel } from '../model/scene';
import { useStore } from '../model/store';
import { SectionTitle, SliderField } from './controls';
import { Icon } from './icons';

function presetSummary(p: AnyPreset): string {
  const m = presetMoment(p);
  if (isBuiltinPreset(p)) {
    const j = MU0 * (m / presetVolume(p));
    return `${p.material} · Br ${p.br.toFixed(2)} T · ${bodyLabel(p)} · |m| ${m.toFixed(2)} A·m² · J ${j.toFixed(2)} T`;
  }
  return `Custom · ${bodyLabel(p)} · |m| ${m.toFixed(2)} A·m²`;
}

export function SandboxPanel() {
  const objects = useStore((s) => s.objects);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const addMagnet = useStore((s) => s.addMagnet);
  const addCoil = useStore((s) => s.addCoil);
  const addPreset = useStore((s) => s.addPreset);
  const userPresets = useStore((s) => s.userPresets);
  const deleteUserPreset = useStore((s) => s.deleteUserPreset);
  const importUserPresets = useStore((s) => s.importUserPresets);
  const duplicateObject = useStore((s) => s.duplicateObject);
  const removeObject = useStore((s) => s.removeObject);
  const density = useStore((s) => s.view.density);
  const setView = useStore((s) => s.setView);
  const pending = useStore((s) => s.fieldLinesPending);

  const [presetId, setPresetId] = useState<string>(BUILTIN_PRESETS[0].id);
  const [presetNote, setPresetNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const allPresets: AnyPreset[] = [...BUILTIN_PRESETS, ...userPresets];
  const chosen = allPresets.find((p) => p.id === presetId) ?? BUILTIN_PRESETS[0];

  const exportPresets = (): void => {
    if (userPresets.length === 0) return;
    const blob = new Blob([serializeUserPresets(userPresets)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fing-magnets-presets.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setPresetNote(`Exported ${userPresets.length} saved preset${userPresets.length === 1 ? '' : 's'}.`);
  };

  const onImportFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const text = await file.text();
      const list = parseUserPresets(JSON.parse(text));
      const added = importUserPresets(list);
      setPresetNote(`Imported ${list.length} preset${list.length === 1 ? '' : 's'} (${added} new).`);
    } catch (err) {
      setPresetNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <div className="panel-head">
        <div>
          <h1>Sandbox</h1>
          <p>Place magnets and coils, then explore the field they share.</p>
        </div>
      </div>

      <div className="add-row">
        <button type="button" className="btn add" onClick={() => addMagnet()}>
          <Icon name="magnet" size={15} /> Magnet
        </button>
        <button type="button" className="btn add" onClick={() => addCoil()}>
          <Icon name="coil" size={15} /> Coil
        </button>
      </div>

      <SectionTitle>Presets</SectionTitle>
      <div className="preset-row">
        <select
          className="select preset-select"
          aria-label="Magnet preset"
          value={chosen.id}
          onChange={(e) => {
            setPresetId(e.target.value);
            setPresetNote(null);
          }}
        >
          {PRESET_GROUPS.map((g) => (
            <optgroup key={g.id} label={g.label}>
              {BUILTIN_PRESETS.filter((p) => p.group === g.id).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
          {userPresets.length > 0 ? (
            <optgroup label="Your presets">
              {userPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <button type="button" className="btn add preset-add" title="Add this preset to the workspace" onClick={() => addPreset(chosen.id)}>
          <Icon name="plus" size={15} /> Add
        </button>
      </div>
      <div className="note preset-note">{presetSummary(chosen)}</div>
      {isBuiltinPreset(chosen) && chosen.note ? <div className="note preset-note">{chosen.note}</div> : null}

      <div className="preset-tools">
        {!isBuiltinPreset(chosen) ? (
          <button
            type="button"
            className="link-btn danger"
            onClick={() => {
              deleteUserPreset(chosen.id);
              setPresetId(BUILTIN_PRESETS[0].id);
              setPresetNote('Preset deleted.');
            }}
          >
            <Icon name="trash" size={13} /> Delete “{chosen.name}”
          </button>
        ) : (
          <span className="note">Save any magnet as a preset from its inspector.</span>
        )}
        <span className="preset-io">
          <button type="button" className="link-btn" disabled={userPresets.length === 0} onClick={exportPresets} title="Download your presets as JSON">
            <Icon name="download" size={13} /> Export
          </button>
          <button type="button" className="link-btn" onClick={() => fileRef.current?.click()} title="Load presets from a JSON file">
            <Icon name="upload" size={13} /> Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            aria-label="Import presets from a JSON file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void onImportFile(f);
            }}
          />
        </span>
      </div>
      {presetNote ? <div className="note preset-status">{presetNote}</div> : null}

      <SectionTitle aside={`${objects.length} object${objects.length === 1 ? '' : 's'}`}>Objects</SectionTitle>
      {objects.length === 0 ? (
        <div className="empty">Nothing here yet. Add a magnet or a coil to see its field.</div>
      ) : (
        <div className="obj-list">
          {objects.map((o) => (
            <div
              key={o.id}
              role="button"
              tabIndex={0}
              className={`obj-row${o.id === selectedId ? ' selected' : ''}`}
              onClick={() => select(o.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  select(o.id);
                }
              }}
            >
              <span className={`obj-swatch ${o.kind}`}>
                <Icon name={o.kind === 'magnet' ? 'magnet' : 'coil'} size={15} />
              </span>
              <span className="obj-text">
                <span className="obj-name">{o.name}</span>
                <span className="obj-meta">{objectLabel(o)}</span>
              </span>
              <span className="obj-actions">
                <button
                  type="button"
                  className="icon-btn"
                  title="Duplicate"
                  aria-label={`Duplicate ${o.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateObject(o.id);
                  }}
                >
                  <Icon name="copy" size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  title="Delete"
                  aria-label={`Delete ${o.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeObject(o.id);
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <SectionTitle>Field lines</SectionTitle>
      <SliderField
        label="Seeds per object"
        value={density}
        min={6}
        max={30}
        step={1}
        format={(v) => `${Math.round(v)}`}
        onChange={(v) => setView({ density: Math.round(v) })}
      />
      <div className="note">
        {pending ? 'Tracing field lines…' : 'Traced in a worker, coloured by log |B|; cones show direction.'}
      </div>

      <SectionTitle>Model</SectionTitle>
      <div className="note">
        Dipole = ideal point dipole. Sphere = exact dipole (same exterior field). Bar, cube, disc and rod magnets =
        uniformly magnetised bodies with closed-form fields. Coil = thin circular loop, 48 Biot–Savart segments.
        Forces use the dipole approximation (each object as its equivalent moment at its centre).
      </div>
    </>
  );
}
