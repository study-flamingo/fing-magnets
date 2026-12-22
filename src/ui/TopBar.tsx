import { useStore } from '../model/store';
import { getViewport } from '../viewer/mount';
import { ToggleChip } from './controls';
import { Icon } from './icons';

export function TopBar() {
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const sliceOpen = useStore((s) => s.slice.open);
  const setSlice = useStore((s) => s.setSlice);

  return (
    <header className="topbar">
      <div className="brand glass">
        <span className="brand-mark">
          <Icon name="magnet" size={18} />
        </span>
        <span className="brand-text">
          <span className="brand-name">F-ing Magnets!</span>
          <span className="brand-sub">(How Do They Work?)</span>
        </span>
      </div>

      <nav className="mode-switch glass" aria-label="Mode">
        <button type="button" className={mode === 'sandbox' ? 'active' : ''} onClick={() => setMode('sandbox')}>
          <Icon name="cube" size={15} /> Sandbox
        </button>
        <button type="button" className={mode === 'design' ? 'active' : ''} onClick={() => setMode('design')}>
          <Icon name="target" size={15} /> Design
        </button>
      </nav>

      <div className="top-right">
        <div className="glass chip-group">
          <ToggleChip
            active={view.fieldLines}
            onClick={() => setView({ fieldLines: !view.fieldLines })}
            title="Show field lines"
          >
            <Icon name="wave" size={15} /> <span className="chip-label">Field lines</span>
          </ToggleChip>
          <ToggleChip
            active={view.probe}
            onClick={() => setView({ probe: !view.probe })}
            title="Probe the field on the plane"
          >
            <Icon name="crosshair" size={15} /> <span className="chip-label">Probe</span>
          </ToggleChip>
          {mode === 'sandbox' ? (
            <ToggleChip
              active={view.forces}
              onClick={() => setView({ forces: !view.forces })}
              title="Show forces between objects"
            >
              <Icon name="bolt" size={15} /> <span className="chip-label">Forces</span>
            </ToggleChip>
          ) : null}
          <ToggleChip
            active={sliceOpen}
            onClick={() => setSlice({ open: !sliceOpen })}
            title="Slice view: field map on a cut plane"
          >
            <Icon name="slice" size={15} /> <span className="chip-label">Slice</span>
          </ToggleChip>
        </div>
        <button
          type="button"
          className="chip glass icon-only"
          title="Reset view (0)"
          aria-label="Reset view"
          onClick={() => getViewport()?.resetView()}
        >
          <Icon name="home" size={16} />
        </button>
      </div>
    </header>
  );
}
