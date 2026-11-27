// Dateispeicher für Projekte und Materialbibliothek. Ein Projekt ist eine JSON-Datei.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MAX_BYTES = 4 * 1024 * 1024;

export class StoreError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }

async function writeAtomic(file, data) {
  const tmp = file + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export function slugify(name) {
  const s = String(name || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return s || 'projekt';
}

export function validateProject(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new StoreError(400, 'Das Projekt muss ein JSON-Objekt sein.');
  if (typeof p.name !== 'string' || !p.name.trim()) throw new StoreError(400, 'Das Projekt braucht einen Namen.');
  const r = p.room;
  if (!r || !(r.width > 0) || !(r.length > 0) || !(r.height > 0)) throw new StoreError(400, 'Raummaße fehlen oder sind ungültig.');
  if (r.width > 30 || r.length > 30 || r.height > 10) throw new StoreError(400, 'Der Raum ist größer als 30 × 30 × 10 m.');
  if (!Array.isArray(p.elements)) throw new StoreError(400, 'Die Elementliste fehlt.');
  if (p.elements.length > 5000) throw new StoreError(400, 'Mehr als 5.000 Elemente werden nicht gespeichert.');
  for (const e of p.elements) {
    if (!e || typeof e.id !== 'string' || typeof e.kind !== 'string') throw new StoreError(400, 'Ein Element hat keine gültige ID oder Art.');
  }
  return p;
}

export function validateMaterials(list) {
  if (!Array.isArray(list)) throw new StoreError(400, 'Die Materialbibliothek muss eine Liste sein.');
  const ids = new Set();
  for (const m of list) {
    if (!m || typeof m.id !== 'string' || !ID.test(m.id)) throw new StoreError(400, 'Ein Material hat keine gültige ID.');
    if (ids.has(m.id)) throw new StoreError(400, 'Die Material-ID ' + m.id + ' ist doppelt.');
    ids.add(m.id);
    if (!['rigid', 'porous', 'air', 'perforated'].includes(m.kind)) throw new StoreError(400, 'Material ' + m.id + ': unbekannte Art.');
    if (m.porosity !== undefined && !(m.porosity >= 0.3 && m.porosity <= 1)) throw new StoreError(400, 'Material ' + m.id + ': Porosität muss zwischen 30 und 100 % liegen.');
    if (m.tortuosity !== undefined && !(m.tortuosity >= 1 && m.tortuosity <= 4)) throw new StoreError(400, 'Material ' + m.id + ': Tortuosität muss zwischen 1 und 4 liegen.');
    if (m.kind === 'perforated' && !(m.open > 0 && m.open <= 1 && m.hole > 0 && m.hole < 1)) throw new StoreError(400, 'Material ' + m.id + ': Lochanteil oder Lochdurchmesser fehlt.');
    if (m.kind === 'porous' && !(m.sigma > 0 && m.sigma <= 1e6)) throw new StoreError(400, 'Material ' + m.id + ': Strömungswiderstand fehlt.');
  }
  return list;
}

export async function createStore({ dataDir, seedDir }) {
  const projDir = path.join(dataDir, 'projects');
  const trashDir = path.join(dataDir, 'trash');
  const matFile = path.join(dataDir, 'materials.json');
  const tplDir = path.join(seedDir, 'templates');
  await fs.mkdir(projDir, { recursive: true });
  await fs.mkdir(trashDir, { recursive: true });

  // Erster Start: Materialbibliothek und Beispielprojekt anlegen. Später neu hinzugekommene Standardmaterialien
  // (Feld "since") werden einmalig ergänzt; was der Nutzer danach löscht, kommt nicht wieder.
  const seedMats = JSON.parse(await fs.readFile(path.join(seedDir, 'materials.json'), 'utf8'));
  const seedVersion = Math.max(1, ...seedMats.map((m) => m.since || 1));
  const stateFile = path.join(dataDir, 'seed-state.json');
  if (!(await exists(matFile))) {
    await writeAtomic(matFile, JSON.stringify(seedMats.map(({ since, ...m }) => m), null, 1));
    await writeAtomic(stateFile, JSON.stringify({ materials: seedVersion }));
  } else {
    const st = (await exists(stateFile)) ? JSON.parse(await fs.readFile(stateFile, 'utf8')) : { materials: 1 };
    if ((st.materials || 1) < seedVersion) {
      const cur = JSON.parse(await fs.readFile(matFile, 'utf8'));
      const add = seedMats.filter((m) => (m.since || 1) > (st.materials || 1) && !cur.some((c) => c.id === m.id)).map(({ since, ...m }) => m);
      if (add.length) await writeAtomic(matFile, JSON.stringify([...cur, ...add], null, 1));
      await writeAtomic(stateFile, JSON.stringify({ ...st, materials: seedVersion }));
    }
  }
  if ((await fs.readdir(projDir)).filter((f) => f.endsWith('.json')).length === 0) {
    for (const f of await fs.readdir(tplDir)) {
      const tpl = JSON.parse(await fs.readFile(path.join(tplDir, f), 'utf8'));
      if (!tpl.seed) continue;
      const p = { ...tpl, id: tpl.id, created: new Date().toISOString(), updated: new Date().toISOString() };
      delete p.seed;
      await writeAtomic(path.join(projDir, p.id + '.json'), JSON.stringify(p, null, 1));
    }
  }

  const fileOf = (id) => {
    if (!ID.test(id)) throw new StoreError(400, 'Ungültige Projekt-ID.');
    return path.join(projDir, id + '.json');
  };

  return {
    async listProjects() {
      const out = [];
      for (const f of await fs.readdir(projDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const p = JSON.parse(await fs.readFile(path.join(projDir, f), 'utf8'));
          out.push({ id: p.id, name: p.name, updated: p.updated || null, elements: (p.elements || []).length });
        } catch { /* beschädigte Datei überspringen */ }
      }
      return out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    },
    async getProject(id) {
      const f = fileOf(id);
      if (!(await exists(f))) throw new StoreError(404, 'Das Projekt gibt es nicht.');
      return JSON.parse(await fs.readFile(f, 'utf8'));
    },
    async saveProject(id, p) {
      const f = fileOf(id);
      if (!(await exists(f))) throw new StoreError(404, 'Das Projekt gibt es nicht.');
      validateProject(p);
      const out = { ...p, id, updated: new Date().toISOString() };
      await writeAtomic(f, JSON.stringify(out, null, 1));
      return { id, updated: out.updated };
    },
    async createProject({ name, template, copyOf }) {
      let base;
      if (copyOf) base = await this.getProject(copyOf);
      else base = await this.getTemplate(template || 'leer');
      const title = String(name || base.name || 'Neues Projekt').trim().slice(0, 120);
      let id = slugify(title), n = 2;
      while (await exists(path.join(projDir, id + '.json'))) id = slugify(title).slice(0, 44) + '-' + n++;
      const now = new Date().toISOString();
      const p = { ...base, id, name: title, created: now, updated: now };
      delete p.seed;
      validateProject(p);
      await writeAtomic(path.join(projDir, id + '.json'), JSON.stringify(p, null, 1));
      return p;
    },
    async deleteProject(id) {
      const f = fileOf(id);
      if (!(await exists(f))) throw new StoreError(404, 'Das Projekt gibt es nicht.');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await fs.rename(f, path.join(trashDir, id + '.' + stamp + '.json'));   // in den Papierkorb, nicht löschen
      return { id };
    },
    async listTemplates() {
      const out = [];
      for (const f of await fs.readdir(tplDir)) {
        if (!f.endsWith('.json')) continue;
        const t = JSON.parse(await fs.readFile(path.join(tplDir, f), 'utf8'));
        out.push({ id: f.replace(/\.json$/, ''), name: t.name, description: t.description || '' });
      }
      return out;
    },
    async getTemplate(id) {
      if (!ID.test(id)) throw new StoreError(400, 'Ungültige Vorlage.');
      const f = path.join(tplDir, id + '.json');
      if (!(await exists(f))) throw new StoreError(404, 'Die Vorlage gibt es nicht.');
      return JSON.parse(await fs.readFile(f, 'utf8'));
    },
    async getMaterials() { return JSON.parse(await fs.readFile(matFile, 'utf8')); },
    async saveMaterials(list) { validateMaterials(list); await writeAtomic(matFile, JSON.stringify(list, null, 1)); return { count: list.length }; },
    async defaultMaterials() { return seedMats.map(({ since, ...m }) => m); }
  };
}
