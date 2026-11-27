import type { Material, Project, ProjectInfo, TemplateInfo } from './types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error) || 'Der Server antwortet mit Fehler ' + r.status + '.');
  return data as T;
}

export const api = {
  projects: () => req<ProjectInfo[]>('GET', '/api/projects'),
  project: (id: string) => req<Project>('GET', '/api/projects/' + encodeURIComponent(id)),
  save: (p: Project) => req<{ id: string; updated: string }>('PUT', '/api/projects/' + encodeURIComponent(p.id), p),
  create: (o: { name: string; template?: string; copyOf?: string }) => req<Project>('POST', '/api/projects', o),
  remove: (id: string) => req<{ id: string }>('DELETE', '/api/projects/' + encodeURIComponent(id)),
  templates: () => req<TemplateInfo[]>('GET', '/api/templates'),
  materials: () => req<Material[]>('GET', '/api/materials'),
  defaultMaterials: () => req<Material[]>('GET', '/api/materials/defaults'),
  saveMaterials: (m: Material[]) => req<{ count: number }>('PUT', '/api/materials', m)
};
