import { useMemo } from 'react';
import { effectiveMagnets } from '../sim/inverse';
import { achievedMagnets, isResultStale, useStore } from '../model/store';
import { fmtMoment, fmtVecCm } from '../model/units';
import { Icon } from './icons';

export function SolutionPanel() {
  const solver = useStore((s) => s.solver);
  const stale = useStore(isResultStale);
  const magnets = useStore(achievedMagnets);
  const eff = useMemo(() => (magnets ? effectiveMagnets(magnets) : []), [magnets]);

  if (!magnets || eff.length === 0) return null;
  const live = solver.status === 'running';

  return (
    <>
      <div className="panel-head">
        <div>
          <div className="eyebrow">{live ? 'Live preview' : 'Solver output'}</div>
          <h1>Solution magnets</h1>
        </div>
      </div>
      <div className="legend">
        <span className="legend-item">
          <span className="legend-dot target" /> target field
        </span>
        <span className="legend-item">
          <span className="legend-dot achieved" /> produced field
        </span>
      </div>
      <div className="obj-list">
        {eff.map((m, i) => (
          <div key={i} className="obj-row static">
            <span className="obj-swatch magnet">
              <Icon name="magnet" size={15} />
            </span>
            <span className="obj-text">
              <span className="obj-name">S{i + 1}</span>
              <span className="obj-meta">
                {fmtVecCm(m.position)} · m {fmtMoment(Math.hypot(m.moment[0], m.moment[1], m.moment[2]))}
              </span>
            </span>
          </div>
        ))}
      </div>
      {stale && !live ? <div className="notice warn">This solution belongs to the previous target set.</div> : null}
      <div className="note">
        {live
          ? 'Best configuration found so far while the solver runs.'
          : 'Each magnet is a point dipole drawn as a bar; the bar length grows with |m|^(1/3).'}
      </div>
    </>
  );
}
