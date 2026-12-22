import { useEffect, useRef } from 'react';
import { useStore } from '../model/store';
import { mountViewport } from '../viewer/mount';
import { DesignPanel } from './DesignPanel';
import { HintBar, ProbeHud } from './Hud';
import { Inspector } from './Inspector';
import { SandboxPanel } from './SandboxPanel';
import { SlicePanel } from './SlicePanel';
import { SolutionPanel } from './SolutionPanel';
import { TopBar } from './TopBar';

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mode = useStore((s) => s.mode);
  const selectedId = useStore((s) => s.selectedId);
  const objects = useStore((s) => s.objects);
  const sliceOpen = useStore((s) => s.slice.open);
  const hasSelection = selectedId !== null && objects.some((o) => o.id === selectedId);
  const hasSolution = useStore((s) => s.solver.result !== null || s.solver.progressed !== null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const mounted = mountViewport(el);
    return () => mounted.dispose();
  }, []);

  return (
    <div className={`app${sliceOpen ? ' slice-open' : ''}`}>
      <div className="viewport" ref={containerRef} />
      <TopBar />
      <aside className="panel panel-left">{mode === 'sandbox' ? <SandboxPanel /> : <DesignPanel />}</aside>
      {mode === 'sandbox' && hasSelection ? (
        <aside className="panel panel-right">
          <Inspector />
        </aside>
      ) : null}
      {mode === 'design' && hasSolution ? (
        <aside className="panel panel-right">
          <SolutionPanel />
        </aside>
      ) : null}
      {sliceOpen ? <SlicePanel /> : null}
      <ProbeHud />
      <HintBar />
    </div>
  );
}
