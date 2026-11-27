import { FACE_DIR, type Material, type Project, type SourceElement } from '../types';
import { driverPoints } from '../sim/geometry';
import { perforatedTau } from './absorption.ts';
import type { HfBox, HfInput, HfKind } from './trace.ts';

/** Eingabe der geometrischen Akustik aus dem Projekt: dieselben Quader und Lautsprecher wie für die Wellensimulation */
export function buildHfInput(p: Project, materials: Material[], channel: string): HfInput {
  const mats = new Map(materials.map((m) => [m.id, m]));
  const boxes: HfBox[] = [];
  for (const e of p.elements) {
    if (!e.enabled || e.kind === 'listener') continue;
    const [x, y, z] = e.at, [w, h, d] = e.size;
    if (w <= 0 || h <= 0 || d <= 0) continue;
    const mat = mats.get(e.material);
    const kind: HfKind = mat?.kind ?? 'rigid';
    boxes.push({
      b: [x, x + w, y, y + h, z, z + d], kind, name: e.name,
      sigma: kind === 'porous' ? Math.max(1, mat?.sigma || 5000) : undefined,
      tau: kind === 'perforated' ? perforatedTau(mat?.open ?? 0.3, mat?.hole ?? 0.01, Math.min(w, h, d)) : undefined
    });
  }
  const srcEls = p.elements.filter((e): e is SourceElement => e.kind === 'source' && e.enabled && e.channels.includes(channel));
  const P = Math.max(1, srcEls.filter((e) => e.polarity > 0).length);
  // Einspeisepunkt 1,2 mm vor der Schallwand: die Schallwand wirkt so als Halbraum, ohne Kammfilter durch den Abstand
  const sources = srcEls.flatMap((e) => {
    const pts = driverPoints(e, 0.002), dir = FACE_DIR[e.face];
    return pts.map((q) => ({ x: q[0], y: q[1], z: q[2], dir: [dir[0], dir[1], dir[2]] as [number, number, number], w: e.polarity * e.gain / (pts.length * P), delay: (e.delay || 0) / 1000, name: e.name }));
  });
  const listeners = p.elements.filter((e) => e.kind === 'listener' && e.enabled).map((e) => ({ id: e.id, name: e.name, x: e.at[0], y: e.at[1], z: e.at[2] }));
  const many = sources.length > 4;
  return {
    W: p.room.width, H: p.room.height, L: p.room.length, boxes, sources, listeners,
    order: 4, rays: many ? 40000 : 30000, findRays: many ? 6000 : 30000, radius: 0.25, tmax: 1.5, seed: 7
  };
}
