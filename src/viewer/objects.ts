import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { magnetHandleLength } from '../model/scene';
import type { SceneObject } from '../model/scene';
import { normalize } from '../sim/vec';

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
    const m = Math.hypot(obj.moment[0], obj.moment[1], obj.moment[2]);
    return `m:${m.toFixed(2)}`;
  }
  return `c:${obj.radius.toFixed(4)}:${obj.turns}`;
}

function disposeGeometries(node: THREE.Object3D): void {
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

function populate(group: THREE.Group, obj: SceneObject): void {
  for (const child of [...group.children]) {
    group.remove(child);
    disposeGeometries(child);
  }
  if (obj.kind === 'magnet') {
    const m = Math.hypot(obj.moment[0], obj.moment[1], obj.moment[2]);
    const L = magnetHandleLength(m);
    const w = Math.min(0.026, Math.max(0.009, L * 0.27));
    const half = L / 2;
    const geo = new RoundedBoxGeometry(w, half, w, 2, w * 0.2);
    const north = new THREE.Mesh(geo, magnetMaterial(NORTH_COLOR));
    north.position.y = half / 2;
    const south = new THREE.Mesh(geo, magnetMaterial(SOUTH_COLOR));
    south.position.y = -half / 2;
    group.add(north, south);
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

/** Places the group at the object's position, oriented so local +Y matches its magnetic direction. */
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
export function applyObjectTransform(group: THREE.Group, obj: SceneObject): void {
  group.position.set(obj.position[0], obj.position[1], obj.position[2]);
  const d = normalize(obj.kind === 'magnet' ? obj.moment : obj.axis);
  _dir.set(d[0], d[1], d[2]);
  if (_dir.lengthSq() > 1e-12) group.quaternion.setFromUnitVectors(_up, _dir.normalize());
}

export function disposeObjectGroup(group: THREE.Group): void {
  disposeGeometries(group);
}
