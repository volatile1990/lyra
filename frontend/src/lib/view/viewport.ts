import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { Material, Project, RoomElement, Vec3 } from '../types';
import { FACE_DIR } from '../types';
import { bandFilter, dipOf, kOf, lvl, rippleOf, type Luts, type Reference, type Result } from '../sim/analysis';
import { driverPoints } from '../sim/geometry';

export interface ViewState {
  mode: 'level' | 'dip' | 'ripple' | 'wave' | 'impulse' | 'diff';
  fk: number; frac: number; fa: number; fb: number; time: number; impBand: boolean;
  disp: number; thr: number; showH: boolean; showX: boolean; showZ: boolean; showModel: boolean; ghost: boolean;
}
export interface PickHandlers {
  element(id: string | null, mods: { additive: boolean; group: boolean }): void;
  plane(plane: 'h' | 'x' | 'z', c: number, world: Vec3): void;
  moved(ids: string[], delta: Vec3): void;
}
export interface Colorbar { lut: 'div' | 'seq'; label: string; ticks: string[] }

const LAYER = 1;

export class Viewport {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80);
  controls: OrbitControls;
  tc: TransformControls;
  private elemG = new THREE.Group();
  private roomG = new THREE.Group();
  private overlay = new THREE.Group();
  private meshes = new Map<string, THREE.Object3D>();
  private elems = new Map<string, RoomElement>();
  private room = { width: 4, length: 5, height: 2.5 };
  private selected = new Set<string>();
  private pivot = new THREE.Object3D();
  private dragStart: { pivot: THREE.Vector3; pos: Map<string, THREE.Vector3> } | null = null;
  private dirty = true;
  private dark = false;
  private planeObjs = new Map<string, { mesh: THREE.Mesh; tex: THREE.DataTexture; data: Uint8Array; meta: Result['planes'][number] }>();
  private cloud: THREE.Points | null = null;
  private cloudMat: THREE.ShaderMaterial;
  private srcMarks = new THREE.Group();
  private selRing: THREE.Mesh;
  private resultKey = -1;
  private cache: Record<string, { key: string; out: Float32Array; scale: number }> = {};
  private ghost = false;
  private labelsOn = true;
  private ro: ResizeObserver;
  private raf = 0;
  private dragging = false;

  constructor(private host: HTMLElement, private on: PickHandlers) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.camera.layers.enable(LAYER);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.1;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setTranslationSnap(0.01); this.tc.setSize(0.8);
    this.tc.addEventListener('dragging-changed', (e) => { this.controls.enabled = !e.value; this.dragging = !!e.value; if (e.value) this.beginDrag(); else this.commitDrag(); });
    this.tc.addEventListener('objectChange', () => this.followDrag());
    this.tc.addEventListener('change', () => { this.dirty = true; });
    const helper = this.tc.getHelper(); helper.traverse((o) => o.layers.enable(LAYER)); this.scene.add(helper);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.6); sun.position.set(3, 8, 6); this.scene.add(sun);
    this.scene.add(this.roomG, this.elemG, this.overlay);
    this.overlay.add(this.srcMarks);
    this.selRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.016, 10, 40), new THREE.MeshBasicMaterial({ color: 0x2a78d6, depthTest: false, transparent: true }));
    this.selRing.renderOrder = 31; this.selRing.visible = false; this.overlay.add(this.selRing);
    this.overlay.traverse((o) => o.layers.set(LAYER));
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 }, uSize: { value: 0.13 } },
      vertexShader: 'attribute vec4 rgba; varying vec4 vC; uniform float uScale; uniform float uSize;' +
        'void main(){ vC = rgba; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = rgba.a < 0.004 ? 0.0 : uSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25 || vC.a < 0.004) discard; gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - 2.4 * r)); }',
      transparent: true, depthWrite: false
    });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    this.bindPointer();
    const loop = () => {
      this.controls.update(); this.autoCut();
      if (this.dirty) { this.renderer.render(this.scene, this.camera); this.dirty = false; }
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.tc.dispose(); this.controls.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }
  redraw() { this.dirty = true; }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.9 ? 58 : w / h < 1.3 ? 46 : 38; this.camera.updateProjectionMatrix(); this.dirty = true;
  }

  setTheme(dark: boolean, bg: string) { this.dark = dark; this.scene.background = new THREE.Color(bg); this.dirty = true; }

  // ---------- Raum und Elemente ----------
  setProject(p: Project, mats: Map<string, Material>, ghost: boolean, labels: boolean) {
    const first = this.room.width !== p.room.width || this.room.length !== p.room.length || this.room.height !== p.room.height || !this.roomG.children.length;
    this.room = { ...p.room }; this.ghost = ghost; this.labelsOn = labels;
    this.buildRoom();
    for (const o of this.meshes.values()) { this.elemG.remove(o); disposeTree(o); }
    this.meshes.clear(); this.elems.clear();
    for (const e of p.elements) {
      this.elems.set(e.id, e);
      const o = this.makeElement(e, mats); o.userData.elementId = e.id; o.visible = e.enabled || this.selected.has(e.id);
      this.meshes.set(e.id, o); this.elemG.add(o);
    }
    this.applySelection();
    if (first) this.view('iso');
    this.dirty = true;
  }
  private buildRoom() {
    while (this.roomG.children.length) { const c = this.roomG.children.pop()!; disposeTree(c); }
    const { width: W, length: L, height: H } = this.room;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ color: this.dark ? 0x3d3a35 : 0xb9b2a6, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, -0.002, L / 2); this.roomG.add(floor);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, L)), new THREE.LineBasicMaterial({ color: this.dark ? 0x8a948f : 0x6b756f }));
    edges.position.set(W / 2, H / 2, L / 2); this.roomG.add(edges);
    this.roomG.add(textSprite('Front', W / 2, -0.02, -0.25, this.dark ? '#c9d2cc' : '#3b4540', 0.5));
    this.controls.target.set(W / 2, 0.8, L / 2);
  }
  private makeElement(e: RoomElement, mats: Map<string, Material>): THREE.Object3D {
    const g = new THREE.Group();
    if (e.kind === 'listener') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), new THREE.MeshStandardMaterial({ color: 0x2a78d6, emissive: 0x0b2a55, roughness: 0.4 }));
      g.add(m); g.position.set(e.at[0], e.at[1], e.at[2]);
      if (this.labelsOn) g.add(textSprite(e.name, 0, 0.16, 0, '#2a78d6', 0.32));
      return g;
    }
    const mat = mats.get(e.material);
    const [w, h, d] = e.size;
    const col = new THREE.Color(mat?.color || '#888888');
    const isAir = mat?.kind === 'air';
    const op = isAir ? 0.12 : this.ghost ? 0.14 : mat?.kind === 'porous' ? 0.92 : 1;
    const mm = new THREE.MeshStandardMaterial({ color: col, roughness: mat?.kind === 'rigid' ? 0.6 : 0.95, transparent: op < 1, opacity: op, depthWrite: op >= 0.9 });
    if (mat?.kind === 'perforated') {   // Lochbild sichtbar machen, Lochabstand aus Lochanteil und -durchmesser
      const pitch = (mat.hole || 0.01) * Math.sqrt(Math.PI / (4 * Math.max(0.02, mat.open || 0.2)));
      mm.map = holeTexture(mat.color, mat.open || 0.2); mm.map.repeat.set(Math.max(1, Math.round(Math.max(w, h, d) / pitch)), Math.max(1, Math.round(Math.max(w, h, d) / pitch)));
      mm.color.set(0xffffff);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.005), Math.max(h, 0.005), Math.max(d, 0.005)), mm);
    g.add(box);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: isAir ? 0x5d8fc0 : 0x000000, transparent: true, opacity: isAir ? 0.8 : this.ghost ? 0.12 : 0.22 }));
    edge.userData.edge = true; g.add(edge);
    g.position.set(e.at[0] + w / 2, e.at[1] + h / 2, e.at[2] + d / 2);
    if (e.kind === 'source') {
      const dir = FACE_DIR[e.face];
      for (const q of driverPoints(e, 0)) {
        const cone = new THREE.Mesh(new THREE.CircleGeometry(Math.min(0.06, Math.max(0.025, Math.min(w, h, d) * 0.3)), 24), new THREE.MeshBasicMaterial({ color: 0xeb6834, side: THREE.DoubleSide }));
        cone.position.set(q[0] - g.position.x + dir[0] * 0.004, q[1] - g.position.y + dir[1] * 0.004, q[2] - g.position.z + dir[2] * 0.004);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(dir[0], dir[1], dir[2]));
        g.add(cone);
      }
      if (this.labelsOn) g.add(textSprite(e.channels.join(' · '), 0, h / 2 + 0.12, 0, '#eb6834', 0.36));
    }
    return g;
  }
  setSelected(ids: string[]) { this.selected = new Set(ids); this.applySelection(); }
  private applySelection() {
    this.cutKey = '';
    for (const [id, o] of this.meshes) {
      const e = this.elems.get(id)!; const sel = this.selected.has(id);
      o.visible = e.enabled || sel;
      o.traverse((c) => {
        if ((c as THREE.LineSegments).isLineSegments && c.userData.edge) { const m = (c as THREE.LineSegments).material as THREE.LineBasicMaterial; m.color.set(sel ? 0x2a78d6 : 0x000000); m.opacity = sel ? 1 : this.ghost ? 0.12 : 0.22; }
      });
      if (sel && !e.enabled) o.traverse((c) => { const m = (c as THREE.Mesh).material as THREE.Material & { opacity?: number }; if (m && 'opacity' in m && !(c as THREE.LineSegments).isLineSegments) { m.transparent = true; m.opacity = 0.35; } });
    }
    // Ein Element: Griff am Element. Mehrere: Griff in der Mitte der Auswahl, alle bewegen sich mit.
    const objs = [...this.selected].map((id) => this.meshes.get(id)).filter(Boolean) as THREE.Object3D[];
    if (!objs.length) this.tc.detach();
    else if (objs.length === 1) this.tc.attach(objs[0]);
    else {
      const box = new THREE.Box3(); objs.forEach((o) => box.expandByObject(o));
      box.getCenter(this.pivot.position); if (!this.pivot.parent) this.scene.add(this.pivot);
      this.tc.attach(this.pivot);
    }
    this.dirty = true;
  }
  private beginDrag() {
    const pos = new Map<string, THREE.Vector3>();
    for (const id of this.selected) { const o = this.meshes.get(id); if (o) pos.set(id, o.position.clone()); }
    const target = this.selected.size > 1 ? this.pivot : this.meshes.get([...this.selected][0]);
    this.dragStart = { pivot: (target || this.pivot).position.clone(), pos };
  }
  private followDrag() {
    if (!this.dragStart || this.selected.size < 2) return;
    const d = this.pivot.position.clone().sub(this.dragStart.pivot);
    for (const [id, p] of this.dragStart.pos) { const o = this.meshes.get(id); if (o) o.position.copy(p).add(d); }
  }
  private commitDrag() {
    const st = this.dragStart; this.dragStart = null; if (!st) return;
    const target = this.selected.size > 1 ? this.pivot : this.meshes.get([...this.selected][0]); if (!target) return;
    const d = target.position.clone().sub(st.pivot);
    const delta: Vec3 = [r2(d.x), r2(d.y), r2(d.z)];
    if (delta.some((v) => Math.abs(v) > 0.0005)) this.on.moved([...this.selected], delta);
  }
  setShowModel(on: boolean) { if (on) this.camera.layers.enable(0); else this.camera.layers.disable(0); this.dirty = true; }

  // Wände, Decke und Randzonen auf der Kameraseite ausblenden
  private cutKey = '';
  private autoCut() {
    const c = this.camera.position, { width: W, length: L, height: H } = this.room;
    const key = [c.y > H, c.x < 0, c.x > W, c.z < 0, c.z > L].join();
    if (key === this.cutKey) return;
    this.cutKey = key;
    for (const [id, o] of this.meshes) {
      const e = this.elems.get(id)!;
      if (e.kind === 'listener') continue;
      const [x, y, z] = e.at, [w, h, d] = e.size;
      const cut = (c.y > H && y >= H - 0.5) || (c.x < 0 && x + w <= 0.5) || (c.x > W && x >= W - 0.5) || (c.z < 0 && z + d <= 0.6) || (c.z > L && z >= L - 0.45);
      o.visible = (e.enabled || this.selected.has(id)) && (!cut || this.selected.has(id));
    }
    this.dirty = true;
  }

  view(name: string) {
    const { width: W, length: L, height: H } = this.room;
    const t = new THREE.Vector3(W / 2, 0.8, L / 2);
    const P: Record<string, [number, number, number]> = {
      iso: [W + 3.2, H + 3.2, L + 3.4], top: [W / 2, H + 9, L / 2 + 0.01], side: [-6.5, 1.5, L / 2], front: [W / 2, 1.6, L + 6.5], back: [W / 2, 1.4, -6]
    };
    if (name === 'seat') {
      const lis = [...this.elems.values()].find((e) => e.kind === 'listener' && e.enabled);
      const at = lis ? lis.at : [W / 2, 1.1, L * 0.6];
      this.camera.position.set(at[0], at[1] + 0.05, at[2] + 0.05); this.controls.target.set(at[0], at[1] - 0.2, 0.5);
    } else { const p = P[name] || P.iso; this.camera.position.set(...p); this.controls.target.copy(t); }
    this.controls.update(); this.dirty = true;
  }

  // ---------- Klicks ----------
  private bindPointer() {
    const el = this.renderer.domElement; let down: { x: number; y: number } | null = null;
    const ray = new THREE.Raycaster(); ray.layers.enableAll();
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    const pick = (e: MouseEvent, group: boolean) => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const vis = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
      const targets: THREE.Object3D[] = [...this.planeObjs.values()].map((p) => p.mesh).filter((m) => m.visible);
      if (this.camera.layers.isEnabled(0)) targets.push(this.elemG);
      const hits = ray.intersectObjects(targets, true).filter((h) => vis(h.object) && !(h.object as THREE.Sprite).isSprite && !(h.object as THREE.LineSegments).isLineSegments);
      for (const h of hits) {
        const meta = h.object.userData.meta as Result['planes'][number] | undefined;
        if (meta && h.uv && this.lastMask && !group) {
          const col = Math.min(meta.W - 1, Math.floor(h.uv.x * meta.W)), row = Math.min(meta.H - 1, Math.floor(h.uv.y * meta.H)), c = row * meta.W + col;
          if (this.lastMask[meta.off + c] === 2) continue;
          this.on.plane(meta.key, c, [h.point.x, h.point.y, h.point.z]); return;
        }
        let o: THREE.Object3D | null = h.object; while (o && !o.userData.elementId) o = o.parent;
        if (o) { this.on.element(o.userData.elementId, { additive: e.ctrlKey || e.metaKey || e.shiftKey, group }); return; }
      }
      if (!group) this.on.element(null, { additive: false, group: false });
    };
    el.addEventListener('pointerup', (e) => {
      if (!down || this.dragging || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
      down = null; pick(e, false);
    });
    el.addEventListener('dblclick', (e) => { if (!this.dragging) pick(e, true); });
  }
  private lastMask: Int8Array | null = null;

  markSelection(world: Vec3 | null, normal: 'h' | 'x' | 'z' | 'p') {
    if (!world) { this.selRing.visible = false; this.dirty = true; return; }
    this.selRing.visible = true; this.selRing.position.set(world[0], world[1], world[2]);
    this.selRing.rotation.set(normal === 'h' || normal === 'p' ? Math.PI / 2 : 0, normal === 'x' ? Math.PI / 2 : 0, 0);
    this.dirty = true;
  }

  // ---------- Reflexionspfade (geometrische Akustik) ----------
  private pathG = new THREE.Group();
  /** Stärkste Reflexionen als Linien von der Quelle über die Flächen zum Hörplatz, nummeriert wie im Diagramm */
  setPaths(paths: { pts: number[]; order: number; n: number }[]) {
    if (!this.pathG.parent) { this.pathG.layers.set(LAYER); this.scene.add(this.pathG); }
    while (this.pathG.children.length) { const c = this.pathG.children.pop()!; disposeTree(c); }
    const cols = this.dark ? [0xff9a6b, 0x7fb6ff, 0xc3c2b7, 0x98a3a1] : [0xc4521f, 0x0b5cc4, 0x52514e, 0x7a8288];
    for (const p of paths) {
      const col = cols[Math.min(cols.length - 1, p.order - 1)];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.pts, 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: 0.9 }));
      line.renderOrder = 28; line.layers.set(LAYER); this.pathG.add(line);
      for (let i = 3; i < p.pts.length - 3; i += 3) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true }));
        m.position.set(p.pts[i], p.pts[i + 1], p.pts[i + 2]); m.renderOrder = 29; m.layers.set(LAYER); this.pathG.add(m);
      }
      if (p.pts.length > 6) {
        const s = textSprite(String(p.n), p.pts[3], p.pts[4] + 0.1, p.pts[5], '#' + col.toString(16).padStart(6, '0'), 0.22);
        s.layers.set(LAYER); this.pathG.add(s);
      }
    }
    this.dirty = true;
  }

  // ---------- Ergebnisse ----------
  clearResult() {
    for (const p of this.planeObjs.values()) { this.overlay.remove(p.mesh); p.mesh.geometry.dispose(); p.tex.dispose(); (p.mesh.material as THREE.Material).dispose(); }
    this.planeObjs.clear();
    if (this.cloud) { this.overlay.remove(this.cloud); this.cloud.geometry.dispose(); this.cloud = null; }
    while (this.srcMarks.children.length) this.srcMarks.remove(this.srcMarks.children[0]);
    this.resultKey = -1; this.lastMask = null; this.dirty = true;
  }
  private setupResult(r: Result) {
    this.clearResult(); this.resultKey = r.key; this.lastMask = r.mask; this.cache = {};
    const dx = r.dx, X = r.NX * dx, Y = r.NY * dx, Z = r.NZ * dx;
    for (const meta of r.planes) {
      const data = new Uint8Array(meta.W * meta.H * 4);
      const tex = new THREE.DataTexture(data, meta.W, meta.H, THREE.RGBAFormat);
      tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
      const a = meta.at;
      const P = meta.key === 'h' ? [[0, a, 0], [X, a, 0], [X, a, Z], [0, a, Z]] : meta.key === 'x' ? [[a, 0, 0], [a, 0, Z], [a, Y, Z], [a, Y, 0]] : [[0, 0, a], [X, 0, a], [X, Y, a], [0, Y, a]];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5 }));
      mesh.renderOrder = 2; mesh.userData.meta = meta; mesh.layers.set(LAYER);
      this.overlay.add(mesh); this.planeObjs.set(meta.key, { mesh, tex, data, meta });
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(r.vpos, 3));
    cg.setAttribute('rgba', new THREE.BufferAttribute(new Uint8Array(r.nV * 4), 4, true));
    this.cloud = new THREE.Points(cg, this.cloudMat); this.cloud.frustumCulled = false; this.cloud.renderOrder = 4; this.cloud.layers.set(LAYER);
    this.cloud.onBeforeRender = () => { this.cloudMat.uniforms.uScale.value = this.renderer.domElement.height / (2 * Math.tan(this.camera.fov * Math.PI / 360)); };
    this.overlay.add(this.cloud);
    for (const p of r.srcPos) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), new THREE.MeshBasicMaterial({ color: 0xeb6834, depthTest: false, transparent: true })); m.position.set(...p); m.renderOrder = 30; m.layers.set(LAYER); this.srcMarks.add(m); }
  }

  /** Karte und 3D-Feld färben. Rückgabe: Farbskala für die Legende. */
  paint(r: Result | null, ref: Reference | null, v: ViewState, luts: Luts, phase: number): Colorbar | null {
    if (!r) { this.clearResult(); return null; }
    if (r.key !== this.resultKey) this.setupResult(r);
    for (const [k, p] of this.planeObjs) p.mesh.visible = v.disp !== 1 && (k === 'h' ? v.showH : k === 'x' ? v.showX : v.showZ);
    if (this.cloud) this.cloud.visible = v.disp !== 2;
    const k = v.fk, frac = v.frac, mode = v.mode;
    const useRef = mode === 'diff' && !!ref && ref.nP === r.nP && ref.freqs.length === r.freqs.length && ref.planeKey === r.planeKey;
    const f = r.freqs[k];
    // Ebenen
    for (const { data, tex, meta } of this.planeObjs.values()) {
      if (v.disp === 1) break;
      const n = meta.W * meta.H, val = new Float32Array(n);
      let lo = -12, hi = 12, lut: 'div' | 'seq' = 'div';
      if (mode === 'level' || mode === 'diff') {
        for (let c = 0; c < n; c++) { const cc = meta.off + c; val[c] = lvl(r, cc, k, frac) - (useRef ? lvl(ref!, cc, k, frac) : 0); }
        if (mode === 'level') { const air: number[] = []; for (let c = 0; c < n; c++) if (!r.mask[meta.off + c]) air.push(val[c]); air.sort((a, b) => a - b); const med = air[air.length >> 1] || 0; for (let c = 0; c < n; c++) val[c] -= med; }
      } else if (mode === 'dip' || mode === 'ripple') {
        const ka = kOf(r.freqs, v.fa), kb = kOf(r.freqs, v.fb), cur = new Float32Array(kb - ka + 1), fq = r.freqs.subarray(ka, kb + 1);
        for (let c = 0; c < n; c++) { const cc = meta.off + c; if (r.mask[cc] === 2) continue; for (let j = ka; j <= kb; j++) cur[j - ka] = lvl(r, cc, j, frac); val[c] = mode === 'dip' ? -dipOf(cur, fq, 0, 1e9).depth : rippleOf(cur, fq, 0, 1e9); }
        lut = 'seq'; lo = 0; hi = mode === 'dip' ? 20 : 8;
      } else if (mode === 'wave') {
        let mx = 0; const cr = Math.cos(phase), ci = Math.sin(phase);
        for (let c = 0; c < n; c++) { const o = k * r.nP + meta.off + c; if (!r.mask[meta.off + c]) mx = Math.max(mx, Math.hypot(r.re[o], r.im[o])); }
        for (let c = 0; c < n; c++) { const o = k * r.nP + meta.off + c; val[c] = (r.re[o] * cr - r.im[o] * ci) / (mx || 1); }
        lo = -1; hi = 1;
      } else {
        const { out, scale } = v.impBand ? this.filtered('p' + k, r.frames, r.nPlane, r, f, (c) => r.mask[c] === 2) : { out: r.frames, scale: r.impScale };
        const fi = Math.min(r.nFr - 1, Math.max(0, Math.round(v.time)));
        for (let c = 0; c < n; c++) { const x = out[fi * r.nPlane + meta.off + c] / scale; val[c] = Math.sign(x) * Math.min(1, Math.sqrt(Math.abs(x))); }
        lo = -1; hi = 1;
      }
      const L = luts[lut], nb = luts.neutral;
      for (let c = 0; c < n; c++) {
        const m = r.mask[meta.off + c], o = c * 4;
        if (m === 2) { data[o + 3] = 0; continue; }
        const u = Math.max(0, Math.min(255, Math.round((val[c] - lo) / (hi - lo) * 255)));
        let R = L[u * 3], G = L[u * 3 + 1], B = L[u * 3 + 2];
        if (m === 1) { R = (R + nb[0]) >> 1; G = (G + nb[1]) >> 1; B = (B + nb[2]) >> 1; }
        data[o] = R; data[o + 1] = G; data[o + 2] = B; data[o + 3] = 255;
      }
      tex.needsUpdate = true;
    }
    // 3D-Feld
    if (this.cloud && v.disp !== 2) {
      const n = r.nV, val = new Float32Array(n), kv = Math.min(r.nFv - 1, Math.round(k / 4)), hv = Math.round(24 / frac / 4);
      const vl = (res: { vpow: Float32Array; nFv: number }, c: number, kk: number) => { let s = 0, m = 0; for (let j = Math.max(0, kk - hv); j <= Math.min(res.nFv - 1, kk + hv); j++) { s += res.vpow[j * n + c]; m++; } return 10 * Math.log10(s / m + 1e-30); };
      let lo = -12, hi = 12, lut: 'div' | 'seq' = 'div', sym = true;
      if (mode === 'level' || mode === 'diff') {
        const rv = useRef && ref!.nV === n;
        for (let c = 0; c < n; c++) val[c] = vl(r, c, kv) - (rv ? vl(ref!, c, kv) : 0);
        if (mode === 'level') { const s = Array.from(val).sort((a, b) => a - b), med = s[s.length >> 1]; for (let c = 0; c < n; c++) val[c] -= med; }
      } else if (mode === 'dip' || mode === 'ripple') {
        const ka = Math.round(kOf(r.freqs, v.fa) / 4), kb = Math.min(r.nFv - 1, Math.round(kOf(r.freqs, v.fb) / 4)), cur = new Float32Array(kb - ka + 1);
        for (let c = 0; c < n; c++) {
          for (let j = ka; j <= kb; j++) cur[j - ka] = vl(r, c, j);
          let mn = 1e9, s = 0, s2 = 0; for (const x of cur) { mn = Math.min(mn, x); s += x; s2 += x * x; }
          const m = s / cur.length; val[c] = mode === 'dip' ? m - mn : Math.sqrt(Math.max(0, s2 / cur.length - m * m));
        }
        lut = 'seq'; sym = false; lo = 0; hi = mode === 'dip' ? 20 : 8;
      } else if (mode === 'wave') {
        let mx = 0; const o = kv * n, cr = Math.cos(phase), ci = Math.sin(phase);
        for (let c = 0; c < n; c++) mx = Math.max(mx, Math.hypot(r.vre[o + c], r.vim[o + c]));
        for (let c = 0; c < n; c++) val[c] = (r.vre[o + c] * cr - r.vim[o + c] * ci) / (mx || 1);
        lo = -1; hi = 1;
      } else {
        const { out, scale } = v.impBand ? this.filtered('v' + k, r.vframes, r.nV, r, f) : { out: r.vframes, scale: r.vImpScale };
        const fi = Math.min(r.nFr - 1, Math.max(0, Math.round(v.time)));
        for (let c = 0; c < n; c++) { const x = out[fi * n + c] / scale; val[c] = Math.sign(x) * Math.min(1, Math.sqrt(Math.abs(x))); }
        lo = -1; hi = 1;
      }
      const L = luts[lut], attr = this.cloud.geometry.attributes.rgba as THREE.BufferAttribute, d = attr.array as Uint8Array, thr = v.thr;
      for (let c = 0; c < n; c++) {
        const t = sym ? Math.abs(val[c]) / hi : (val[c] - lo) / (hi - lo);
        const a = Math.max(0, Math.min(1, (t - thr) / Math.max(0.05, 1 - thr)));
        const u = Math.max(0, Math.min(255, Math.round((val[c] - lo) / (hi - lo) * 255))), o = c * 4;
        d[o] = L[u * 3]; d[o + 1] = L[u * 3 + 1]; d[o + 2] = L[u * 3 + 2]; d[o + 3] = Math.round(255 * (a > 0 ? 0.25 + 0.7 * a : 0));
      }
      attr.needsUpdate = true;
    }
    this.dirty = true;
    const fs = fmtHzShort(f);
    const where = ['im Raum', 'der Ebene', 'von Ebene bzw. Raum'][v.disp - 1];
    if (mode === 'level') return { lut: 'div', label: 'Pegel bei ' + fs + ', relativ zum Median ' + where + ', dB', ticks: ['−12', '−6', '0', '+6', '+12'] };
    if (mode === 'diff') return { lut: 'div', label: 'Änderung zum Vergleich bei ' + fs + ', dB', ticks: ['−12', '−6', '0', '+6', '+12'] };
    if (mode === 'dip') return { lut: 'seq', label: 'Tiefster Einbruch ' + v.fa + '–' + v.fb + ' Hz, dB unter dem Mittel', ticks: ['0', '−5', '−10', '−15', '−20'] };
    if (mode === 'ripple') return { lut: 'seq', label: 'Welligkeit ' + v.fa + '–' + v.fb + ' Hz, Standardabweichung in dB', ticks: ['0', '2', '4', '6', '8'] };
    if (mode === 'wave') return { lut: 'div', label: 'Schalldruck bei ' + fs + ', Momentaufnahme', ticks: ['Unterdruck', '', 'Überdruck'] };
    return { lut: 'div', label: (v.impBand ? 'Schalldruck im Band um ' + fs : 'Schalldruck, breitbandig') + ', Wurzelskala', ticks: ['Unterdruck', '', 'Überdruck'] };
  }
  private filtered(tag: string, frames: Float32Array, n: number, r: Result, f: number, skip?: (c: number) => boolean) {
    const key = tag + '|' + r.key;
    if (this.cache[tag[0]]?.key !== key) { const b = bandFilter(frames, n, r.nFr, r.frameDt, f, skip); this.cache[tag[0]] = { key, ...b }; }
    return this.cache[tag[0]];
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const fmtHzShort = (f: number) => (f >= 100 ? Math.round(f) : f.toFixed(1).replace('.', ',')) + ' Hz';

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh; if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else if (mat) { const sm = mat as THREE.SpriteMaterial; if (sm.map) sm.map.dispose(); mat.dispose(); }
  });
}
function holeTexture(color: string, open: number) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; g.fillStyle = color; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(0,0,0,0.75)'; g.beginPath(); g.arc(32, 32, 32 * Math.sqrt(4 * Math.min(0.7, open) / Math.PI), 0, 7); g.fill();
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = 4;
  return tx;
}
function textSprite(text: string, x: number, y: number, z: number, color: string, scale: number) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d')!; g.font = '600 46px "IBM Plex Sans", Arial, sans-serif';
  const w = Math.min(500, g.measureText(text).width + 36), x0 = (512 - w) / 2;
  g.fillStyle = color; g.beginPath(); g.roundRect(x0, 14, w, 68, 20); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50, 470);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, depthTest: false, transparent: true }));
  sp.scale.set(scale * 512 / 96 * 0.5, scale * 0.5, 1); sp.position.set(x, y, z); sp.renderOrder = 20;
  return sp;
}
