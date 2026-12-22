import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { FieldLineSet } from '../sim/fieldlines';
import { fieldColorFor, logRange } from './palette';

const MAX_ARROWS = 560;
const ARROW_SPACING = 0.085; // metres of arc length between direction cones
const ARROW_START = 0.04;
const ARROW_SIZE = 0.0082;

/**
 * Renders a FieldLineSet as one LineSegments2 batch (screen-space width, vertex colours from log |B|) plus
 * instanced cones that show the field direction along each polyline.
 */
export class FieldLinesLayer {
  readonly group = new THREE.Group();
  private readonly material: LineMaterial;
  private readonly cones: THREE.InstancedMesh;
  private readonly coneGeo: THREE.ConeGeometry;
  private line: LineSegments2 | null = null;

  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly dir = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scaleV = new THREE.Vector3();
  private readonly mat = new THREE.Matrix4();

  constructor() {
    this.material = new LineMaterial({
      linewidth: 2.2,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.material.resolution.set(1, 1);

    this.coneGeo = new THREE.ConeGeometry(1, 1, 6, 1);
    this.coneGeo.translate(0, 0.5, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xcfe6ff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.cones = new THREE.InstancedMesh(this.coneGeo, coneMat, MAX_ARROWS);
    this.cones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cones.frustumCulled = false;
    this.cones.count = 0;
    this.cones.renderOrder = 3;
    this.group.add(this.cones);
    this.group.renderOrder = 2;
  }

  /** Must be called whenever the canvas size changes (LineMaterial works in screen pixels). */
  setResolution(width: number, height: number): void {
    this.material.resolution.set(width, height);
  }

  update(set: FieldLineSet | null): void {
    if (this.line) {
      this.group.remove(this.line);
      this.line.geometry.dispose();
      this.line = null;
    }
    if (!set || set.vertexCount === 0 || set.lines.length === 0) {
      this.cones.count = 0;
      return;
    }

    const [lo, hi] = logRange(set.magnitudes);
    let segCount = 0;
    for (const l of set.lines) segCount += Math.max(0, l.count - 1);
    const positions = new Float32Array(segCount * 6);
    const colors = new Float32Array(segCount * 6);
    let o = 0;
    for (const line of set.lines) {
      for (let j = line.start; j < line.start + line.count - 1; j++) {
        for (let k = j; k <= j + 1; k++) {
          positions[o] = set.positions[3 * k];
          positions[o + 1] = set.positions[3 * k + 1];
          positions[o + 2] = set.positions[3 * k + 2];
          const c = fieldColorFor(set.magnitudes[k], lo, hi);
          colors[o] = c[0];
          colors[o + 1] = c[1];
          colors[o + 2] = c[2];
          o += 3;
        }
      }
    }
    const geom = new LineSegmentsGeometry();
    geom.setPositions(positions);
    geom.setColors(colors);
    const line = new LineSegments2(geom, this.material);
    line.computeLineDistances();
    line.frustumCulled = false;
    line.renderOrder = 2;
    this.group.add(line);
    this.line = line;

    // Direction cones at roughly even arc-length spacing along each polyline.
    let count = 0;
    for (const lineRange of set.lines) {
      let travelled = 0;
      let next = ARROW_START + (lineRange.start % 3) * 0.012; // de-synchronise seeds a little
      for (let j = lineRange.start; j < lineRange.start + lineRange.count - 1 && count < MAX_ARROWS; j++) {
        const ax = set.positions[3 * j];
        const ay = set.positions[3 * j + 1];
        const az = set.positions[3 * j + 2];
        const bx = set.positions[3 * j + 3];
        const by = set.positions[3 * j + 4];
        const bz = set.positions[3 * j + 5];
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dy, dz);
        if (!(segLen > 1e-9)) continue;
        while (next <= travelled + segLen && count < MAX_ARROWS) {
          const f = (next - travelled) / segLen;
          this.pos.set(ax + dx * f, ay + dy * f, az + dz * f);
          this.dir.set(dx / segLen, dy / segLen, dz / segLen);
          this.quat.setFromUnitVectors(this.up, this.dir);
          this.scaleV.set(ARROW_SIZE * 0.3, ARROW_SIZE, ARROW_SIZE * 0.3);
          this.mat.compose(this.pos, this.quat, this.scaleV);
          this.cones.setMatrixAt(count, this.mat);
          count++;
          next += ARROW_SPACING;
        }
        travelled += segLen;
      }
    }
    this.cones.count = count;
    this.cones.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    if (this.line) {
      this.group.remove(this.line);
      this.line.geometry.dispose();
      this.line = null;
    }
    this.material.dispose();
    this.coneGeo.dispose();
    (this.cones.material as THREE.Material).dispose();
    this.cones.dispose();
  }
}
