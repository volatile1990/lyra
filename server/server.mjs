// Lyra – HTTP-Server: liefert die Oberfläche aus und speichert Projekte und Materialien.
// Keine Abhängigkeiten außer Node.js.
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, StoreError, MAX_BYTES } from './store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const VERSION = process.env.LYRA_VERSION || '0.1.0';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json'
};

export async function createServer(opts = {}) {
  const dataDir = path.resolve(opts.dataDir || process.env.LYRA_DATA_DIR || path.join(here, '..', 'data'));
  const staticDir = path.resolve(opts.staticDir || process.env.LYRA_STATIC_DIR || path.join(here, '..', 'frontend', 'dist'));
  const seedDir = path.resolve(opts.seedDir || path.join(here, 'seed'));
  const store = await createStore({ dataDir, seedDir });

  const send = (res, status, body, headers = {}) => {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
    res.end(data);
  };
  const readJson = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BYTES) { reject(new StoreError(413, 'Die Daten sind größer als 4 MB.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch { reject(new StoreError(400, 'Die Daten sind kein gültiges JSON.')); } });
    req.on('error', reject);
  });
  // Schreibende Anfragen nur von derselben Herkunft (kein Cross-Site-Schreiben aus fremden Seiten im Heimnetz)
  const sameOrigin = (req) => {
    const o = req.headers.origin;
    if (!o) return true;
    try { return new URL(o).host === req.headers.host; } catch { return false; }
  };

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1);   // ohne "api"
    const m = req.method;
    if (m !== 'GET' && m !== 'HEAD' && !sameOrigin(req)) throw new StoreError(403, 'Schreibzugriff nur von der Lyra-Oberfläche aus.');
    if (parts[0] === 'health' && m === 'GET') return send(res, 200, { ok: true, version: VERSION });
    if (parts[0] === 'projects') {
      if (parts.length === 1 && m === 'GET') return send(res, 200, await store.listProjects());
      if (parts.length === 1 && m === 'POST') return send(res, 201, await store.createProject(await readJson(req) || {}));
      if (parts.length === 2 && m === 'GET') return send(res, 200, await store.getProject(parts[1]));
      if (parts.length === 2 && m === 'PUT') return send(res, 200, await store.saveProject(parts[1], await readJson(req)));
      if (parts.length === 2 && m === 'DELETE') return send(res, 200, await store.deleteProject(parts[1]));
    }
    if (parts[0] === 'templates' && m === 'GET') return send(res, 200, parts[1] ? await store.getTemplate(parts[1]) : await store.listTemplates());
    if (parts[0] === 'materials') {
      if (parts[1] === 'defaults' && m === 'GET') return send(res, 200, await store.defaultMaterials());
      if (parts.length === 1 && m === 'GET') return send(res, 200, await store.getMaterials());
      if (parts.length === 1 && m === 'PUT') return send(res, 200, await store.saveMaterials(await readJson(req)));
    }
    throw new StoreError(404, 'Diese Schnittstelle gibt es nicht.');
  }

  async function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.resolve(staticDir, '.' + rel);
    if (!file.startsWith(staticDir + path.sep) && file !== staticDir) return send(res, 403, { error: 'Verboten.' });
    let st = await fs.stat(file).catch(() => null);
    if (!st || !st.isFile()) { file = path.join(staticDir, 'index.html'); st = await fs.stat(file).catch(() => null); }   // Single-Page-App
    if (!st) return send(res, 404, 'Die Oberfläche ist nicht gebaut (frontend/dist fehlt).', { 'content-type': 'text/plain; charset=utf-8' });
    const ext = path.extname(file).toLowerCase();
    const immutable = rel.startsWith('/assets/');
    res.writeHead(200, {
      'content-type': TYPES[ext] || 'application/octet-stream', 'content-length': st.size,
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin'
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') await serveStatic(req, res, url);
      else send(res, 405, { error: 'Methode nicht erlaubt.' });
    } catch (e) {
      const status = e instanceof StoreError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Interner Fehler.' : e.message });
    }
  });
  return { server, store, dataDir, staticDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LYRA_PORT || 8000), host = process.env.LYRA_HOST || '0.0.0.0';
  const { server, dataDir, staticDir } = await createServer();
  server.listen(port, host, () => console.log(`Lyra ${VERSION} auf http://${host}:${port} · Daten ${dataDir} · Oberfläche ${staticDir}`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
