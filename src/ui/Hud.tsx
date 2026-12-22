import { useStore } from '../model/store';
import { fmtFieldParts, fmtFieldVec, fmtVecCm } from '../model/units';

export function ProbeHud() {
  const enabled = useStore((s) => s.view.probe);
  const probe = useStore((s) => s.probe);
  if (!enabled) return null;
  let big: { value: string; unit: string } | null = null;
  if (probe) {
    const b = Math.hypot(probe.field[0], probe.field[1], probe.field[2]);
    big = fmtFieldParts(b);
  }
  return (
    <div className="hud glass" aria-live="off">
      <div className="hud-title">
        <span>Probe</span>
        <span className="hud-hint">{probe ? 'on the plane' : 'move over the plane'}</span>
      </div>
      {probe && big ? (
        <>
          <div className="hud-big">
            {big.value}
            <span>{big.unit}</span>
          </div>
          <div className="hud-row">B {fmtFieldVec(probe.field)}</div>
          <div className="hud-row muted">at {fmtVecCm(probe.point)}</div>
        </>
      ) : (
        <div className="hud-row muted">Point at the workspace to read the field there.</div>
      )}
    </div>
  );
}

export function HintBar() {
  const mode = useStore((s) => s.mode);
  const tool = useStore((s) => s.tool);
  let text: string;
  if (mode === 'sandbox') {
    text = 'Left-drag orbit · Right-drag pan · Scroll zoom · Click to select · G move · R rotate · 0 reset view';
  } else if (tool === 'draw') {
    text = 'Drag on the plane to draw a target vector · Right-drag orbit · Scroll zoom · Esc to stop drawing';
  } else {
    text = 'Pick a pattern or enable Draw targets · Right-drag orbit · Scroll zoom · Click an object to select';
  }
  return <div className="hintbar glass">{text}</div>;
}
