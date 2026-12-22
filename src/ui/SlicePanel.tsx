import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { FIELD_COLOR_STOPS } from '../model/colormap';
import { magnetShape, objectBodySize, objectHeight, objectRadius } from '../model/scene';
import type { SceneObject } from '../model/scene';
import { SLICE_RESOLUTION, sourcesFor, useStore } from '../model/store';
import { fieldAt } from '../sim/field';
import { SLICE_AXES, sliceBasis, slicePoint } from '../sim/slice';
import type { SliceAxis } from '../sim/slice';
import { fmtField, fmtFieldParts, fmtFieldVec, fmtVecCm } from '../model/units';
import { Segmented, SliderField, ToggleChip } from './controls';
import { Icon } from './icons';

const LEGEND_GRADIENT = `linear-gradient(90deg, ${FIELD_COLOR_STOPS.map(
  ([t, c]) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},1) ${(t * 100).toFixed(0)}%`,
).join(', ')})`;

function markerExtent(o: SceneObject): number {
  if (o.kind === 'coil') return o.radius * 1.15;
  const shape = magnetShape(o);
  if (shape === 'cuboid') {
    const s = objectBodySize(o);
    return 0.5 * Math.hypot(s[0], s[1], s[2]);
  }
  if (shape === 'cylinder') return Math.hypot(objectRadius(o), objectHeight(o) / 2);
  if (shape === 'sphere') return objectRadius(o);
  return 0.03;
}

/**
 * Slice window: a 2D view of the field on a cut plane — |B| heat map, in-plane streamlines, projected object
 * markers and a hover readout. Also toggles whether the painted plane is shown in the 3D scene.
 */
export function SlicePanel() {
  const slice = useStore((s) => s.slice);
  const setSlice = useStore((s) => s.setSlice);
  const objects = useStore((s) => s.objects);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ fx: number; fy: number; u: number; v: number } | null>(null);

  const { axis, offset, streamlines, show3d, open, result, rgba, pending } = slice;
  const h = result?.halfExtent ?? 0.2;
  const basis = useMemo(() => sliceBasis(axis), [axis]);

  // Paint heat map + streamlines into the canvas whenever the worker result changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !result || !rgba) return;
    const res = result.resolution;
    if (canvas.width !== res || canvas.height !== res) {
      canvas.width = res;
      canvas.height = res;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, res, res);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), res, res), 0, 0);
    if (streamlines && result.lineRanges.length > 0) {
      const { e1, e2, normal } = sliceBasis(result.axis);
      const cx = normal[0] * result.offset;
      const cy = normal[1] * result.offset;
      const cz = normal[2] * result.offset;
      const span = 2 * result.halfExtent;
      ctx.strokeStyle = 'rgba(236,246,255,0.62)';
      ctx.lineWidth = 1;
      ctx.lineJoin = 'round';
      for (const l of result.lineRanges) {
        ctx.beginPath();
        for (let j = l.start; j < l.start + l.count; j++) {
          const dx = result.streamlines[3 * j] - cx;
          const dy = result.streamlines[3 * j + 1] - cy;
          const dz = result.streamlines[3 * j + 2] - cz;
          const u = dx * e1[0] + dy * e1[1] + dz * e1[2];
          const v = dx * e2[0] + dy * e2[1] + dz * e2[2];
          const x = (u / span + 0.5) * res;
          const y = (0.5 - v / span) * res;
          if (j === l.start) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }, [result, rgba, streamlines]);

  // Hover probe: field at the plane point under the cursor (recomputed when the scene changes).
  const hoverField = useMemo(() => {
    if (!hover || !open) return null;
    const point = slicePoint({ axis, offset }, hover.u, hover.v);
    return { point, field: fieldAt(sourcesFor(objects), point) };
  }, [hover, open, axis, offset, objects]);

  const onMove = (e: ReactMouseEvent<HTMLCanvasElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
    setHover({ fx, fy, u: (fx - 0.5) * 2 * h, v: (0.5 - fy) * 2 * h });
  };

  // Projected object markers (DOM dots so labels stay crisp at any canvas resolution).
  const markers = objects.map((o) => {
    const d: [number, number, number] = [o.position[0] - basis.normal[0] * offset, o.position[1] - basis.normal[1] * offset, o.position[2] - basis.normal[2] * offset];
    const u = d[0] * basis.e1[0] + d[1] * basis.e1[1] + d[2] * basis.e1[2];
    const v = d[0] * basis.e2[0] + d[1] * basis.e2[1] + d[2] * basis.e2[2];
    const dn = d[0] * basis.normal[0] + d[1] * basis.normal[1] + d[2] * basis.normal[2];
    const ext = markerExtent(o);
    const left = (u / (2 * h) + 0.5) * 100;
    const top = (0.5 - v / (2 * h)) * 100;
    const inView = left >= 0 && left <= 100 && top >= 0 && top <= 100;
    return { id: o.id, name: o.name, left, top, inView, on: Math.abs(dn) <= ext + 0.002 };
  });

  const big = hoverField ? fmtFieldParts(Math.hypot(hoverField.field[0], hoverField.field[1], hoverField.field[2])) : null;
  const normalComponent = hoverField
    ? hoverField.field[0] * basis.normal[0] + hoverField.field[1] * basis.normal[1] + hoverField.field[2] * basis.normal[2]
    : 0;

  return (
    <aside className="slice-panel glass" aria-label="Slice view">
      <div className="slice-head">
        <span className="eyebrow">
          <Icon name="slice" size={13} /> Slice view
        </span>
        <button type="button" className="icon-btn" title="Close slice view" aria-label="Close slice view" onClick={() => setSlice({ open: false })}>
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="slice-stage">
        <div className="slice-canvas-wrap" style={{ aspectRatio: '1 / 1' }}>
          <canvas
            ref={canvasRef}
            className="slice-canvas"
            width={SLICE_RESOLUTION}
            height={SLICE_RESOLUTION}
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          />
          {markers.map(
            (m) =>
              m.inView && (
                <span
                  key={m.id}
                  className={`slice-marker${m.on ? ' on' : ''}`}
                  style={{ left: `${m.left}%`, top: `${m.top}%` }}
                  title={`${m.name}${m.on ? ' — intersects the plane' : ''}`}
                >
                  <span className="slice-dot" />
                  <span className="slice-marker-label">{m.name}</span>
                </span>
              ),
          )}
          {hover && (
            <span className="slice-crosshair" style={{ left: `${hover.fx * 100}%`, top: `${hover.fy * 100}%` }} />
          )}
          {pending && <div className="slice-pending">sampling…</div>}
        </div>
      </div>

      <div className="slice-controls">
        <div className="slice-row">
          <span className="slice-label">Normal</span>
          <Segmented
            small
            options={SLICE_AXES.map((a) => ({ id: a.id, label: a.label, title: a.hint }))}
            value={axis}
            onChange={(v: SliceAxis) => setSlice({ axis: v })}
          />
        </div>
        <SliderField
          label="Plane position"
          value={Math.round(offset * 1000) / 10}
          min={-20}
          max={20}
          step={0.5}
          format={(v) => `${v.toFixed(1)} cm`}
          onChange={(v) => setSlice({ offset: v / 100 })}
        />
        <div className="slice-row toggles">
          <ToggleChip active={streamlines} onClick={() => setSlice({ streamlines: !streamlines })} title="In-plane streamlines">
            <Icon name="wave" size={14} /> <span className="chip-label">Streamlines</span>
          </ToggleChip>
          <ToggleChip active={show3d} onClick={() => setSlice({ show3d: !show3d })} title="Show the painted plane in the 3D scene">
            <Icon name="cube" size={14} /> <span className="chip-label">In 3D</span>
          </ToggleChip>
        </div>
      </div>

      {result && rgba && (
        <div className="slice-legend">
          <div className="slice-legend-bar" style={{ background: LEGEND_GRADIENT }} />
          <div className="slice-legend-ends">
            <span>{fmtField(10 ** result.lo)}</span>
            <span>|B| on the plane</span>
            <span>{fmtField(10 ** result.hi)}</span>
          </div>
        </div>
      )}

      <div className="slice-readout">
        {hoverField && big ? (
          <>
            <div className="slice-readout-main">
              <span className="slice-readout-big">
                {big.value}
                <small>{big.unit}</small>
              </span>
              <span className="slice-readout-vec">B {fmtFieldVec(hoverField.field)}</span>
            </div>
            <div className="slice-readout-sub">
              B<sub>normal</sub> {fmtField(normalComponent)} · at {fmtVecCm(hoverField.point)}
            </div>
          </>
        ) : (
          <div className="slice-readout-sub muted">Hover the window to read B on the plane. Markers are objects; bright ones intersect the cut.</div>
        )}
      </div>
    </aside>
  );
}
