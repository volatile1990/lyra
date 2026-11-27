// Prüft Rechenkern und REW-Import ohne Browser (Node ≥ 23 entfernt die TypeScript-Typen selbst).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/lib/sim/core.ts';
import { parseRewText } from '../src/lib/rew.ts';

function run(boxes, probes) {
  const s = createSim({
    W: 3, H: 2.5, L: 4, dx: 0.1, T: 0.25, boxes, sources: [{ x: 1.5, y: 1.0, z: 0.5, dir: [0, 0, 1], w: 1, delay: 0 }],
    sT: 0.0016, f0: 20, f1: 250, animMs: 20, planes: [{ key: 'h', y: 1.0 }, { key: 'x', x: 1.5 }, { key: 'z', z: 2 }], probes
  });
  while (!s.chunk(200));
  return s.result();
}
const DAMP = [{ b: [0, 3, 0, 2.5, 3.6, 4], s: 5000 }, { b: [0, 3, 0, 2.5, 0, 0.3], s: 5000 }, { b: [0, 0.3, 0, 2.5, 0, 4], s: 5000 }, { b: [2.7, 3, 0, 2.5, 0, 4], s: 5000 }, { b: [0, 3, 2.2, 2.5, 0, 4], s: 5000 }, { b: [0, 3, 0, 0.3, 0, 4], s: 5000 }];
const levelAt = (r, off, f) => { const k = Math.round(48 * Math.log2(f / r.freqs[0])); return 10 * Math.log10((r.re[k * r.nP + off] ** 2 + r.im[k * r.nP + off] ** 2) / r.ref[k] ** 2); };
const bandLevel = (r, off, a, b) => { let s = 0, n = 0; for (let k = 0; k < r.freqs.length; k++) if (r.freqs[k] >= a && r.freqs[k] <= b) { s += (r.re[k * r.nP + off] ** 2 + r.im[k * r.nP + off] ** 2) / r.ref[k] ** 2; n++; } return 10 * Math.log10(s / n); };

test('Rechenkern liefert endliche Werte und Nahfeld lauter als Fernfeld', () => {
  const r = run(DAMP, [{ id: 'nah', x: 1.5, y: 1.0, z: 0.8 }, { id: 'fern', x: 1.5, y: 1.0, z: 3.5 }]);
  assert.ok(r.re.every(Number.isFinite) && r.vre.every(Number.isFinite));
  const nah = r.probes.find((p) => p.id === 'nah').off, fern = r.probes.find((p) => p.id === 'fern').off;
  assert.ok(bandLevel(r, nah, 150, 250) > bandLevel(r, fern, 150, 250) + 3, 'Nahfeld deutlich lauter');
  assert.ok(Number.isFinite(levelAt(r, nah, 100)));
  assert.equal(r.planes.length, 3);
  assert.ok(r.nV > 1000, 'Volumenpunkte vorhanden');
});

test('Dämmung senkt die Raumantwort im Fernfeld', () => {
  const hart = run([], [{ id: 'p', x: 1.5, y: 1.0, z: 3.0 }]);
  const gedämmt = run([{ b: [0, 3, 0, 2.5, 3.6, 4], s: 5000 }, { b: [0, 0.3, 0, 2.5, 0, 4], s: 5000 }, { b: [2.7, 3, 0, 2.5, 0, 4], s: 5000 }, { b: [0, 3, 2.2, 2.5, 0, 4], s: 5000 }], [{ id: 'p', x: 1.5, y: 1.0, z: 3.0 }]);
  const a = bandLevel(hart, hart.probes[0].off, 100, 250), b = bandLevel(gedämmt, gedämmt.probes[0].off, 100, 250);
  assert.ok(b < a - 2, 'gedämmter Raum leiser: ' + a.toFixed(1) + ' → ' + b.toFixed(1) + ' dB');
});

test('REW-Textexport wird auf 1/48 Oktave gelesen', () => {
  const lines = ['* Measurement data measured by REW', '* Freq(Hz) SPL(dB) Phase(degrees)'];
  for (let f = 10; f < 22000; f *= 1.01) lines.push(f.toFixed(3) + ' ' + (80 + 3 * Math.sin(f / 50)).toFixed(3) + ' 0.0');
  const { points, note } = parseRewText(lines.join('\n'));
  assert.ok(points.length > 400 && points[0][0] >= 15);
  assert.match(note, /REW/);
  assert.throws(() => parseRewText('kein Inhalt'), /REW-Textexport/);
});

test('Lochplatte als Masse dämpft vor allem hohe Frequenzen', () => {
  const wall = (m) => [{ b: [0, 3, 0, 2.5, 2.0, 2.1], s: 0, m, plate: true }];
  const offen = run(DAMP, [{ id: 'p', x: 1.5, y: 1.0, z: 3.2 }]);
  const platte = run([...DAMP, ...wall(25)], [{ id: 'p', x: 1.5, y: 1.0, z: 3.2 }]);
  const o = offen.probes[0].off, q = platte.probes[0].off;
  const tiefO = bandLevel(offen, o, 40, 80), tiefP = bandLevel(platte, q, 40, 80), hochO = bandLevel(offen, o, 180, 250), hochP = bandLevel(platte, q, 180, 250);
  assert.ok(hochO - hochP > 3, 'oben gedämpft: ' + (hochO - hochP).toFixed(1) + ' dB');
  assert.ok(hochO - hochP > tiefO - tiefP + 2, 'oben stärker als unten');
});
