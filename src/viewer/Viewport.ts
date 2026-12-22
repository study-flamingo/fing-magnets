import * as THREE from 'three';
import { MOUSE } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { drawnVector, planeBasis } from '../model/patterns';
import type { TargetPlane } from '../model/patterns';
import { WORKSPACE_HALF } from '../model/scene';
import type { SceneObject } from '../model/scene';
import type { GizmoMode, Tool } from '../model/store';
import { addDipoleField } from '../sim/field';
import type { FieldLineSet } from '../sim/fieldlines';
import type { MagnetSolution, TargetSample } from '../sim/inverse';
import { sliceBasis } from '../sim/slice';
import type { SliceResult } from '../sim/slice';
import { clamp } from '../sim/vec';
import type { Vec3 } from '../sim/vec';
import { ArrowBatch } from './arrows';
import type { ArrowItem } from './arrows';
import { FieldLinesLayer } from './fieldLinesLayer';
import { applyObjectTransform, buildObjectMesh, disposeObjectGroup, refreshObjectMesh } from './objects';
import {
  ACHIEVED_COLOR,
  FORCE_COLOR,
  PREVIEW_COLOR,
  PROBE_COLOR,
  TARGET_COLOR,
  probeArrowLength,
  vectorLength,
} from './palette';

const H = WORKSPACE_HALF;
const MAX_TARGET_ARROWS = 160;
const MAX_FORCE_ARROWS = 24;

export interface ViewportCallbacks {
  onTransform: (id: string, position: Vec3, direction: Vec3) => void;
  onSelect: (id: string | null) => void;
  onProbe: (point: Vec3 | null) => void;
  onDrawTarget: (start: Vec3, end: Vec3) => void;
  onGizmoKey: (mode: GizmoMode) => void;
  onEscape: () => void;
}

export interface ProbeView {
  point: Vec3;
  field: Vec3;
}

export interface ForceArrow {
  origin: Vec3;
  vector: Vec3;
}

function fieldFromMagnets(magnets: readonly MagnetSolution[], p: Vec3): Vec3 {
  const b: Vec3 = [0, 0, 0];
  for (const m of magnets) {
    addDipoleField(b, m.moment, [p[0] - m.position[0], p[1] - m.position[1], p[2] - m.position[2]]);
  }
  return b;
}

export interface SliceOverlay {
  result: SliceResult;
  rgba: Uint8ClampedArray;
  show3d: boolean;
  streamlines: boolean;
}

const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _bMat = new THREE.Matrix4();

function disposeChildren(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
  }
}

export class Viewport {
  private readonly container: HTMLElement;
  private readonly callbacks: ViewportCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly orbit: OrbitControls;
  private readonly transform: TransformControls;

  private readonly objectRoot = new THREE.Group();
  private readonly objectGroups = new Map<string, THREE.Group>();
  private selectedId: string | null = null;
  private boxHelper: THREE.BoxHelper | null = null;

  private readonly fieldLayer = new FieldLinesLayer();
  private readonly targetArrows: ArrowBatch;
  private readonly achievedArrows: ArrowBatch;
  private readonly forceArrows: ArrowBatch;
  private readonly probeArrow: ArrowBatch;
  private readonly previewArrow: ArrowBatch;
  private readonly probeMarker: THREE.Mesh;
  private readonly planeGroup = new THREE.Group();
  private planeKind: TargetPlane = 'xz';
  private planeVisible = false;
  private readonly sliceGroup = new THREE.Group();
  private sliceTexture: THREE.DataTexture | null = null;

  private mode: 'sandbox' | 'design' = 'sandbox';
  private tool: Tool = 'select';
  private probeVisible = false;
  private drawing: { start: Vec3; end: Vec3 } | null = null;
  private downInfo: { x: number; y: number; onGizmo: boolean } | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly planeMath = new THREE.Plane();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private readonly resizeObserver: ResizeObserver;
  private raf = 0;
  private disposed = false;
  private fly: { toPos: THREE.Vector3; toTarget: THREE.Vector3 } | null = null;
  private readonly homePos = new THREE.Vector3(0.37, 0.27, 0.45);

  constructor(container: HTMLElement, callbacks: ViewportCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x060a13);
    this.scene.fog = new THREE.Fog(0x060a13, 1.15, 3.8);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 12);
    this.camera.position.copy(this.homePos);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, -0.01, 0);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 0.12;
    this.orbit.maxDistance = 2.4;
    this.orbit.maxPolarAngle = Math.PI * 0.88;

    // Lights
    this.scene.add(new THREE.HemisphereLight(0x9fc4ff, 0x0a0f1c, 1.05));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(0.45, 0.9, 0.5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6fa8ff, 1.1);
    rim.position.set(-0.6, -0.15, -0.5);
    this.scene.add(rim);

    // Workspace: floor grid, box edges, faint glow plane
    const grid = new THREE.GridHelper(0.6, 24, 0x2e446c, 0x16223a);
    grid.position.y = -H;
    const gridMat = grid.material as THREE.LineBasicMaterial;
    gridMat.transparent = true;
    gridMat.opacity = 0.55;
    gridMat.depthWrite = false;
    this.scene.add(grid);

    const boxEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * H, 2 * H, 2 * H)),
      new THREE.LineBasicMaterial({ color: 0x2f466d, transparent: true, opacity: 0.45 }),
    );
    this.scene.add(boxEdges);

    this.scene.add(this.objectRoot);
    this.scene.add(this.sliceGroup);
    this.scene.add(this.fieldLayer.group);
    this.scene.add(this.planeGroup);

    // Arrow batches
    this.targetArrows = new ArrowBatch(MAX_TARGET_ARROWS, { radius: 0.0017, opacity: 0.62 });
    this.achievedArrows = new ArrowBatch(MAX_TARGET_ARROWS, { radius: 0.0025, opacity: 0.97 });
    this.forceArrows = new ArrowBatch(MAX_FORCE_ARROWS, { radius: 0.0022, opacity: 0.95 });
    this.probeArrow = new ArrowBatch(1, { radius: 0.0024, opacity: 1 });
    this.previewArrow = new ArrowBatch(1, { radius: 0.002, opacity: 0.95 });
    for (const batch of [this.achievedArrows, this.targetArrows, this.forceArrows, this.probeArrow, this.previewArrow]) {
      this.scene.add(batch.group);
    }

    this.probeMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.0052, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    this.probeMarker.visible = false;
    this.probeMarker.renderOrder = 4;
    this.scene.add(this.probeMarker);

    // Transform gizmo
    this.transform = new TransformControls(this.camera, this.renderer.domElement);
    this.transform.setSize(0.82);
    this.transform.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !(e as unknown as { value: boolean }).value;
    });
    this.transform.addEventListener('objectChange', () => this.handleTransformChange());
    this.scene.add(this.transform.getHelper());

    // Pointer handling. The capture listener runs before OrbitControls / TransformControls see the event.
    this.container.addEventListener('pointerdown', this.onPointerDownCapture, { capture: true });
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  // ------------------------------------------------------------------------------------------------ resize / loop

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fieldLayer.setResolution(w, h);
  }

  private tick = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    if (this.fly) {
      this.camera.position.lerp(this.fly.toPos, 0.14);
      this.orbit.target.lerp(this.fly.toTarget, 0.14);
      if (this.camera.position.distanceTo(this.fly.toPos) < 0.002 && this.orbit.target.distanceTo(this.fly.toTarget) < 0.002) {
        this.camera.position.copy(this.fly.toPos);
        this.orbit.target.copy(this.fly.toTarget);
        this.fly = null;
      }
    }
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
  };

  resetView(): void {
    this.fly = { toPos: this.homePos.clone(), toTarget: new THREE.Vector3(0, -0.01, 0) };
  }

  // ------------------------------------------------------------------------------------------------ scene sync

  syncObjects(objects: readonly SceneObject[], selectedId: string | null, gizmoMode: GizmoMode): void {
    const seen = new Set<string>();
    for (const obj of objects) {
      seen.add(obj.id);
      let group = this.objectGroups.get(obj.id);
      if (!group) {
        group = buildObjectMesh(obj);
        this.objectGroups.set(obj.id, group);
        this.objectRoot.add(group);
      } else {
        refreshObjectMesh(group, obj);
      }
      const draggingThis = this.transform.dragging && this.transform.object === group;
      if (!draggingThis) applyObjectTransform(group, obj);
    }
    for (const [id, group] of [...this.objectGroups]) {
      if (seen.has(id)) continue;
      this.objectRoot.remove(group);
      disposeObjectGroup(group);
      this.objectGroups.delete(id);
    }

    this.transform.setMode(gizmoMode);
    const target = selectedId ? this.objectGroups.get(selectedId) ?? null : null;
    if (selectedId !== this.selectedId || this.transform.object !== target) {
      this.selectedId = selectedId;
      if (target) this.transform.attach(target);
      else this.transform.detach();
      if (this.boxHelper) {
        this.scene.remove(this.boxHelper);
        this.boxHelper.geometry.dispose();
        this.boxHelper.material.dispose();
        this.boxHelper = null;
      }
      if (target) {
        const helper = new THREE.BoxHelper(target, 0xa9ecff);
        const mat = helper.material as THREE.LineBasicMaterial;
        mat.transparent = true;
        mat.opacity = 0.6;
        mat.depthTest = false;
        helper.renderOrder = 5;
        this.boxHelper = helper;
        this.scene.add(helper);
      }
    }
    this.updateBoxHelper();
  }

  private updateBoxHelper(): void {
    if (!this.boxHelper) return;
    const obj = this.transform.object;
    if (!obj) return;
    this.boxHelper.setFromObject(obj);
  }

  private handleTransformChange(): void {
    const obj = this.transform.object;
    if (!obj) return;
    const id = obj.userData.id as string | undefined;
    if (!id) return;
    const lim = 0.98 * H;
    obj.position.x = clamp(obj.position.x, -lim, lim);
    obj.position.y = clamp(obj.position.y, -lim, lim);
    obj.position.z = clamp(obj.position.z, -lim, lim);
    this.tmpDir.set(0, 1, 0).applyQuaternion(obj.quaternion).normalize();
    this.updateBoxHelper();
    this.callbacks.onTransform(
      id,
      [obj.position.x, obj.position.y, obj.position.z],
      [this.tmpDir.x, this.tmpDir.y, this.tmpDir.z],
    );
  }

  setFieldLines(set: FieldLineSet | null): void {
    this.fieldLayer.update(set);
  }

  /**
   * Slice overlay: a heat-mapped plane (texture from the worker RGBA, flipped to UV order) with an outline, plus
   * optional in-plane streamlines as thin lines slightly in front of the plane. `null` hides everything.
   */
  setSliceOverlay(overlay: SliceOverlay | null): void {
    disposeChildren(this.sliceGroup);
    this.sliceTexture?.dispose();
    this.sliceTexture = null;
    if (!overlay || !overlay.show3d) return;
    const { result, rgba } = overlay;
    const res = result.resolution;
    const h = result.halfExtent;
    const { e1, e2, normal } = sliceBasis(result.axis);
    const cx = normal[0] * result.offset;
    const cy = normal[1] * result.offset;
    const cz = normal[2] * result.offset;

    // Row 0 of the RGBA buffer is the top of the 2D view (v = +h); DataTexture row 0 is uv v = 0 (v = −h).
    const row = res * 4;
    const flipped = new Uint8Array(rgba.length);
    for (let j = 0; j < res; j++) {
      flipped.set(rgba.subarray((res - 1 - j) * row, (res - j) * row), j * row);
    }
    const tex = new THREE.DataTexture(flipped, res, res, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.sliceTexture = tex;

    _bx.set(e1[0], e1[1], e1[2]);
    _by.set(e2[0], e2[1], e2[2]);
    _bz.set(normal[0], normal[1], normal[2]);
    _bMat.makeBasis(_bx, _by, _bz);
    const quat = new THREE.Quaternion().setFromRotationMatrix(_bMat);

    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * h, 2 * h), mat);
    mesh.position.set(cx, cy, cz);
    mesh.quaternion.copy(quat);
    mesh.renderOrder = 1;
    this.sliceGroup.add(mesh);

    const borderPts: THREE.Vector3[] = [];
    for (const [su, sv] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      borderPts.push(new THREE.Vector3(su * h * e1[0] + sv * h * e2[0], su * h * e1[1] + sv * h * e2[1], su * h * e1[2] + sv * h * e2[2]));
    }
    const border = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(borderPts),
      new THREE.LineBasicMaterial({ color: 0x7fdcff, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    border.position.set(cx, cy, cz);
    border.quaternion.copy(quat);
    border.renderOrder = 1.2;
    this.sliceGroup.add(border);

    if (overlay.streamlines && result.lineRanges.length > 0) {
      let segCount = 0;
      for (const l of result.lineRanges) segCount += Math.max(0, l.count - 1);
      const arr = new Float32Array(segCount * 6);
      const off = 0.0009;
      let o = 0;
      for (const l of result.lineRanges) {
        for (let j = l.start; j < l.start + l.count - 1; j++) {
          for (const k of [j, j + 1]) {
            arr[o++] = result.streamlines[3 * k] + normal[0] * off;
            arr[o++] = result.streamlines[3 * k + 1] + normal[1] * off;
            arr[o++] = result.streamlines[3 * k + 2] + normal[2] * off;
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const lines = new THREE.LineSegments(
        g,
        new THREE.LineBasicMaterial({ color: 0xe9f5ff, transparent: true, opacity: 0.66, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      lines.frustumCulled = false;
      lines.renderOrder = 1.4;
      this.sliceGroup.add(lines);
    }
  }

  setMode(mode: 'sandbox' | 'design'): void {
    this.mode = mode;
    this.applyCursor();
  }

  private get plane(): TargetPlane {
    return this.mode === 'design' ? this.planeKind : 'xz';
  }

  setPlane(plane: TargetPlane | null): void {
    const visible = plane !== null;
    const kind = plane ?? 'xz';
    if (this.planeVisible !== visible || this.planeKind !== kind) {
      this.planeKind = kind;
      this.planeVisible = visible;
      this.rebuildPlaneIndicator();
    }
  }

  private rebuildPlaneIndicator(): void {
    disposeChildren(this.planeGroup);
    if (!this.planeVisible) return;
    const { normal } = planeBasis(this.planeKind);
    const size = 0.34;
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color: 0x39d5ff, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false }),
    );
    const half = size / 2;
    const border = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-half, -half, 0),
        new THREE.Vector3(half, -half, 0),
        new THREE.Vector3(half, half, 0),
        new THREE.Vector3(-half, half, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0x39d5ff, transparent: true, opacity: 0.42 }),
    );
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(normal[0], normal[1], normal[2]));
    fill.quaternion.copy(q);
    border.quaternion.copy(q);
    fill.position.set(-normal[0] * 0.0005, -normal[1] * 0.0005, -normal[2] * 0.0005);
    border.position.copy(fill.position);
    this.planeGroup.add(fill, border);
  }

  setTool(tool: Tool): void {
    if (this.tool === tool) return;
    this.tool = tool;
    if (tool === 'draw') {
      // In draw mode the left button draws on the plane; orbit moves to the right button.
      this.orbit.mouseButtons = { LEFT: null, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
    } else {
      this.orbit.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
      this.previewArrow.set([]);
      this.drawing = null;
    }
    this.applyCursor();
  }

  private applyCursor(): void {
    this.renderer.domElement.style.cursor = this.tool === 'draw' && this.mode === 'design' ? 'crosshair' : 'default';
  }

  setTargets(targets: readonly TargetSample[], achieved: readonly MagnetSolution[] | null): void {
    let ref = 0;
    for (const t of targets) ref = Math.max(ref, Math.hypot(t.vector[0], t.vector[1], t.vector[2]));
    const targetItems: ArrowItem[] = [];
    const achievedItems: ArrowItem[] = [];
    for (const t of targets) {
      const bm = Math.hypot(t.vector[0], t.vector[1], t.vector[2]);
      if (!(bm > 0)) continue;
      // Targets are drawn slightly longer so their cyan tip peeks out when a produced arrow agrees.
      targetItems.push({
        origin: t.position,
        vector: t.vector,
        length: vectorLength(bm, ref) * 1.07,
        color: TARGET_COLOR,
      });
      if (achieved) {
        const b = fieldFromMagnets(achieved, t.position);
        const bv = Math.hypot(b[0], b[1], b[2]);
        if (bv > 0) {
          achievedItems.push({
            origin: t.position,
            vector: b,
            length: vectorLength(Math.min(bv, ref * 1.15), ref) * 0.95,
            color: ACHIEVED_COLOR,
          });
        }
      }
    }
    this.targetArrows.set(targetItems);
    this.achievedArrows.set(achievedItems);
  }

  setForces(arrows: readonly ForceArrow[] | null): void {
    if (!arrows || arrows.length === 0) {
      this.forceArrows.set([]);
      return;
    }
    let ref = 0;
    for (const a of arrows) ref = Math.max(ref, Math.hypot(a.vector[0], a.vector[1], a.vector[2]));
    const items: ArrowItem[] = [];
    if (ref > 1e-12) {
      for (const a of arrows) {
        const fm = Math.hypot(a.vector[0], a.vector[1], a.vector[2]);
        if (fm < ref * 0.015) continue;
        items.push({
          origin: a.origin,
          vector: a.vector,
          length: 0.018 + 0.068 * (fm / ref),
          color: FORCE_COLOR,
        });
      }
    }
    this.forceArrows.set(items);
  }

  setProbeVisible(visible: boolean): void {
    this.probeVisible = visible;
    if (!visible) {
      this.probeArrow.set([]);
      this.probeMarker.visible = false;
      this.callbacks.onProbe(null);
    }
  }

  setProbe(probe: ProbeView | null): void {
    if (!probe || !this.probeVisible) {
      this.probeArrow.set([]);
      this.probeMarker.visible = false;
      return;
    }
    this.probeMarker.visible = true;
    this.probeMarker.position.set(probe.point[0], probe.point[1], probe.point[2]);
    const b = probe.field;
    const bm = Math.hypot(b[0], b[1], b[2]);
    if (bm > 0) {
      this.probeArrow.set([
        { origin: probe.point, vector: b, length: probeArrowLength(bm), color: PROBE_COLOR },
      ]);
    } else {
      this.probeArrow.set([]);
    }
  }

  // ------------------------------------------------------------------------------------------------ pointer / keys

  private setPointerFromEvent(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    // The scene graph updates the camera once per rendered frame; make sure picking never uses a stale matrix
    // (pointer events or programmatic calls can arrive between frames, or before the first one).
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  /** Intersects the ray with the active plane (target plane in Design, y = 0 in Sandbox), clamped to the box. */
  private hitActivePlane(e: PointerEvent): Vec3 | null {
    this.setPointerFromEvent(e);
    const { normal } = planeBasis(this.plane);
    this.planeMath.set(new THREE.Vector3(normal[0], normal[1], normal[2]), 0);
    const hit = this.raycaster.ray.intersectPlane(this.planeMath, this.tmpV);
    if (!hit) return null;
    const lim = H * 1.12;
    return [clamp(hit.x, -lim, lim), clamp(hit.y, -lim, lim), clamp(hit.z, -lim, lim)];
  }

  private pickObjectId(e: PointerEvent): string | null {
    this.setPointerFromEvent(e);
    const hits = this.raycaster.intersectObjects(this.objectRoot.children, true);
    for (const h of hits) {
      let node: THREE.Object3D | null = h.object;
      while (node && node !== this.objectRoot) {
        const id = node.userData.id as string | undefined;
        if (id) return id;
        node = node.parent;
      }
    }
    return null;
  }

  private onPointerDownCapture = (e: PointerEvent): void => {
    if (e.target !== this.renderer.domElement) return;
    this.downInfo = { x: e.clientX, y: e.clientY, onGizmo: this.transform.axis !== null || this.transform.dragging };
    if (this.tool === 'draw' && this.mode === 'design' && e.button === 0 && !this.downInfo.onGizmo) {
      const hit = this.hitActivePlane(e);
      if (!hit) return;
      e.stopPropagation();
      e.preventDefault();
      this.drawing = { start: hit, end: hit };
      try {
        this.renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
      this.updatePreview();
    }
  };

  private updatePreview(): void {
    if (!this.drawing) return;
    const { start, end } = this.drawing;
    const vec = drawnVector(start, end, this.plane);
    const len = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
    if (len > 0.004) {
      this.previewArrow.set([
        { origin: start, vector: vec, length: Math.min(0.12, 0.025 + len * 0.9), color: PREVIEW_COLOR },
      ]);
    } else {
      this.previewArrow.set([]);
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.drawing) {
      const hit = this.hitActivePlane(e);
      if (hit) {
        this.drawing.end = hit;
        this.updatePreview();
      }
      return;
    }
    if (this.probeVisible && !this.transform.dragging) {
      const hit = this.hitActivePlane(e);
      if (hit) this.callbacks.onProbe(hit);
      return;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.drawing) {
      const { start, end } = this.drawing;
      this.drawing = null;
      this.previewArrow.set([]);
      try {
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.downInfo = null;
      if (Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]) > 0.008) {
        this.callbacks.onDrawTarget(start, end);
      }
      return;
    }
    const info = this.downInfo;
    this.downInfo = null;
    if (!info || e.button !== 0 || info.onGizmo) return;
    if (Math.hypot(e.clientX - info.x, e.clientY - info.y) > 5) return;
    if (this.tool !== 'select') return;
    this.callbacks.onSelect(this.pickObjectId(e));
  };

  private onPointerLeave = (): void => {
    if (this.probeVisible && !this.drawing) this.callbacks.onProbe(null);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'g') this.callbacks.onGizmoKey('translate');
    else if (k === 'r') this.callbacks.onGizmoKey('rotate');
    else if (k === 'escape') this.callbacks.onEscape();
    else if (k === '0') this.resetView();
  };

  // ------------------------------------------------------------------------------------------------ cleanup

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointerleave', this.onPointerLeave);
    this.container.removeEventListener('pointerdown', this.onPointerDownCapture, { capture: true });
    this.transform.detach();
    this.transform.dispose();
    this.orbit.dispose();
    this.fieldLayer.dispose();
    for (const batch of [this.targetArrows, this.achievedArrows, this.forceArrows, this.probeArrow, this.previewArrow]) {
      batch.dispose();
    }
    for (const g of this.objectGroups.values()) disposeObjectGroup(g);
    disposeChildren(this.planeGroup);
    disposeChildren(this.sliceGroup);
    this.sliceTexture?.dispose();
    this.scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.renderer.dispose();
    dom.remove();
  }
}
