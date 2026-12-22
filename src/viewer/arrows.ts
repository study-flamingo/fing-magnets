import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';
import type { RGB } from './palette';

export interface ArrowItem {
  origin: Vec3;
  /** Direction (any length); zero vectors are skipped. */
  vector: Vec3;
  /** Visual length in scene units (m). */
  length?: number;
  color?: RGB;
}

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * A batch of arrows drawn with two InstancedMeshes (a unit shaft and a unit head, both pointing along +Y from
 * their origin). Cheap to update every solver progress tick: only instance matrices and colours are rewritten.
 */
export class ArrowBatch {
  readonly group = new THREE.Group();
  private readonly shafts: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly radius: number;

  private readonly dir = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scaleV = new THREE.Vector3();
  private readonly mat = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor(capacity: number, opts: { radius: number; opacity?: number; depthTest?: boolean; additive?: boolean }) {
    this.capacity = capacity;
    this.radius = opts.radius;
    const shaftGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    shaftGeo.translate(0, 0.5, 0);
    const headGeo = new THREE.ConeGeometry(1, 1, 12, 1);
    headGeo.translate(0, 0.5, 0);
    const makeMat = () =>
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: opts.opacity ?? 0.95,
        depthWrite: false,
        depthTest: opts.depthTest ?? true,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
      });
    this.shafts = new THREE.InstancedMesh(shaftGeo, makeMat(), capacity);
    this.heads = new THREE.InstancedMesh(headGeo, makeMat(), capacity);
    for (const mesh of [this.shafts, this.heads]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  set(items: readonly ArrowItem[]): void {
    const n = Math.min(items.length, this.capacity);
    let drawn = 0;
    for (let i = 0; i < items.length && drawn < n; i++) {
      const it = items[i];
      const vx = it.vector[0];
      const vy = it.vector[1];
      const vz = it.vector[2];
      const mag = Math.hypot(vx, vy, vz);
      const L = it.length ?? 0.05;
      if (!(mag > 1e-30) || !(L > 0.002)) continue;
      this.dir.set(vx / mag, vy / mag, vz / mag);
      this.quat.setFromUnitVectors(UP, this.dir);
      const headLen = Math.min(L * 0.34, 0.028);
      const shaftLen = Math.max(L - headLen, 1e-4);
      const r = this.radius;

      this.pos.set(it.origin[0], it.origin[1], it.origin[2]);
      this.scaleV.set(r, shaftLen, r);
      this.mat.compose(this.pos, this.quat, this.scaleV);
      this.shafts.setMatrixAt(drawn, this.mat);

      this.pos.set(
        it.origin[0] + this.dir.x * shaftLen,
        it.origin[1] + this.dir.y * shaftLen,
        it.origin[2] + this.dir.z * shaftLen,
      );
      this.scaleV.set(r * 2.5, headLen, r * 2.5);
      this.mat.compose(this.pos, this.quat, this.scaleV);
      this.heads.setMatrixAt(drawn, this.mat);

      if (it.color) {
        this.color.setRGB(it.color[0], it.color[1], it.color[2]);
        this.shafts.setColorAt(drawn, this.color);
        this.heads.setColorAt(drawn, this.color);
      }
      drawn++;
    }
    // Hide unused instances.
    for (let i = drawn; i < n; i++) {
      this.shafts.setMatrixAt(i, ZERO);
      this.heads.setMatrixAt(i, ZERO);
    }
    this.shafts.count = drawn;
    this.heads.count = drawn;
    this.shafts.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    if (this.shafts.instanceColor) this.shafts.instanceColor.needsUpdate = true;
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.shafts, this.heads]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
