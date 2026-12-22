import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { magnetHandleLength, magnetShape, objectBodySize, objectHeight, objectRadius } from '../model/scene';
import type { SceneObject } from '../model/scene';
import { frameFromAxis, normalize } from '../sim/vec';

/** Objects are built in a local frame with the magnetic axis along +Y; the group quaternion orients them. */

const NORTH_COLOR = 0xff5c61;
const SOUTH_COLOR = 0x4b8dff;
const COIL_COLOR = 0xd98a4a;

const magnetMats = new Map<number, THREE.MeshStandardMaterial>();
function magnetMaterial(color: number): THREE.MeshStandardMaterial {
  let mat = magnetMats.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: color === NORTH_COLOR ? 0.16 : 0.14,
      roughness: 0.38,
      metalness: 0.3,
    });
    magnetMats.set(color, mat);
  }
  return mat;
}

let coilMat: THREE.MeshStandardMaterial | null = null;
function coilMaterial(): THREE.MeshStandardMaterial {
  if (!coilMat) {
    coilMat = new THREE.MeshStandardMaterial({
      color: COIL_COLOR,
      emissive: 0x6b3410,
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.8,
    });
  }
  return coilMat;
}

let axisLineMat: THREE.LineBasicMaterial | null = null;
function axisLineMaterial(): THREE.LineBasicMaterial {
  if (!axisLineMat) axisLineMat = new THREE.LineBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.5 });
  return axisLineMat;
}

let axisConeMat: THREE.MeshBasicMaterial | null = null;
function axisConeMaterial(): THREE.MeshBasicMaterial {
  if (!axisConeMat) axisConeMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.85 });
  return axisConeMat;
}

/** Geometry-affecting signature: when it changes, the mesh children are rebuilt. */
export function geometrySignature(obj: SceneObject): string {
  if (obj.kind === 'magnet') {
    const shape = magnetShape(obj);
    if (shape === 'dipole') {
      const m = Math.hypot(obj.moment[0], obj.moment[1], obj.moment[2]);
      return `dip:${m.toFixed(2)}`;
    }
    if (shape === 'sphere') return `sph:${objectRadius(obj).toFixed(4)}`;
    if (shape === 'cuboid') {
      const s = objectBodySize(obj);
      return `box:${s[0].toFixed(4)}:${s[1].toFixed(4)}:${s[2].toFixed(4)}`;
    }
    return `cyl:${objectRadius(obj).toFixed(4)}:${objectHeight(obj).toFixed(4)}`;
  }
  return `coil:${obj.radius.toFixed(4)}:${obj.turns}`;
}

function disposeGeometries(node: THREE.Object3D): void {
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

/** Two-tone magnet body: red north half above the centre, blue south half below (local +Y = north). */
function addBodyHalves(group: THREE.Group, northGeo: THREE.BufferGeometry, southGeo: THREE.BufferGeometry, halfOffsetY: number): void {
  const north = new THREE.Mesh(northGeo, magnetMaterial(NORTH_COLOR));
  north.position.y = halfOffsetY;
  const south = new THREE.Mesh(southGeo, magnetMaterial(SOUTH_COLOR));
  south.position.y = -halfOffsetY;
  group.add(north, south);
}

function populate(group: THREE.Group, obj: SceneObject): void {
  for (const child of [...group.children]) {
    group.remove(child);
    disposeGeometries(child);
  }
  if (obj.kind === 'magnet') {
    const shape = magnetShape(obj);
    if (shape === 'dipole') {
      const m = Math.hypot(obj.moment[0], obj.moment[1], obj.moment[2]);
      const L = magnetHandleLength(m);
      const w = Math.min(0.026, Math.max(0.009, L * 0.27));
      const half = L / 2;
      const geo = new RoundedBoxGeometry(w, half, w, 2, w * 0.2);
      addBodyHalves(group, geo, new RoundedBoxGeometry(w, half, w, 2, w * 0.2), half / 2);
    } else if (shape === 'sphere') {
      const R = Math.max(0.003, objectRadius(obj));
      const northGeo = new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
      const southGeo = new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      addBodyHalves(group, northGeo, southGeo, 0);
    } else if (shape === 'cuboid') {
      const s = objectBodySize(obj);
      const sx = Math.max(0.0015, s[0]);
      const sy = Math.max(0.0015, s[1]);
      const sz = Math.max(0.0015, s[2]);
      const minDim = Math.min(sx, sy / 2, sz);
      const radius = Math.max(0.0003, Math.min(0.0009, minDim * 0.18));
      addBodyHalves(group, new RoundedBoxGeometry(sx, sy / 2, sz, 2, radius), new RoundedBoxGeometry(sx, sy / 2, sz, 2, radius), sy / 4);
    } else {
      const R = Math.max(0.0015, objectRadius(obj));
      const h = Math.max(0.001, objectHeight(obj));
      const geo = new THREE.CylinderGeometry(R, R, h / 2, 40, 1);
      addBodyHalves(group, geo, new THREE.CylinderGeometry(R, R, h / 2, 40, 1), h / 4);
    }
  } else {
    const R = Math.max(0.003, obj.radius);
    const tube = Math.min(0.0045, Math.max(0.0016, R * 0.085));
    const torus = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 12, 72), coilMaterial());
    torus.rotation.x = Math.PI / 2; // torus axis (local +Z) → local +Y
    group.add(torus);
    const al = Math.min(0.17, Math.max(R * 1.65 + 0.01, 0.04));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -al, 0), new THREE.Vector3(0, al, 0)]),
      axisLineMaterial(),
    );
    group.add(line);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.0042, 0.012, 12), axisConeMaterial());
    cone.position.y = al + 0.006;
    group.add(cone);
  }
}

export function buildObjectMesh(obj: SceneObject): THREE.Group {
  const g = new THREE.Group();
  g.userData.sig = geometrySignature(obj);
  g.userData.id = obj.id;
  populate(g, obj);
  return g;
}

/** Rebuilds children when geometry-affecting properties changed. */
export function refreshObjectMesh(group: THREE.Group, obj: SceneObject): void {
  const sig = geometrySignature(obj);
  if (group.userData.sig === sig) return;
  group.userData.sig = sig;
  populate(group, obj);
}

/**
 * Places the group at the object's position and orients it so local +Y matches its magnetic direction and local
 * X/Z are twisted by `roll` (bodies only; coils and dipoles ignore roll).
 */
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();
export function applyObjectTransform(group: THREE.Group, obj: SceneObject): void {
  group.position.set(obj.position[0], obj.position[1], obj.position[2]);
  const d = normalize(obj.kind === 'magnet' ? obj.moment : obj.axis);
  const f = frameFromAxis(d, obj.kind === 'magnet' ? (obj.roll ?? 0) : 0);
  _x.set(f[0][0], f[0][1], f[0][2]);
  _y.set(f[1][0], f[1][1], f[1][2]);
  _z.set(f[2][0], f[2][1], f[2][2]);
  _basis.makeBasis(_x, _y, _z);
  group.quaternion.setFromRotationMatrix(_basis);
}

export function disposeObjectGroup(group: THREE.Group): void {
  disposeGeometries(group);
}
