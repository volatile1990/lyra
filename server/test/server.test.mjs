import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';

let srv, base, dir;
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lyra-test-'));
  const stat = path.join(dir, 'dist'); await fs.mkdir(stat); await fs.writeFile(path.join(stat, 'index.html'), '<!doctype html><title>Lyra</title>');
  const s = await createServer({ dataDir: path.join(dir, 'data'), staticDir: stat });
  srv = s.server; await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
after(async () => { srv.close(); await fs.rm(dir, { recursive: true, force: true }); });

const j = async (p, opt = {}) => { const r = await fetch(base + p, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } }); return { status: r.status, body: await r.json().catch(() => null) }; };

test('Gesundheit und Erststart mit Beispielprojekt', async () => {
  assert.equal((await j('/api/health')).body.ok, true);
  const list = (await j('/api/projects')).body;
  assert.ok(list.some((p) => p.id === 'eclipse'), 'Eclipse-Projekt wird beim ersten Start angelegt');
  const mats = (await j('/api/materials')).body;
  assert.ok(mats.find((m) => m.id === 'gw5' && m.sigma === 5000));
});

test('Projekt anlegen, speichern, laden, in den Papierkorb legen', async () => {
  const c = await j('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Wohnzimmer Test', template: 'leer' }) });
  assert.equal(c.status, 201); assert.equal(c.body.id, 'wohnzimmer-test');
  const p = c.body; p.elements.push({ id: 'x1', kind: 'block', name: 'Absorber', material: 'gw5', at: [0, 0, 0], size: [1, 1, 0.2], enabled: true });
  const s = await j('/api/projects/' + p.id, { method: 'PUT', body: JSON.stringify(p) });
  assert.equal(s.status, 200);
  const g = await j('/api/projects/' + p.id); assert.equal(g.body.elements.length, 3);
  const c2 = await j('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Wohnzimmer Test', copyOf: p.id }) });
  assert.equal(c2.body.id, 'wohnzimmer-test-2');
  assert.equal((await j('/api/projects/' + p.id, { method: 'DELETE' })).status, 200);
  assert.equal((await j('/api/projects/' + p.id)).status, 404);
  assert.equal((await fs.readdir(path.join(dir, 'data', 'trash'))).length, 1);
});

test('Ungültige Daten und fremde Herkunft werden abgelehnt', async () => {
  assert.equal((await j('/api/projects/eclipse', { method: 'PUT', body: JSON.stringify({ name: 'x' }) })).status, 400);
  assert.equal((await j('/api/projects/..%2Fetc', { method: 'GET' })).status, 400);
  const r = await j('/api/materials', { method: 'PUT', headers: { origin: 'http://boese.example' }, body: '[]' });
  assert.equal(r.status, 403);
  assert.equal((await j('/api/materials', { method: 'PUT', body: JSON.stringify([{ id: 'x', kind: 'porous' }]) })).status, 400);
});

test('Oberfläche und Single-Page-Rückfall', async () => {
  const r = await fetch(base + '/projekt/eclipse'); assert.equal(r.status, 200); assert.match(await r.text(), /Lyra/);
  const t = await fetch(base + '/../../etc/passwd'); assert.notEqual(t.status, 500);
});

test('Neue Standardmaterialien kommen einmalig in eine bestehende Bibliothek', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'lyra-mat-'));
  const data = path.join(d, 'data'); await fs.mkdir(data, { recursive: true });
  // Bestand wie vor Version 2: ohne Lochplatten, ohne seed-state.json, mit eigenem Material
  await fs.writeFile(path.join(data, 'materials.json'), JSON.stringify([{ id: 'gw5', name: 'Glaswolle', kind: 'porous', sigma: 5000, color: '#d9a1c4' }, { id: 'eigen-1', name: 'Eigen', kind: 'rigid', color: '#000000' }]));
  const s1 = await createServer({ dataDir: data, staticDir: d });
  let mats = await s1.store.getMaterials();
  assert.ok(mats.some((m) => m.id === 'binary' && m.kind === 'perforated' && !('since' in m)), 'Binary-Platte ergänzt');
  assert.ok(mats.some((m) => m.id === 'eigen-1'), 'eigenes Material bleibt');
  assert.ok(!mats.some((m) => m.id === 'polster'), 'alte Standardmaterialien werden nicht erneut eingefügt');
  // vom Nutzer gelöscht: kommt beim nächsten Start nicht wieder
  await s1.store.saveMaterials(mats.filter((m) => m.id !== 'binary'));
  const s2 = await createServer({ dataDir: data, staticDir: d });
  mats = await s2.store.getMaterials();
  assert.ok(!mats.some((m) => m.id === 'binary'));
  await assert.rejects(s2.store.saveMaterials([{ id: 'x', name: 'x', kind: 'perforated', color: '#000000', open: 0 }]), /Lochanteil/);
  await fs.rm(d, { recursive: true, force: true });
});
