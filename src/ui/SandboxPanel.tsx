import { objectLabel } from '../model/scene';
import { useStore } from '../model/store';
import { SectionTitle, SliderField } from './controls';
import { Icon } from './icons';

export function SandboxPanel() {
  const objects = useStore((s) => s.objects);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const addMagnet = useStore((s) => s.addMagnet);
  const addCoil = useStore((s) => s.addCoil);
  const duplicateObject = useStore((s) => s.duplicateObject);
  const removeObject = useStore((s) => s.removeObject);
  const density = useStore((s) => s.view.density);
  const setView = useStore((s) => s.setView);
  const pending = useStore((s) => s.fieldLinesPending);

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
        Magnet = point dipole (exact only in the far field). Coil = thin circular loop, 48 Biot–Savart segments.
        Forces use the dipole approximation.
      </div>
    </>
  );
}
