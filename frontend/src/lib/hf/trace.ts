// Geometrische Akustik für den Hochton: Spiegelquellen bis zur gewählten Ordnung für den frühen Teil, stochastische
// Strahlverfolgung (mit Streuung) für den späten Teil. Läuft im Web Worker auf derselben Quadergeometrie wie die
// Wellensimulation. Die Quader werden in ein ungleichmäßiges Raster zerlegt, dessen Gitterlinien genau die Quaderkanten
// sind; jede Zelle trägt das zuletzt eingetragene Element (spätere Elemente überschreiben frühere, wie im FDTD-Kern).
// Pegel beziehen sich wie dort auf dieselbe Quelle im Freifeld in 1 m.

import { AIR_M, BANDS, NB, RIGID_ALPHA, SCATTER, stackAlpha, airAbsorption, type Layer } from './absorption.ts';

export type HfKind = 'rigid' | 'porous' | 'air' | 'perforated';
export interface HfBox { b: [number, number, number, number, number, number]; kind: HfKind; sigma?: number; tau?: number[]; name: string }
export interface HfSource { x: number; y: number; z: number; dir: [number, number, number]; w: number; delay: number; name: string }
export interface HfProbe { id: string; name: string; x: number; y: number; z: number }
export interface HfInput {
  W: number; H: number; L: number;
  boxes: HfBox[]; sources: HfSource[]; listeners: HfProbe[];
  order: number;        // höchste Spiegelquellenordnung
  rays: number;         // Strahlen je Quelle für den späten Teil
  findRays: number;     // Strahlen je Quelle zur Suche der Spiegelquellen
  radius: number;       // Empfängerkugel in m
  tmax: number;         // längste Laufzeit in s
  seed?: number;
}
export interface HfArrival { t: number; e: number[]; sign: number; order: number; surf: number[]; pts: number[] | null; src: number }
export interface HfListenerResult {
  id: string; inside: string | null;
  arrivals: HfArrival[];   // Direktschall und Spiegelquellen, nach Zeit sortiert
  hist: Float32Array;      // Energie der Strahlen je Band und Zeitfenster [b * nBins + i]
  total: number[];         // Gesamtenergie je Band (bezogen auf 1 m Freifeld)
  edt: number[]; t20: number[]; t30: number[];
  pow: Float32Array;       // |P|² auf dem 1/48-Oktav-Raster ab f0 (NaN unterhalb von fLow)
}
export interface HfResult {
  bands: number[]; f0: number; nK: number; fLow: number; binDt: number; nBins: number;
  names: string[]; sources: string[]; listeners: HfListenerResult[];
  moved: string[]; stats: { cells: number; planes: number; paths: number; rays: number; ms: number; order: number };
}

const AIR = 0, RIGID = 1, POROUS = 2, PERF = 3;
const CLS: Record<HfKind, number> = { air: AIR, rigid: RIGID, porous: POROUS, perforated: PERF };
const C = 343, EPS = 1e-7;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- Raster aus Quaderkanten ----------
export class Scene {
  ax: Float64Array[];            // Gitterlinien je Achse
  n: [number, number, number];
  cell: Int16Array;              // Element-Index je Zelle, −1 = Raumluft
  cls: Uint8Array;               // Klasse je Element
  names: string[];
  boxes: HfBox[];
  private stackCache = new Map<number, number[]>();
  private stackKeyCache = new Map<string, number[]>();

  W: number; H: number; L: number;

  constructor(W: number, H: number, L: number, boxes: HfBox[]) {
    this.W = W; this.H = H; this.L = L;
    this.boxes = boxes;
    const size = [W, H, L];
    this.ax = [0, 1, 2].map((a) => {
      const v = [0, size[a]];
      for (const bx of boxes) for (const q of [bx.b[2 * a], bx.b[2 * a + 1]]) if (q > 0 && q < size[a]) v.push(q);
      v.sort((p, q) => p - q);
      const out: number[] = [];
      for (const q of v) if (!out.length || q - out[out.length - 1] > 1e-4) out.push(q);
      out[out.length - 1] = size[a];
      return Float64Array.from(out);
    });
    this.n = [this.ax[0].length - 1, this.ax[1].length - 1, this.ax[2].length - 1];
    const [nx, ny, nz] = this.n;
    this.cell = new Int16Array(nx * ny * nz).fill(-1);
    this.cls = Uint8Array.from(boxes.map((b) => CLS[b.kind] ?? RIGID));
    this.names = boxes.map((b) => b.name);
    const near = (a: number, q: number) => { const arr = this.ax[a]; let lo = 0, hi = arr.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= q) lo = m; else hi = m; } return q - arr[lo] < arr[hi] - q ? lo : hi; };
    boxes.forEach((bx, e) => {
      const r = [0, 1, 2].map((a) => [near(a, Math.max(0, Math.min(size[a], bx.b[2 * a]))), near(a, Math.max(0, Math.min(size[a], bx.b[2 * a + 1])))]);
      for (let i = r[0][0]; i < r[0][1]; i++) for (let j = r[1][0]; j < r[1][1]; j++) { const o = (i * ny + j) * nz; for (let k = r[2][0]; k < r[2][1]; k++) this.cell[o + k] = e; }
    });
  }
  idx(i: number, j: number, k: number) { return (i * this.n[1] + j) * this.n[2] + k; }
  clsAt(i: number, j: number, k: number) { const e = this.cell[this.idx(i, j, k)]; return e < 0 ? AIR : this.cls[e]; }
  /** Zelle einer Koordinate; liegt sie auf einer Gitterlinie, entscheidet die Richtung d */
  locate(a: number, q: number, d: number): number {
    const arr = this.ax[a], n = arr.length - 1; let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= q) lo = m; else hi = m; }
    let i = lo;
    if (d < 0 && i > 0 && Math.abs(q - arr[i]) < 1e-6) i--;
    else if (d > 0 && i < n - 1 && Math.abs(q - arr[i + 1]) < 1e-6) i++;
    return Math.max(0, Math.min(n - 1, i));
  }
  cellOf(p: number[], d: number[]): [number, number, number] { return [this.locate(0, p[0], d[0]), this.locate(1, p[1], d[1]), this.locate(2, p[2], d[2])]; }

  /** Absorptionsgrade einer porösen Fläche: Schichtfolge entlang der Normalen bis zum schallharten Grund */
  porousAlpha(ci: number[], a: number, s: number): number[] {
    const key = this.idx(ci[0], ci[1], ci[2]) * 6 + a * 2 + (s > 0 ? 1 : 0);
    const hit = this.stackCache.get(key); if (hit) return hit;
    // Luft zwischen zwei Schichten oder vor dem Grund zählt als Luftspalt, solange dahinter innerhalb von 0,6 m eine
    // schallharte Fläche oder die Raumhülle kommt; sonst gilt die Dämmung als frei stehend auf schallhartem Grund.
    const layers: Layer[] = [], c = [ci[0], ci[1], ci[2]], arr = this.ax[a];
    let depth = 0, gap = 0, backed = true;
    while (c[a] >= 0 && c[a] < this.n[a]) {
      const e = this.cell[this.idx(c[0], c[1], c[2])], k = e < 0 ? AIR : this.cls[e];
      if (k === RIGID) break;
      const d = arr[c[a] + 1] - arr[c[a]], sg = k === POROUS ? this.boxes[e].sigma || 5000 : 0;
      gap = sg ? 0 : gap + d; depth += d;
      if (gap > 0.6 || depth > 1.5) { backed = false; break; }
      const last = layers[layers.length - 1];
      if (last && last.sigma === sg) last.d += d; else layers.push({ sigma: sg, d });
      c[a] += s;
    }
    if (!backed) while (layers.length && layers[layers.length - 1].sigma === 0) layers.pop();
    const sk = layers.map((l) => l.sigma + ':' + l.d.toFixed(3)).join('|');
    let al = this.stackKeyCache.get(sk);
    if (!al) { al = stackAlpha(layers); this.stackKeyCache.set(sk, al); }
    this.stackCache.set(key, al);
    return al;
  }
  /** Reflexionsfaktor (Energie) je Band an der Fläche zwischen Luftzelle und Zelle ci (außerhalb = Raumhülle) */
  reflect(ci: number[] | null, a: number, s: number): number[] {
    if (!ci) return RIGID_ALPHA.map((x) => 1 - x);
    const e = this.cell[this.idx(ci[0], ci[1], ci[2])], k = e < 0 ? AIR : this.cls[e];
    if (k === POROUS) return this.porousAlpha(ci, a, s).map((x) => 1 - x);
    if (k === PERF) return (this.boxes[e].tau || BANDS.map(() => 0)).map((t) => 1 - t);
    return RIGID_ALPHA.map((x) => 1 - x);
  }
  /** Name der Fläche für die Beschriftung: Element oder Raumhülle */
  surfName(ci: number[] | null, a: number, s: number): number {
    if (ci) { const e = this.cell[this.idx(ci[0], ci[1], ci[2])]; if (e >= 0) return e; }
    return this.boxes.length + a * 2 + (s > 0 ? 1 : 0);
  }
  allNames(): string[] { return [...this.names, 'Wand links', 'Wand rechts', 'Boden', 'Decke', 'Frontwand', 'Rückwand']; }
}

// ---------- Strahlschritt durch das Raster ----------
interface Ev { t: number; a: number; s: number; next: number[] | null; kind: number }
/**
 * Läuft von p in Richtung d (Einheitsvektor) ab Zelle c bis zum ersten Eintritt in eine Fläche:
 * schallhart/porös, Lochplatte (nur beim Eintritt aus Luft) oder Raumhülle. Liefert null, wenn tmax vorher erreicht ist.
 * c wird fortgeschrieben (zuletzt durchlaufene Zelle vor dem Ereignis).
 */
function march(sc: Scene, p: number[], d: number[], c: number[], tmax: number): Ev | null {
  const n = sc.n, ax = sc.ax;
  const step = [d[0] > 0 ? 1 : -1, d[1] > 0 ? 1 : -1, d[2] > 0 ? 1 : -1];
  const tn = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) { tn[a] = Infinity; continue; }
    const edge = ax[a][c[a] + (step[a] > 0 ? 1 : 0)];
    tn[a] = (edge - p[a]) / d[a]; if (tn[a] < 0) tn[a] = 0;
  }
  let cur = sc.clsAt(c[0], c[1], c[2]);
  for (let guard = 0; guard < 100000; guard++) {
    const a = tn[0] < tn[1] ? (tn[0] < tn[2] ? 0 : 2) : (tn[1] < tn[2] ? 1 : 2);
    const t = tn[a];
    if (t >= tmax) return null;
    const ni = c[a] + step[a];
    if (ni < 0 || ni >= n[a]) return { t, a, s: step[a], next: null, kind: RIGID };
    const nc = [c[0], c[1], c[2]]; nc[a] = ni;
    const k = sc.clsAt(nc[0], nc[1], nc[2]);
    if (k === RIGID || k === POROUS) return { t, a, s: step[a], next: nc, kind: k };
    if (k === PERF && cur !== PERF) return { t, a, s: step[a], next: nc, kind: PERF };
    c[a] = ni; cur = k;
    const edge = ax[a][ni + (step[a] > 0 ? 1 : 0)];
    tn[a] = (edge - p[a]) / d[a];
  }
  return null;
}

/** Durchlass (Energie je Band) der Strecke a → b; null, wenn verdeckt */
function segment(sc: Scene, a: number[], b: number[]): number[] | null {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return BANDS.map(() => 1);
  const d = [v[0] / len, v[1] / len, v[2] / len];
  const c = sc.cellOf(a, d);
  if (sc.clsAt(c[0], c[1], c[2]) === RIGID || sc.clsAt(c[0], c[1], c[2]) === POROUS) return null;
  let tau: number[] | null = null, t0 = 0;
  const p = [a[0], a[1], a[2]];
  for (;;) {
    const ev = march(sc, p, d, c, len - t0 - 1e-6);
    if (!ev) return tau || BANDS.map(() => 1);
    if (ev.kind !== PERF) return null;
    const e = sc.cell[sc.idx(ev.next![0], ev.next![1], ev.next![2])], tb = sc.boxes[e].tau || BANDS.map(() => 0);
    tau = (tau || BANDS.map(() => 1)).map((x, i) => x * tb[i]);
    if (Math.max(...tau) < 1e-6) return null;
    t0 += ev.t; p[0] += d[0] * ev.t; p[1] += d[1] * ev.t; p[2] += d[2] * ev.t;
    c[0] = ev.next![0]; c[1] = ev.next![1]; c[2] = ev.next![2];
  }
}

// ---------- Spiegelquellen ----------
type Plane = number;   // ((a·2 + (s>0)) << 16) | Gitterlinie
const planeOf = (a: number, s: number, m: number): Plane => ((a * 2 + (s > 0 ? 1 : 0)) << 16) | m;

/** Pfade (Ebenenfolgen) mit rein spiegelnden Strahlen suchen */
function findSequences(sc: Scene, src: number[], order: number, count: number, rand: () => number): Plane[][] {
  const seen = new Set<string>(), out: Plane[][] = [];
  const c0 = sc.cellOf(src, [0, 0, 0]);
  for (let r = 0; r < count; r++) {
    const z = 2 * rand() - 1, ph = 2 * Math.PI * rand(), q = Math.sqrt(1 - z * z);
    const d = [q * Math.cos(ph), q * Math.sin(ph), z], p = [...src], c = [...c0];
    const seq: Plane[] = [];
    for (let guard = 0; seq.length < order && guard < 12; guard++) {
      const ev = march(sc, p, d, c, 50); if (!ev) break;
      p[0] += d[0] * ev.t; p[1] += d[1] * ev.t; p[2] += d[2] * ev.t;
      if (ev.kind === PERF) {
        const e = sc.cell[sc.idx(ev.next![0], ev.next![1], ev.next![2])], tau = sc.boxes[e].tau?.[3] ?? 0;
        if (rand() < tau) { c[0] = ev.next![0]; c[1] = ev.next![1]; c[2] = ev.next![2]; continue; }
      }
      const m = ev.s > 0 ? c[ev.a] + 1 : c[ev.a];
      seq.push(planeOf(ev.a, ev.s, m)); d[ev.a] = -d[ev.a];
      const key = seq.join(',');
      if (!seen.has(key)) { seen.add(key); out.push([...seq]); }
    }
  }
  return out;
}

interface Path { len: number; e: number[]; order: number; surf: number[]; pts: number[] }
/** Spiegelquellenpfad von src über die Ebenenfolge zu rcv prüfen */
function validate(sc: Scene, src: number[], rcv: number[], seq: Plane[]): Path | null {
  const imgs = [src];
  for (const pl of seq) {
    const a = (pl >> 16) >> 1, s = (pl >> 16) & 1 ? 1 : -1, cpos = sc.ax[a][pl & 0xffff];
    const prev = imgs[imgs.length - 1];
    if ((prev[a] - cpos) * s >= -EPS) return null;              // Quelle muss vor der Fläche liegen
    const im = [...prev]; im[a] = 2 * cpos - prev[a]; imgs.push(im);
  }
  const last = imgs[imgs.length - 1];
  const s0 = seq.length ? ((seq[seq.length - 1] >> 16) & 1 ? 1 : -1) : 0;
  if (seq.length) { const a = (seq[seq.length - 1] >> 16) >> 1, cpos = sc.ax[a][seq[seq.length - 1] & 0xffff]; if ((rcv[a] - cpos) * s0 >= -EPS) return null; }
  const len = Math.hypot(last[0] - rcv[0], last[1] - rcv[1], last[2] - rcv[2]);
  const e = BANDS.map(() => 1), surf: number[] = [];
  const pts: number[] = [rcv[0], rcv[1], rcv[2]];
  let q = rcv;
  for (let i = seq.length - 1; i >= 0; i--) {
    const pl = seq[i], a = (pl >> 16) >> 1, s = (pl >> 16) & 1 ? 1 : -1, m = pl & 0xffff, cpos = sc.ax[a][m], im = imgs[i + 1];
    const u = (cpos - q[a]) / (im[a] - q[a]);
    if (!(u > 1e-9 && u < 1 - 1e-9)) return null;
    const R = [q[0] + u * (im[0] - q[0]), q[1] + u * (im[1] - q[1]), q[2] + u * (im[2] - q[2])]; R[a] = cpos;
    // Fläche vorhanden? Luftseite frei, Rückseite Fläche
    const dIn = [R[0] - q[0], R[1] - q[1], R[2] - q[2]];
    const ci = sc.cellOf(R, dIn.map((x) => -x));
    const airI = s > 0 ? m - 1 : m, solI = s > 0 ? m : m - 1;
    if (airI < 0 || airI >= sc.n[a]) return null;
    const air = [...ci]; air[a] = airI;
    const ka = sc.clsAt(air[0], air[1], air[2]);
    if (ka !== AIR && ka !== PERF) return null;
    let solid: number[] | null = null;
    if (solI >= 0 && solI < sc.n[a]) {
      solid = [...ci]; solid[a] = solI;
      const ks = sc.clsAt(solid[0], solid[1], solid[2]);
      if (ks === AIR || (ks === PERF && ka === PERF)) return null;
    }
    const tr = segment(sc, q, R); if (!tr) return null;
    const rf = sc.reflect(solid, a, s);
    for (let b = 0; b < NB; b++) e[b] *= tr[b] * rf[b];
    surf.unshift(sc.surfName(solid, a, s));
    pts.unshift(R[0], R[1], R[2]);
    q = R;
  }
  const tr = segment(sc, q, src); if (!tr) return null;
  for (let b = 0; b < NB; b++) e[b] *= tr[b] * Math.exp(-AIR_M[b] * len) / Math.max(1e-4, len * len);
  pts.unshift(src[0], src[1], src[2]);
  return { len, e, order: seq.length, surf, pts };
}

// ---------- Auswertung ----------
/** Nachhallzeiten aus der Schroeder-Rückwärtsintegration: EDT (0…−10 dB), T20 (−5…−25), T30 (−5…−35) */
export function decayTimes(E: ArrayLike<number>, dt: number): { edt: number; t20: number; t30: number } {
  const n = E.length, S = new Float64Array(n);
  let acc = 0; for (let i = n - 1; i >= 0; i--) { acc += E[i]; S[i] = acc; }
  if (!(acc > 0)) return { edt: NaN, t20: NaN, t30: NaN };
  const db = Array.from(S, (v) => 10 * Math.log10(v / acc + 1e-300));
  const fit = (hi: number, lo: number) => {
    let i0 = db.findIndex((v) => v <= hi), i1 = db.findIndex((v) => v <= lo);
    if (i0 < 0 || i1 < 0 || i1 - i0 < 2) return NaN;
    let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
    for (let i = i0; i <= i1; i++) { const x = (i + 0.5) * dt; sx += x; sy += db[i]; sxx += x * x; sxy += x * db[i]; m++; }
    const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
    return slope < 0 ? -60 / slope : NaN;
  };
  return { edt: fit(0, -10), t20: fit(-5, -25), t30: fit(-5, -35) };
}

export const F0 = 20, PER_OCT = 48;
export const gridFreq = (k: number) => F0 * Math.pow(2, k / PER_OCT);

/** Frequenzgang |P|² auf dem 1/48-Oktav-Raster: Spiegelquellen kohärent (Bandmittel der Interferenz), Strahlen energetisch */
function responseOf(arr: { t: number; e: number[]; sign: number }[], rays: number[], nK: number, fLow: number): Float32Array {
  const pow = new Float32Array(nK).fill(NaN);
  const lb = BANDS.map((f) => Math.log2(f));
  const interp = (v: number[], f: number) => {
    const x = Math.log2(f);
    if (x <= lb[0]) return v[0];
    if (x >= lb[NB - 1]) return v[NB - 1];
    let i = 0; while (lb[i + 1] < x) i++;
    const u = (x - lb[i]) / (lb[i + 1] - lb[i]);
    return Math.exp(Math.log(v[i] + 1e-300) * (1 - u) + Math.log(v[i + 1] + 1e-300) * u);
  };
  // Luftdämpfung genau je Frequenz statt nur je Band
  const coh = [...arr].sort((p, q) => Math.max(...q.e) - Math.max(...p.e)).slice(0, 160), rest = arr.filter((x) => !coh.includes(x));
  const bw = Math.pow(2, 1 / 96) - Math.pow(2, -1 / 96);
  for (let k = 0; k < nK; k++) {
    const f = gridFreq(k); if (f < fLow) continue;
    const corr = (b: number[], tt: number) => { const len = tt * C; return interp(b.map((x, i) => x / Math.exp(-AIR_M[i] * len)), f) * Math.exp(-airAbsorption(f) * len); };
    const amp = coh.map((x) => x.sign * Math.sqrt(corr(x.e, x.t)));
    let s = 0;
    for (let i = 0; i < amp.length; i++) {
      s += amp[i] * amp[i];
      for (let j = i + 1; j < amp.length; j++) {
        const dtau = coh[j].t - coh[i].t, x = Math.PI * f * bw * dtau;
        const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;
        if (Math.abs(sinc) < 1e-3) continue;
        s += 2 * amp[i] * amp[j] * Math.cos(2 * Math.PI * f * dtau) * sinc;
      }
    }
    for (const x of rest) s += corr(x.e, x.t);
    s += interp(rays, f);
    pow[k] = Math.max(1e-12, s);
  }
  return pow;
}

// ---------- Hauptrechnung ----------
export function runHf(inp: HfInput, progress?: (v: number, what: string) => void): HfResult {
  const t0 = Date.now(), rand = rng(inp.seed ?? 1);
  const sc = new Scene(inp.W, inp.H, inp.L, inp.boxes);
  const nb = NB, binDt = 0.001, nBins = Math.ceil(inp.tmax / binDt);
  const moved: string[] = [];
  // Quellen aus Gehäusen und Dämmung heraus in die Raumluft setzen (wie im Wellenkern)
  const srcs = inp.sources.map((s) => {
    const p = [s.x, s.y, s.z];
    for (let n = 0; n < 60; n++) {
      const c = sc.cellOf(p, s.dir); if (sc.clsAt(c[0], c[1], c[2]) === AIR) break;
      p[0] += 0.01 * s.dir[0]; p[1] += 0.01 * s.dir[1]; p[2] += 0.01 * s.dir[2];
      if (n === 0) moved.push(s.name);
    }
    p[0] = Math.max(1e-4, Math.min(inp.W - 1e-4, p[0])); p[1] = Math.max(1e-4, Math.min(inp.H - 1e-4, p[1])); p[2] = Math.max(1e-4, Math.min(inp.L - 1e-4, p[2]));
    return { ...s, p };
  });
  const L = inp.listeners.map((l) => {
    const c = sc.cellOf([l.x, l.y, l.z], [0, 0, 0]), e = sc.cell[sc.idx(c[0], c[1], c[2])];
    return { ...l, p: [l.x, l.y, l.z], inside: e >= 0 && sc.cls[e] !== AIR ? sc.names[e] : null };
  });
  const arrivals: HfArrival[][] = L.map(() => []);
  const hist = L.map(() => new Float32Array(nb * nBins));
  let paths = 0;
  const planes = new Set<number>();

  // 1. Spiegelquellen
  srcs.forEach((s, si) => {
    const seqs = [[] as Plane[], ...findSequences(sc, s.p, inp.order, inp.findRays, rand)];
    seqs.forEach((q) => q.forEach((x) => planes.add(x)));
    L.forEach((l, li) => {
      for (const seq of seqs) {
        const r = validate(sc, s.p, l.p, seq); if (!r) continue;
        paths++;
        arrivals[li].push({ t: r.len / C + s.delay, e: r.e.map((x) => x * s.w * s.w), sign: Math.sign(s.w) || 1, order: r.order, surf: r.surf, pts: r.pts, src: si });
      }
    });
    progress?.((si + 1) / srcs.length * 0.4, 'Spiegelquellen');
  });

  // 2. Strahlen für den späten Teil (ohne die rein spiegelnden Pfade bis zur Ordnung, die die Spiegelquellen liefern)
  const rr = inp.radius, vol = 4 / 3 * Math.PI * rr ** 3;
  const perSrc = Math.max(500, Math.round(inp.rays / Math.max(1, Math.sqrt(srcs.length))));
  const emin = 1e-7;
  srcs.forEach((s, si) => {
    const e0 = 4 * Math.PI / perSrc * s.w * s.w;
    const c0 = sc.cellOf(s.p, [0, 0, 0]);
    for (let r = 0; r < perSrc; r++) {
      const z = 2 * rand() - 1, ph = 2 * Math.PI * rand(), q = Math.sqrt(1 - z * z);
      const d = [q * Math.cos(ph), q * Math.sin(ph), z], p = [...s.p], c = [...c0];
      const e = BANDS.map(() => e0);
      let dist = 0, order = 0, scat = false;
      for (let guard = 0; guard < 2000; guard++) {
        const ev = march(sc, p, d, c, (inp.tmax - s.delay) * C - dist + 1e-3);
        const len = ev ? ev.t : (inp.tmax - s.delay) * C - dist;
        if (scat || order > inp.order) {
          for (let li = 0; li < L.length; li++) {
            const v = [L[li].p[0] - p[0], L[li].p[1] - p[1], L[li].p[2] - p[2]];
            const tc = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
            if (tc < -rr || tc > len + rr) continue;
            const d2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - tc * tc; if (d2 >= rr * rr) continue;
            const h = Math.sqrt(rr * rr - d2), ch = Math.min(len, tc + h) - Math.max(0, tc - h); if (ch <= 0) continue;
            const bin = Math.floor(((dist + Math.max(0, tc)) / C + s.delay) / binDt); if (bin >= nBins) continue;
            const H = hist[li], tt = Math.max(0, Math.min(len, tc));
            for (let b = 0; b < nb; b++) H[b * nBins + bin] += e[b] * ch / vol * Math.exp(-AIR_M[b] * tt);
          }
        }
        if (!ev) break;
        for (let b = 0; b < nb; b++) e[b] *= Math.exp(-AIR_M[b] * len);
        dist += len; p[0] += d[0] * len; p[1] += d[1] * len; p[2] += d[2] * len;
        if (ev.kind === PERF) {
          const el = sc.cell[sc.idx(ev.next![0], ev.next![1], ev.next![2])], tau = sc.boxes[el].tau || BANDS.map(() => 0);
          const pm = Math.min(0.98, Math.max(0.02, tau.reduce((x, y) => x + y, 0) / nb));
          if (rand() < pm) { for (let b = 0; b < nb; b++) e[b] *= tau[b] / pm; c[0] = ev.next![0]; c[1] = ev.next![1]; c[2] = ev.next![2]; continue; }
          for (let b = 0; b < nb; b++) e[b] *= (1 - tau[b]) / (1 - pm);
        } else {
          const rf = sc.reflect(ev.next, ev.a, ev.s);
          for (let b = 0; b < nb; b++) e[b] *= rf[b];
        }
        order++;
        if (rand() < SCATTER) {
          // Lambert-Streuung um die Flächennormale (zeigt in die Luft, also gegen die Laufrichtung)
          const ct = Math.sqrt(rand()), st = Math.sqrt(1 - ct * ct), f = 2 * Math.PI * rand();
          const a = ev.a, b1 = (a + 1) % 3, b2 = (a + 2) % 3;
          d[a] = -ev.s * ct; d[b1] = st * Math.cos(f); d[b2] = st * Math.sin(f);
          scat = true;
        } else d[ev.a] = -d[ev.a];
        // Startzelle bleibt die Luftzelle vor der Fläche; Rand der Zelle neu bestimmen
        if (Math.max(...e) < emin * e0) break;
      }
      if ((r & 511) === 0) progress?.(0.4 + 0.55 * (si + r / perSrc) / srcs.length, 'Strahlen');
    }
  });

  // 3. Auswertung je Hörplatz
  const nK = Math.floor(PER_OCT * Math.log2(20000 / F0)) + 1, fLow = 88;
  const listeners: HfListenerResult[] = L.map((l, li) => {
    const arr = arrivals[li].sort((p, q) => p.t - q.t);
    const H = hist[li], total: number[] = [], rays: number[] = [];
    const E = Array.from({ length: nb }, (_, b) => Float64Array.from(H.subarray(b * nBins, (b + 1) * nBins)));
    for (const a of arr) { const bin = Math.floor(a.t / binDt); if (bin < nBins) for (let b = 0; b < nb; b++) E[b][bin] += a.e[b]; }
    const edt: number[] = [], t20: number[] = [], t30: number[] = [];
    for (let b = 0; b < nb; b++) {
      let s = 0; for (let i = 0; i < nBins; i++) s += H[b * nBins + i];
      rays.push(s);
      total.push(E[b].reduce((x, y) => x + y, 0));
      const d = decayTimes(E[b], binDt); edt.push(d.edt); t20.push(d.t20); t30.push(d.t30);
    }
    const pow = responseOf(arr, rays, nK, fLow);
    const keep = arr.filter((a) => a.t < 0.2).map((a) => ({ ...a, pts: a.t < 0.1 ? a.pts : null }));
    return { id: l.id, inside: l.inside, arrivals: keep, hist: H, total, edt, t20, t30, pow };
  });
  progress?.(1, 'fertig');
  return {
    bands: BANDS, f0: F0, nK, fLow, binDt, nBins, names: sc.allNames(), sources: srcs.map((s) => s.name), listeners, moved,
    stats: { cells: sc.cell.length, planes: planes.size, paths, rays: perSrc * srcs.length, ms: Date.now() - t0, order: inp.order }
  };
}
