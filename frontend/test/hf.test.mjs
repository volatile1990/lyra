// Prüft die geometrische Akustik (Absorption, Spiegelquellen, Strahlen, Überblendung) ohne Browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airAbsorption, materialBands, normalIncidence, perforatedTau, porousAlpha, stackAlpha, surfaceImpedance, RIGID_ALPHA } from '../src/lib/hf/absorption.ts';
import { decayTimes, runHf, Scene } from '../src/lib/hf/trace.ts';
import { reflections, strongest } from '../src/lib/hf/report.ts';
import { blendPow } from '../src/lib/hf/blend.ts';
import { eclipseInput } from './hf-eclipse.mjs';

const shoebox = (boxes = [], extra = {}) => ({
  W: 4, H: 3, L: 5, boxes, sources: [{ x: 1.2, y: 1.1, z: 1.3, dir: [0, 0, 1], w: 1, delay: 0, name: 'Q' }],
  listeners: [{ id: 'a', name: 'A', x: 2.6, y: 1.3, z: 3.7 }], order: 3, rays: 8000, findRays: 8000, radius: 0.3, tmax: 2, seed: 3, ...extra
});

test('Poröse Absorber: α steigt mit Dicke und Frequenz und bleibt zwischen 0 und 1', () => {
  const d5 = porousAlpha(5000, 0.05), d10 = porousAlpha(5000, 0.1), d20 = porousAlpha(5000, 0.2);
  for (const a of [d5, d10, d20]) assert.ok(a.every((v) => v >= 0 && v < 1));
  assert.ok(d5[0] < d10[0] && d10[0] < d20[0], 'dicker absorbiert tiefer');
  assert.ok(d10[0] < d10[2] && d10[2] < d10[4], 'Anstieg zur Höhe');
  assert.ok(d10[4] > 0.85, '10 cm Glaswolle ab 2 kHz fast vollständig: ' + d10[4].toFixed(2));
  // Luftspalt hinter der Dämmung verbessert die Tiefen
  const gap = stackAlpha([{ sigma: 6000, d: 0.1 }, { sigma: 0, d: 0.1 }]), solo = porousAlpha(6000, 0.1);
  assert.ok(gap[0] > solo[0] + 0.1 && gap[1] > solo[1]);
  // senkrechter Einfall einer λ/4-Schicht nahe am Maximum
  assert.ok(normalIncidence(surfaceImpedance(850, [{ sigma: 5000, d: 0.1 }])) > 0.9);
  assert.deepEqual(stackAlpha([]), RIGID_ALPHA);
});

test('Lochplatte: unterhalb der Eckfrequenz durchlässig, darüber Massegesetz; Luftdämpfung nach ISO 9613-1', () => {
  const t = perforatedTau(0.3, 0.02, 0.02);
  assert.ok(t[0] > 0.95 && t[7] < 0.01 && t.every((v, i) => i === 0 || v < t[i - 1]));
  const m = materialBands({ kind: 'perforated', open: 0.3, hole: 0.02 }, 0.02);
  assert.equal(m.kind, 'tau'); assert.ok(m.fc > 800 && m.fc < 1000);
  // ISO 9613-1, 20 °C, 50 %: 1 kHz ≈ 4,7 dB/km, 8 kHz ≈ 105 dB/km
  assert.ok(Math.abs(airAbsorption(1000) * 4343 - 4.7) < 0.3);
  assert.ok(Math.abs(airAbsorption(8000) * 4343 - 105) < 6);
});

test('Quaderraum: vollständige Spiegelquellen bis 3. Ordnung und Nachhall wie Eyring', () => {
  const r = runHf(shoebox());
  const l = r.listeners[0], count = (o) => l.arrivals.filter((a) => a.order === o).length;
  assert.deepEqual([0, 1, 2, 3].map(count), [1, 6, 18, 38]);
  // Direktschall: 1/d² bezogen auf 1 m
  const d = Math.hypot(1.4, 0.2, 2.4);
  assert.ok(Math.abs(10 * Math.log10(l.arrivals[0].e[3]) + 20 * Math.log10(d)) < 0.05);
  assert.ok(Math.abs(l.arrivals[0].t - d / 343) < 1e-6);
  // Eyring mit α = 0,03 (1 kHz) und 0,05 + Luft (4 kHz)
  const S = 2 * (4 * 3 + 4 * 5 + 3 * 5), V = 60;
  const ey = (a, m) => 0.161 * V / (-S * Math.log(1 - a) + 4 * m * V);
  assert.ok(Math.abs(l.t30[3] / ey(0.03, airAbsorption(1000)) - 1) < 0.1, 'T30 1 kHz ' + l.t30[3].toFixed(2));
  assert.ok(Math.abs(l.t30[5] / ey(0.05, airAbsorption(4000)) - 1) < 0.1, 'T30 4 kHz ' + l.t30[5].toFixed(2));
  assert.ok(l.pow.slice(200).every((v) => Number.isFinite(v) && v > 0));
});

test('Dämmung an Decke und Boden: Reflexionen leiser, Nachhall kürzer, Fläche benannt', () => {
  const hart = runHf(shoebox()).listeners[0];
  const r = runHf(shoebox([{ b: [0, 4, 2.9, 3, 0, 5], kind: 'porous', sigma: 5000, name: 'Deckenabsorber' }, { b: [0, 4, 0, 0.1, 0, 5], kind: 'porous', sigma: 5000, name: 'Teppich' }]));
  const l = r.listeners[0];
  assert.ok(l.t30[3] < hart.t30[3] / 2);
  const first = l.arrivals.find((a) => a.order === 1 && r.names[a.surf[0]] === 'Teppich');
  assert.ok(first, 'Bodenreflexion vorhanden und benannt');
  assert.ok(10 * Math.log10(first.e[4] / l.arrivals[0].e[4]) < -12, 'Bodenreflexion bei 2 kHz stark gedämpft');
  const { direct, list } = reflections(l, r.names, -1);
  assert.equal(direct.order, 0);
  assert.ok(list.length > 5 && list.every((x) => x.t > 0 && x.db < 3));
  assert.ok(strongest(list, 3).every((x) => x.label.length > 0));
});

test('Verdeckung und Lochplatte: Wand blockiert, Lochplatte lässt Tiefen durch', () => {
  const wall = (kind) => [{ b: [0, 4, 0, 3, 2.4, 2.45], kind, name: 'Trennwand', tau: kind === 'perforated' ? perforatedTau(0.3, 0.02, 0.05) : undefined }];
  const zu = runHf(shoebox(wall('rigid'))).listeners[0];
  assert.ok(!zu.arrivals.some((a) => a.order === 0), 'kein Direktschall durch die Wand');
  const loch = runHf(shoebox(wall('perforated'))).listeners[0];
  const dir = loch.arrivals.find((a) => a.order === 0);
  assert.ok(dir && dir.e[0] > 0.9 * dir.e[7] * 100, 'durch die Lochplatte tief laut, hoch leise');
});

test('Raster aus Quaderkanten: spätere Elemente überschreiben frühere', () => {
  const sc = new Scene(4, 3, 5, [{ b: [0, 4, 0, 3, 0, 0.5], kind: 'porous', sigma: 3000, name: 'Dämmung' }, { b: [1, 2, 0, 1, 0, 0.5], kind: 'air', name: 'Freiraum' }]);
  const at = (x, y, z) => sc.cell[sc.idx(...sc.cellOf([x, y, z], [0, 0, 0]))];
  assert.equal(at(0.5, 2, 0.2), 0);
  assert.equal(at(1.5, 0.5, 0.2), 1);
  assert.equal(at(2, 2, 2), -1);
  // Schichtfolge entlang der Normalen bis zur Rückwand
  const c = sc.cellOf([0.5, 2, 0.49], [0, 0, -1]);
  const a = sc.porousAlpha(c, 2, -1), ref = porousAlpha(3000, 0.5);
  assert.ok(a.every((v, i) => Math.abs(v - ref[i]) < 1e-9));
});

test('Nachhallzeiten aus einem exponentiellen Abfall', () => {
  const dt = 0.001, T = 0.4, E = Array.from({ length: 1500 }, (_, i) => Math.exp(-13.8155 * i * dt / T));
  const d = decayTimes(E, dt);
  for (const v of [d.edt, d.t20, d.t30]) assert.ok(Math.abs(v - T) < 0.01, v);
});

test('Eclipse-Vorlage: Kanal C rechnet bis 20 kHz und überblendet mit der Wellensimulation', () => {
  const inp = eclipseInput('C', { rays: 6000, findRays: 6000, order: 3 });
  const r = runHf(inp);
  assert.equal(r.listeners.length, inp.listeners.length);
  assert.deepEqual(r.moved, ['Center (nuVero nova 12)']);
  const l = r.listeners.find((x) => inp.listeners.find((y) => y.id === x.id).name === 'Rechter Platz');
  assert.ok(l.arrivals.length > 10 && l.arrivals[0].order === 0);
  const t30 = l.t30[3];
  assert.ok(t30 > 0.08 && t30 < 0.6, 'T30 1 kHz im gedämmten Kino ' + t30.toFixed(2));
  // Überblendung: unten Welle, oben Strahlen, dazwischen stetig
  const nF = 1 + Math.round(48 * Math.log2(500 / 20)), freqs = Float32Array.from({ length: nF }, (_, k) => 20 * 2 ** (k / 48));
  const fd = { pow: new Float32Array(nF).fill(4), nP: 1, freqs };
  const b = blendPow(fd, 0, l.pow, r.f0, 400, 500);
  assert.ok(b.freqs[b.freqs.length - 1] > 19000);
  assert.equal(b.pow[10], 4);
  const k600 = Math.round(48 * Math.log2(600 / 20));
  assert.equal(b.pow[k600], l.pow[k600]);
  assert.ok(b.pow.every((v) => v > 0));
});
