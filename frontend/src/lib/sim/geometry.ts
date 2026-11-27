import { FACE_DIR, type Material, type Project, type SourceElement, type Vec3 } from '../types';
import type { SimInput, SimBox } from './core';

export const fMaxOf = (dx: number) => (dx <= 0.05 ? 500 : dx <= 0.075 ? 330 : 250);

export function sigmaOf(mat: Material | undefined): number {
  if (!mat) return -1;
  if (mat.kind === 'air') return 0;
  if (mat.kind === 'porous') return Math.max(1, mat.sigma || 5000);
  if (mat.kind === 'perforated') return 0;
  return -1;
}

/**
 * Lochplatte als Masse: akustische Masse je Fläche M = ρ·(t + 0,85·d)/ε (Plattenstärke t, Lochdurchmesser d,
 * Lochanteil ε, Mündungskorrektur beidseitig). Verteilt auf die Zellen, die die Platte im Raster belegt.
 */
export function massFactor(mat: Material, thickness: number, dx: number): number {
  const eps = Math.min(1, Math.max(0.01, mat.open ?? 0.3)), d = Math.max(0.001, mat.hole ?? 0.01);
  const cells = Math.max(1, Math.round(thickness / dx));
  return Math.max(1, (thickness + 0.85 * d) / eps / (cells * dx));
}

/**
 * Poröse Stoffe als äquivalentes Fluid (Zwikker–Kosten, starres Skelett, tiefe Frequenzen):
 * Dichte ρ·α∞/φ, Steifigkeit K/φ mit isothermem K = ρc²/γ. In Faserdämmung gleicht das Skelett die Temperatur
 * bis in den Bereich einiger 100 Hz aus; der Schall läuft darin langsamer als in Luft.
 */
export const GAMMA = 1.4;
export const POROUS_DEFAULTS = { porosity: 0.98, tortuosity: 1.05 };
export function porousFactors(mat: Material): { m: number; k: number } {
  const phi = Math.min(1, Math.max(0.3, mat.porosity ?? POROUS_DEFAULTS.porosity));
  const tor = Math.min(4, Math.max(1, mat.tortuosity ?? POROUS_DEFAULTS.tortuosity));
  return { m: tor / phi, k: 1 / (GAMMA * phi) };
}
/** Schallgeschwindigkeit im Material bei tiefen Frequenzen, ohne Reibung (Anzeige) */
export const porousSpeed = (mat: Material) => { const f = porousFactors(mat); return 343 * Math.sqrt(f.k / f.m); };

export function channelsOf(p: Project): { id: string; count: number; names: string[] }[] {
  const map = new Map<string, string[]>();
  for (const e of p.elements) if (e.kind === 'source' && e.enabled) for (const c of e.channels) { if (!map.has(c)) map.set(c, []); map.get(c)!.push(e.name); }
  return [...map.entries()].map(([id, names]) => ({ id, count: names.length, names }));
}

/** Punkte vor der Schallwand, an denen die Quelle eingespeist wird (einen halben Zellabstand vor dem Gehäuse). */
export function driverPoints(e: SourceElement, dx: number): Vec3[] {
  const [x, y, z] = e.at, [w, h, d] = e.size, off = 0.6 * dx;
  const cx = x + w / 2, cy = y + h / 2, cz = z + d / 2;
  const ys = e.drivers.length ? e.drivers : [cy];
  switch (e.face) {
    case 'front': return ys.map((v) => [cx, v, z + d + off]);
    case 'back': return ys.map((v) => [cx, v, z - off]);
    case 'left': return ys.map((v) => [x - off, v, cz]);
    case 'right': return ys.map((v) => [x + w + off, v, cz]);
    case 'down': return [[cx, y - off, cz]];
    case 'up': return [[cx, y + h + off, cz]];
  }
}

export function buildSimInput(p: Project, materials: Material[], o: { channel: string; dx: number; duration: number }): SimInput {
  const mats = new Map(materials.map((m) => [m.id, m]));
  const boxes: SimBox[] = [];
  for (const e of p.elements) {
    if (!e.enabled || e.kind === 'listener') continue;
    const [x, y, z] = e.at, [w, h, d] = e.size;
    const mat = mats.get(e.material);
    const b: [number, number, number, number, number, number] = [x, x + w, y, y + h, z, z + d];
    if (mat?.kind === 'perforated') boxes.push({ b, s: 0, m: massFactor(mat, Math.min(w, h, d), o.dx), plate: true });
    else if (mat?.kind === 'porous') boxes.push({ b, s: sigmaOf(mat), ...porousFactors(mat) });
    else boxes.push({ b, s: sigmaOf(mat) });
  }
  const srcEls = p.elements.filter((e): e is SourceElement => e.kind === 'source' && e.enabled && e.channels.includes(o.channel));
  const P = Math.max(1, srcEls.filter((e) => e.polarity > 0).length);
  const sources = srcEls.flatMap((e) => {
    const pts = driverPoints(e, o.dx), dir = FACE_DIR[e.face];
    return pts.map((q) => ({ x: q[0], y: q[1], z: q[2], dir: [dir[0], dir[1], dir[2]] as [number, number, number], w: e.polarity * e.gain / (pts.length * P), delay: (e.delay || 0) / 1000 }));
  });
  const probes = p.elements.filter((e) => e.kind === 'listener' && e.enabled).map((e) => ({ id: e.id, x: e.at[0], y: e.at[1], z: e.at[2] }));
  const pl = p.sim.planes;
  return {
    W: p.room.width, H: p.room.height, L: p.room.length, dx: o.dx, T: o.duration, boxes, sources,
    sT: 0.0008 * o.dx / 0.05, f0: 20, f1: fMaxOf(o.dx), animMs: 60,
    planes: [{ key: 'h', y: pl.y }, { key: 'x', x: pl.x }, { key: 'z', z: pl.z }], probes
  };
}
