// Hilfsfunktion für Tests: Eingabe der geometrischen Akustik aus einer Vorlage (ohne Browser und ohne Vite)
import { readFileSync } from 'node:fs';
import { perforatedTau } from '../src/lib/hf/absorption.ts';

const DIR = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], down: [0, -1, 0], up: [0, 1, 0] };
export function eclipseInput(channel = 'C', extra = {}) {
  const p = JSON.parse(readFileSync(new URL('../../server/seed/templates/eclipse.json', import.meta.url), 'utf8'));
  const mats = new Map(JSON.parse(readFileSync(new URL('../../server/seed/materials.json', import.meta.url), 'utf8')).map((m) => [m.id, m]));
  const boxes = [];
  for (const e of p.elements) {
    if (!e.enabled || e.kind === 'listener') continue;
    const [x, y, z] = e.at, [w, h, d] = e.size, m = mats.get(e.material), kind = m?.kind ?? 'rigid';
    boxes.push({ b: [x, x + w, y, y + h, z, z + d], kind, name: e.name, sigma: kind === 'porous' ? m.sigma : undefined, tau: kind === 'perforated' ? perforatedTau(m.open, m.hole, Math.min(w, h, d)) : undefined });
  }
  const sources = p.elements.filter((e) => e.kind === 'source' && e.enabled && e.channels.includes(channel)).map((e) => {
    const [x, y, z] = e.at, [w, h, d] = e.size, cy = e.drivers.length ? e.drivers[0] : y + h / 2, off = 0.0012;
    const pt = { front: [x + w / 2, cy, z + d + off], back: [x + w / 2, cy, z - off], left: [x - off, cy, z + d / 2], right: [x + w + off, cy, z + d / 2] }[e.face] || [x + w / 2, y - off, z + d / 2];
    return { x: pt[0], y: pt[1], z: pt[2], dir: DIR[e.face], w: e.gain * e.polarity, delay: 0, name: e.name };
  });
  const listeners = p.elements.filter((e) => e.kind === 'listener' && e.enabled).map((e) => ({ id: e.id, name: e.name, x: e.at[0], y: e.at[1], z: e.at[2] }));
  return { W: p.room.width, H: p.room.height, L: p.room.length, boxes, sources, listeners, order: 3, rays: 30000, findRays: 30000, radius: 0.25, tmax: 1.5, seed: 7, ...extra };
}
