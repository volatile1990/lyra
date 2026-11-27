import { api } from './api';
import type { Material, Measurement, Project, ProjectInfo, RoomElement, TemplateInfo, Vec3 } from './types';
import { buildSimInput, channelsOf, fMaxOf } from './sim/geometry';
import { prepare, type Reference, type Result } from './sim/analysis';
import type { SimResult } from './sim/core';
import SimWorker from './sim/worker?worker';
import { hf } from './hf/state.svelte';

export type Selection = { kind: 'probe'; id: string } | { kind: 'plane'; plane: 'h' | 'x' | 'z'; c: number; world: Vec3 };
export type Mode = 'level' | 'dip' | 'ripple' | 'wave' | 'impulse' | 'diff';

let uid = 0;
const newId = () => 'e' + Date.now().toString(36) + (uid++).toString(36);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

class AppState {
  projects = $state<ProjectInfo[]>([]);
  templates = $state<TemplateInfo[]>([]);
  project = $state<Project | null>(null);
  materials = $state<Material[]>([]);
  selection = $state<string[]>([]);
  saveState = $state<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  message = $state('');
  matState = $state<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  canUndo = $state(false);
  canRedo = $state(false);
  revision = $state(0);                 // zählt jede Änderung am Raum (für die 3D-Ansicht)

  running = $state(false);
  progress = $state(0);
  status = $state('');
  result = $state.raw<Result | null>(null);
  ref = $state.raw<Reference | null>(null);
  dirtySim = $state(false);
  sel = $state<Selection>({ kind: 'probe', id: '' });
  view = $state({ mode: 'level' as Mode, fk: 0, frac: 12, fa: 150, fb: 300, time: 0, play: false, impBand: false, disp: 1, thr: 0.5, showH: true, showX: false, showZ: false, showModel: true, ghost: false, cf0: 20, cf1: 20000 });

  private history: string[] = [];
  private future: string[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private matTimer: ReturnType<typeof setTimeout> | null = null;
  private worker: Worker | null = null;
  private lastSimKey = '';

  selected = $derived(this.selection.length === 1 ? this.project?.elements.find((e) => e.id === this.selection[0]) ?? null : null);
  selectedMany = $derived(this.project ? this.project.elements.filter((e) => this.selection.includes(e.id)) : []);
  get selectedId() { return this.selection.length === 1 ? this.selection[0] : null; }
  channels = $derived(this.project ? channelsOf(this.project) : []);
  materialMap = $derived(new Map(this.materials.map((m) => [m.id, m])));

  async init() {
    try {
      const [projects, templates, materials] = await Promise.all([api.projects(), api.templates(), api.materials()]);
      this.projects = projects; this.templates = templates; this.materials = materials;
      const want = decodeURIComponent(location.hash.slice(1));
      const id = projects.find((p) => p.id === want)?.id || projects[0]?.id;
      if (id) await this.open(id);
    } catch (e) { this.message = (e as Error).message; }
    addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && id !== this.project?.id) this.open(id); });
  }

  async open(id: string) {
    await this.flushSave();
    try {
      const p = await api.project(id);
      p.measurements ||= [];
      if (!this.projects.some((x) => x.id === id)) this.projects = await api.projects();
      this.project = p; this.selection = []; this.history = []; this.future = []; this.syncUndo();
      this.result = null; this.ref = null; this.lastSimKey = ''; hf.reset();
      const firstListener = p.elements.find((e) => e.kind === 'listener');
      this.sel = { kind: 'probe', id: firstListener?.id || '' };
      if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
      this.revision++;
      this.status = '';
      this.message = '';
    } catch (e) { this.message = (e as Error).message; }
  }
  async refreshList() { this.projects = await api.projects(); }
  async create(name: string, template: string, copyOf?: string) {
    await this.flushSave();
    const p = await api.create({ name, template, copyOf });
    await this.refreshList(); await this.open(p.id);
  }
  async removeProject() {
    if (!this.project) return;
    const id = this.project.id; await api.remove(id); this.project = null; await this.refreshList();
    if (this.projects[0]) await this.open(this.projects[0].id);
  }

  // ---------- Änderungen mit Rückgängig ----------
  edit(fn: (p: Project) => void) {
    if (!this.project) return;
    this.history.push(JSON.stringify(this.project)); if (this.history.length > 80) this.history.shift();
    this.future = [];
    fn(this.project);
    this.afterChange();
  }
  undo() { if (!this.project || !this.history.length) return; this.future.push(JSON.stringify(this.project)); this.project = JSON.parse(this.history.pop()!); this.afterChange(); }
  redo() { if (!this.project || !this.future.length) return; this.history.push(JSON.stringify(this.project)); this.project = JSON.parse(this.future.pop()!); this.afterChange(); }
  private syncUndo() { this.canUndo = this.history.length > 0; this.canRedo = this.future.length > 0; }
  private afterChange() {
    this.syncUndo(); this.revision++;
    this.saveState = 'dirty';
    this.dirtySim = this.simKey() !== this.lastSimKey && !!this.result;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 700);
  }
  async save() {
    if (!this.project) return;
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    this.saveState = 'saving';
    try { const r = await api.save($state.snapshot(this.project) as Project); this.project.updated = r.updated; this.saveState = 'saved'; this.message = ''; }
    catch (e) { this.saveState = 'error'; this.message = 'Speichern fehlgeschlagen: ' + (e as Error).message; }
  }
  async flushSave() { if (this.saveTimer) await this.save(); }

  // ---------- Elemente ----------
  update(id: string, patch: Partial<RoomElement>) { this.edit((p) => { const e = p.elements.find((x) => x.id === id); if (e) Object.assign(e, patch); }); }
  add(tpl: Omit<RoomElement, 'id' | 'at'> & { size?: Vec3 }) {
    if (!this.project) return;
    const r = this.project.room, size = tpl.size || [0, 0, 0];
    const at: Vec3 = tpl.kind === 'listener' ? [r.width / 2, 1.1, r.length * 0.6] : [round(r.width / 2 - size[0] / 2), 0, round(r.length / 2 - size[2] / 2)];
    const el = { ...clone(tpl), id: newId(), at } as RoomElement;
    this.edit((p) => { p.elements.push(el); });
    this.selection = [el.id];
  }
  // ---------- Auswahl und Baugruppen ----------
  // Gruppen sind Pfade wie „Reihe 1 / Sessel links“. Eine Baugruppe umfasst alle Elemente darunter.
  select(id: string | null, additive = false) {
    if (!id) { this.selection = []; return; }
    if (additive) this.selection = this.selection.includes(id) ? this.selection.filter((x) => x !== id) : [...this.selection, id];
    else this.selection = [id];
  }
  inGroup(path: string) { return (this.project?.elements || []).filter((e) => e.group === path || e.group.startsWith(path + ' / ')).map((e) => e.id); }
  selectGroup(path: string, additive = false) {
    const ids = this.inGroup(path);
    this.selection = additive ? [...new Set([...this.selection, ...ids])] : ids;
  }
  /** gemeinsamer Gruppenpfad der Auswahl (oder leer) */
  commonGroup(): string {
    const els = this.selectedMany; if (!els.length) return '';
    let parts = els[0].group.split(' / ');
    for (const e of els) { const q = e.group.split(' / '); let i = 0; while (i < parts.length && parts[i] === q[i]) i++; parts = parts.slice(0, i); }
    return parts.join(' / ');
  }
  moveSelection(delta: Vec3) {
    const ids = new Set(this.selection); if (!ids.size || delta.every((d) => Math.abs(d) < 0.0005)) return;
    this.edit((p) => { p.elements.forEach((e) => { if (ids.has(e.id)) e.at = [round3(e.at[0] + delta[0]), round3(e.at[1] + delta[1]), round3(e.at[2] + delta[2])]; }); });
  }
  duplicateSelection(mirror = false) {
    if (!this.project || !this.selection.length) return;
    const W = this.project.room.width, ids = new Set(this.selection), group = this.commonGroup();
    const many = ids.size > 1;
    const copies: RoomElement[] = [];
    for (const src of this.project.elements) {
      if (!ids.has(src.id)) continue;
      const el = clone($state.snapshot(src)) as RoomElement; el.id = newId();
      if (mirror) {
        const w = el.kind === 'listener' ? 0 : el.size[0];
        el.at = [round3(W - el.at[0] - w), el.at[1], el.at[2]];
        el.name = swapSide(el.name); el.group = swapSide(el.group);
        if (el.kind === 'source') { el.face = el.face === 'left' ? 'right' : el.face === 'right' ? 'left' : el.face; el.channels = el.channels.map(swapChannel); }
      } else {
        el.at = [round3(el.at[0] + 0.2), el.at[1], round3(el.at[2] + 0.2)];
        if (many && group) el.group = group + ' (Kopie)' + el.group.slice(group.length); else el.name = el.name + ' (Kopie)';
      }
      if (mirror && many && group && swapSide(group) === group) el.group = group + ' (gespiegelt)' + el.group.slice(group.length);
      copies.push(el);
    }
    this.edit((p) => { const last = Math.max(...p.elements.map((e, i) => (ids.has(e.id) ? i : -1))); p.elements.splice(last + 1, 0, ...copies); });
    this.selection = copies.map((e) => e.id);
  }
  removeSelection() {
    const ids = new Set(this.selection); if (!ids.size) return;
    this.edit((p) => { p.elements = p.elements.filter((e) => !ids.has(e.id)); p.measurements = p.measurements.filter((m) => !ids.has(m.listener)); });
    this.selection = [];
  }
  setSelection(patch: { group?: string; material?: string; enabled?: boolean }) {
    const ids = new Set(this.selection);
    this.edit((p) => { p.elements.forEach((e) => {
      if (!ids.has(e.id)) return;
      if (patch.group !== undefined) e.group = patch.group;
      if (patch.enabled !== undefined) e.enabled = patch.enabled;
      if (patch.material !== undefined && e.kind === 'block') e.material = patch.material;
    }); });
  }
  /** Gruppenpfad der Auswahl umbenennen: gemeinsamen Anfang ersetzen, Untergruppen bleiben erhalten */
  regroupSelection(to: string) {
    const from = this.commonGroup(), ids = new Set(this.selection), target = normGroup(to); if (!target) return;
    this.edit((p) => { p.elements.forEach((e) => { if (ids.has(e.id)) e.group = from ? target + e.group.slice(from.length) : target; }); });
  }
  duplicate(id: string, mirror = false) { this.selection = [id]; this.duplicateSelection(mirror); }
  remove(id: string) { this.selection = [id]; this.removeSelection(); }
  move(id: string, dir: -1 | 1) { this.edit((p) => { const i = p.elements.findIndex((e) => e.id === id), j = i + dir; if (i < 0 || j < 0 || j >= p.elements.length) return; [p.elements[i], p.elements[j]] = [p.elements[j], p.elements[i]]; }); }
  setGroupEnabled(group: string, on: boolean) { const ids = new Set(this.inGroup(group)); this.edit((p) => { p.elements.forEach((e) => { if (ids.has(e.id)) e.enabled = on; }); }); }

  // ---------- Materialien ----------
  setMaterials(fn: (m: Material[]) => void) {
    fn(this.materials); this.matState = 'dirty'; this.revision++;
    this.dirtySim = !!this.result;
    if (this.matTimer) clearTimeout(this.matTimer);
    this.matTimer = setTimeout(async () => {
      this.matState = 'saving';
      try { await api.saveMaterials($state.snapshot(this.materials) as Material[]); this.matState = 'saved'; }
      catch (e) { this.matState = 'error'; this.message = 'Materialien nicht gespeichert: ' + (e as Error).message; }
    }, 700);
  }
  async resetMaterials() { const d = await api.defaultMaterials(); this.setMaterials((m) => { m.splice(0, m.length, ...d); }); }
  usage(matId: string) { return this.project ? this.project.elements.filter((e) => e.kind !== 'listener' && e.material === matId).length : 0; }

  // ---------- Messungen ----------
  addMeasurement(m: Omit<Measurement, 'id'>) { this.edit((p) => { p.measurements.push({ ...m, id: newId() }); }); }
  removeMeasurement(id: string) { this.edit((p) => { p.measurements = p.measurements.filter((m) => m.id !== id); }); }

  // ---------- Simulation ----------
  private simKey() {
    if (!this.project) return '';
    const p = this.project;
    return JSON.stringify([p.elements.filter((e) => e.kind !== 'listener'), p.elements.filter((e) => e.kind === 'listener').map((e) => [e.id, e.at, e.enabled]), p.room, p.sim, this.materials]);
  }
  run() {
    if (!this.project) return;
    if (this.running) { this.worker?.terminate(); this.worker = null; this.running = false; this.status = 'Abgebrochen.'; hf.cancel(); return; }
    const p = $state.snapshot(this.project) as Project, s = p.sim;
    if (!this.channels.find((c) => c.id === s.channel)) { this.status = 'Für den Kanal ' + s.channel + ' ist kein aktiver Lautsprecher vorhanden.'; return; }
    const input = buildSimInput(p, $state.snapshot(this.materials) as Material[], { channel: s.channel, dx: s.dx, duration: s.duration });
    const key = this.simKey(), planeKey = JSON.stringify([s.planes, s.dx]);
    const t0 = performance.now();
    this.running = true; this.progress = 0;
    this.status = 'Rechne ' + String(Math.round(s.dx * 100)).replace('.', ',') + '-cm-Raster, ' + String(s.duration).replace('.', ',') + ' s Schall …';
    const w = new SimWorker(); this.worker = w;
    w.onmessage = (ev: MessageEvent) => {
      const d = ev.data;
      if (d.type === 'p') { this.progress = d.v; return; }
      w.terminate(); this.worker = null; this.running = false;
      if (d.type === 'err') { this.status = 'Die Rechnung ist fehlgeschlagen: ' + d.msg; return; }
      const secs = (performance.now() - t0) / 1000;
      const prevF = this.result ? this.result.freqs[this.view.fk] : 200;
      const r = prepare(d.r as SimResult, { label: this.scenarioLabel(), channel: s.channel, planeKey, seconds: secs });
      this.result = r; this.lastSimKey = key; this.dirtySim = false;
      this.view.fk = Math.max(0, Math.min(r.freqs.length - 1, Math.round(48 * Math.log2(prevF / r.freqs[0]))));
      this.view.time = Math.min(this.view.time, r.nFr - 1);
      if (this.view.mode === 'diff' && !this.refMatches()) this.view.mode = 'level';
      if (this.sel.kind === 'plane') this.sel = { kind: 'probe', id: this.project?.elements.find((e) => e.kind === 'listener')?.id || '' };
      this.status = r.cells.toLocaleString('de-DE') + ' Zellen · ' + r.steps.toLocaleString('de-DE') + ' Zeitschritte · ' + secs.toFixed(1).replace('.', ',') + ' s gerechnet · gültig bis ' + fMaxOf(s.dx) + ' Hz.';
    };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); this.worker = null; this.running = false; this.status = 'Der Rechenkern konnte nicht starten: ' + e.message; };
    w.postMessage(input);
    hf.run(p, $state.snapshot(this.materials) as Material[], s.channel);   // Hochton (geometrische Akustik) parallel
  }
  scenarioLabel() {
    const p = this.project!; const off = p.elements.filter((e) => e.group === 'Varianten' && e.enabled).map((e) => e.name.replace(/^Variante:\s*/, ''));
    return p.sim.channel + (off.length ? ' · ' + off.join(', ') : '');
  }
  keepAsReference() {
    const r = this.result; if (!r) return;
    this.ref = { pow: r.pow, vpow: r.vpow, nP: r.nP, nV: r.nV, nFv: r.nFv, freqs: r.freqs, dx: r.dx, planeKey: r.planeKey, label: r.label + ' (' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ')', probes: r.probes };
  }
  refMatches() { const r = this.result, f = this.ref; return !!(r && f && f.nP === r.nP && f.nV === r.nV && f.freqs.length === r.freqs.length && f.dx === r.dx && f.planeKey === r.planeKey); }
}

const round = (v: number) => Math.round(v * 100) / 100;
const round3 = (v: number) => Math.round(v * 1000) / 1000;
export const normGroup = (g: string) => g.split('/').map((s) => s.trim()).filter(Boolean).join(' / ');
function swapSide(n: string) { return n.replace(/links|rechts/g, (m) => (m === 'links' ? 'rechts' : 'links')).replace(/Links|Rechts/g, (m) => (m === 'Links' ? 'Rechts' : 'Links')); }
function swapChannel(c: string) {
  const map: Record<string, string> = { L: 'R', R: 'L', FWL: 'FWR', FWR: 'FWL', SL: 'SR', SR: 'SL', SBL: 'SBR', SBR: 'SBL', TFL: 'TFR', TFR: 'TFL', TSL: 'TSR', TSR: 'TSL', TSBL: 'TSBR', TSBR: 'TSBL' };
  return map[c] || c;
}

export const app = new AppState();
