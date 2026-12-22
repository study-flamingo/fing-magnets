import { effectiveMagnets } from '../sim/inverse';
import type { PatternKind } from '../model/patterns';
import { TARGET_PLANES } from '../model/patterns';
import { isResultStale, useStore, MAX_BUDGET } from '../model/store';
import { fmtField, fmtMs, fmtPercent } from '../model/units';
import { SectionTitle, Segmented, SliderField } from './controls';
import { Icon } from './icons';

const PATTERNS: readonly { kind: PatternKind; label: string; hint: string }[] = [
  { kind: 'uniform', label: 'Uniform +X', hint: '2 mT along +X everywhere' },
  { kind: 'dipole', label: 'Dipole', hint: 'Field of a dipole at the origin along +Y' },
  { kind: 'radial', label: 'Radial', hint: '2 mT pointing away from the centre' },
  { kind: 'vortex', label: 'Vortex', hint: '2 mT circulating around the plane normal' },
];

function Sparkline({ values }: { values: number[] }) {
  if (values.length === 0) return <div className="spark empty" aria-hidden="true" />;
  const pts = values.length === 1 ? [values[0], values[0]] : values;
  const w = 100;
  const h = 36;
  const pad = 3;
  const n = pts.length;
  const lo = Math.max(0, Math.min(...pts) - 2);
  const y = (v: number) => h - pad - (Math.max(0, Math.min(100, v) - lo) / Math.max(1, 100 - lo)) * (h - 2 * pad);
  const coords = pts.map((v, i) => `${((i / (n - 1)) * w).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${h} ${coords} ${w},${h}`} />
      <polyline points={coords} />
    </svg>
  );
}

export function DesignPanel() {
  const targets = useStore((s) => s.targets);
  const plane = useStore((s) => s.targetPlane);
  const setPlane = useStore((s) => s.setTargetPlane);
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const applyPattern = useStore((s) => s.applyPattern);
  const removeLastTarget = useStore((s) => s.removeLastTarget);
  const clearTargets = useStore((s) => s.clearTargets);
  const solver = useStore((s) => s.solver);
  const setBudget = useStore((s) => s.setBudget);
  const runFit = useStore((s) => s.runFit);
  const cancelFit = useStore((s) => s.cancelFit);
  const applySolution = useStore((s) => s.applySolution);
  const stale = useStore(isResultStale);

  const running = solver.status === 'running';
  const result = solver.result;
  const prog = solver.progressed;
  const done = solver.status === 'done' && result !== null;
  const pct = prog ? Math.min(100, Math.round((prog.totalIteration / Math.max(1, prog.iterations * prog.restarts)) * 100)) : 0;
  const effectiveCount = result ? effectiveMagnets(result.magnets).length : 0;

  return (
    <>
      <div className="panel-head">
        <div>
          <h1>Design a field</h1>
          <p>Paint target vectors on a plane. The solver places magnets to match them.</p>
        </div>
      </div>

      <SectionTitle aside={`${targets.length} sample${targets.length === 1 ? '' : 's'}`}>Targets</SectionTitle>
      <div className="row-between">
        <span className="row-label">Plane</span>
        <Segmented
          small
          options={TARGET_PLANES.map((p) => ({ id: p.id, label: p.label }))}
          value={plane}
          onChange={(v) => setPlane(v)}
        />
      </div>
      <div className="tool-row">
        <button
          type="button"
          className={`btn tool${tool === 'draw' ? ' active' : ''}`}
          aria-pressed={tool === 'draw'}
          onClick={() => setTool(tool === 'draw' ? 'select' : 'draw')}
        >
          <Icon name="brush" size={15} /> {tool === 'draw' ? 'Drawing arrows…' : 'Draw targets'}
        </button>
        <button
          type="button"
          className="icon-btn bordered"
          title="Remove last target"
          aria-label="Remove last target"
          disabled={targets.length === 0}
          onClick={() => removeLastTarget()}
        >
          <Icon name="undo" size={15} />
        </button>
        <button
          type="button"
          className="icon-btn bordered danger"
          title="Clear all targets"
          aria-label="Clear all targets"
          disabled={targets.length === 0}
          onClick={() => clearTargets()}
        >
          <Icon name="trash" size={15} />
        </button>
      </div>
      {tool === 'draw' ? (
        <div className="note accent">
          Drag on the plane: direction = field direction, length = strength (10 cm ≈ 8 mT). Right-drag orbits.
        </div>
      ) : null}

      <SectionTitle>Patterns</SectionTitle>
      <div className="pattern-grid">
        {PATTERNS.map((p) => (
          <button key={p.kind} type="button" className="btn pattern" title={p.hint} onClick={() => applyPattern(p.kind)}>
            {p.label}
          </button>
        ))}
      </div>

      <SectionTitle>Magnet budget</SectionTitle>
      <SliderField
        label="Up to"
        value={solver.budget}
        min={1}
        max={MAX_BUDGET}
        step={1}
        format={(v) => `${Math.round(v)} magnet${Math.round(v) === 1 ? '' : 's'}`}
        onChange={(v) => setBudget(Math.round(v))}
      />

      <div className="fit-actions">
        {running ? (
          <button type="button" className="btn grow stop" onClick={() => cancelFit()}>
            <Icon name="stop" size={14} /> Stop
          </button>
        ) : (
          <>
            <button type="button" className="btn primary grow" onClick={() => void runFit()}>
              <Icon name="play" size={14} /> {done ? 'Run again' : 'Run fit'}
            </button>
            {result ? (
              <button
                type="button"
                className="btn bordered"
                title="Re-roll with a new seed"
                aria-label="Re-roll with a new seed"
                onClick={() => void runFit()}
              >
                <Icon name="dice" size={16} />
              </button>
            ) : null}
          </>
        )}
      </div>

      {solver.status === 'error' && solver.error ? <div className="notice error">{solver.error}</div> : null}

      {running && prog ? (
        <div className="result-card running">
          <div className="result-top">
            <span className="eyebrow">Fitting…</span>
            <span className="muted">
              restart {prog.restart + 1}/{prog.restarts} · {pct}%
            </span>
          </div>
          <div className="result-fit">
            {prog.fit.toFixed(1)}
            <span>%</span>
          </div>
          <div className="result-sub">best fit so far · RMS error {fmtField(prog.rmsErrorT)}</div>
          <Sparkline values={solver.history} />
          <div className="progress">
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : null}

      {running && !prog ? (
        <div className="result-card running">
          <div className="result-top">
            <span className="eyebrow">Fitting…</span>
            <span className="muted">starting</span>
          </div>
          <div className="progress">
            <span style={{ width: '8%' }} />
          </div>
        </div>
      ) : null}

      {done && result ? (
        <div className="result-card">
          <div className="result-top">
            <span className="eyebrow">Fit</span>
            <span className="muted">
              seed {result.seed}
              {result.cancelled ? ' · stopped early' : ''}
            </span>
          </div>
          <div className="result-fit">
            {result.fit.toFixed(1)}
            <span>%</span>
          </div>
          <div className="result-sub">
            RMS error {fmtField(result.rmsErrorT)} · target RMS {fmtField(result.rmsTargetT)}
          </div>
          <Sparkline values={solver.history} />
          {stale ? <div className="notice warn">Targets changed since this fit — run it again.</div> : null}
          {solver.message ? <div className="notice">{solver.message}</div> : null}
          <div className="result-meta">
            {effectiveCount} active magnet{effectiveCount === 1 ? '' : 's'} · {result.restarts} restart
            {result.restarts === 1 ? '' : 's'} × {result.iterations} iterations · {fmtPercent(result.fit)} fit
            {result.ms > 0 ? ` · ${fmtMs(result.ms)}` : ''}
          </div>
          <button type="button" className="btn amber" disabled={stale} onClick={() => applySolution()}>
            Apply to Sandbox →
          </button>
        </div>
      ) : null}

      {targets.length === 0 && solver.status !== 'running' ? (
        <div className="empty">
          No targets yet. Pick a pattern above, or enable <strong>Draw targets</strong> and drag on the plane.
        </div>
      ) : null}

      <div className="note">
        Best effort: seeded multi-start local optimisation over point dipoles (at most the budget). The fit
        percentage and RMS error are residuals on the sampled targets — not a guarantee about the rest of space.
      </div>
    </>
  );
}
