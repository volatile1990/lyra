// Aufbereitung der Hochton-Ergebnisse für Diagramme und Tabellen (ohne Abhängigkeiten, auch in Node testbar).
import type { HfArrival, HfListenerResult } from './trace.ts';

/** Energie einer Ankunft im gewählten Band; −1 = Mittel der Bänder 500 Hz … 4 kHz */
export const bandEnergy = (e: ArrayLike<number>, band: number) => (band >= 0 ? e[band] : (e[2] + e[3] + e[4] + e[5]) / 4);

export interface Reflection { t: number; db: number; order: number; label: string; surfaces: number[]; more: number; pts: number[] | null; e: number }

/**
 * Ankünfte zu Reflexionen zusammenfassen, Zeit und Pegel relativ zum Direktschall:
 * 1. Spiegelungen an der eigenen Schallwand (Einspeisepunkt liegt 1,2 mm davor) kohärent zum jeweiligen Pfad,
 * 2. derselbe Pfad von mehreren Tieftönern eines Lautsprechers (innerhalb 1 ms) energetisch zu einem Eintrag,
 * 3. gleichzeitige Reflexionen (innerhalb 0,1 ms, z. B. symmetrische Flächen) zu einem Eintrag mit Zusatzzahl.
 */
export function reflections(l: HfListenerResult, names: string[], band: number, tMax = 0.08, sources: string[] = []): { direct: Reflection | null; list: Reflection[] } {
  const arr = l.arrivals; if (!arr.length) return { direct: null, list: [] };
  // 1. Schallwand
  const amp = arr.map((a) => a.sign * Math.sqrt(bandEnergy(a.e, band)));
  const byPath = new Map<string, number[]>();
  arr.forEach((a, i) => { const k = a.src + '|' + a.surf.join('>'); if (!byPath.has(k)) byPath.set(k, []); byPath.get(k)!.push(i); });
  const keep = arr.map(() => true);
  arr.forEach((a, i) => {
    if (!a.surf.length) return;
    const j = (byPath.get(a.src + '|' + a.surf.slice(1).join('>')) || []).find((q) => keep[q] && Math.abs(arr[q].t - a.t) < 5e-5);
    if (j === undefined) return;
    amp[j] += amp[i]; keep[i] = false;
  });
  // 2. mehrere Tieftöner eines Lautsprechers
  type Item = { a: HfArrival; e: number; spk: string };
  const merged = new Map<string, Item>(), items: Item[] = [];
  arr.forEach((a, i) => {
    if (!keep[i]) return;
    const spk = sources[a.src] ?? String(a.src), key = spk + '|' + a.surf.join('>'), e = amp[i] * amp[i];
    const m = merged.get(key);
    if (m && Math.abs(m.a.t - a.t) < 1e-3) { m.e += e; if (a.t < m.a.t) m.a = a; return; }
    const it = { a, e, spk }; merged.set(key, it); items.push(it);
  });
  items.sort((p, q) => p.a.t - q.a.t);
  // 3. gleichzeitige Reflexionen
  const groups: Item[][] = [];
  for (const it of items) { const g = groups[groups.length - 1]; if (g && it.a.t - g[0].a.t < 1e-4 && (it.a.order > 0) === (g[0].a.order > 0)) g.push(it); else groups.push([it]); }
  const multi = new Set(items.filter((x) => x.a.order === 0).map((x) => x.spk)).size > 1;
  const t0 = items[0].a.t;
  const out: Reflection[] = groups.map((g) => {
    const lead = g.reduce((m, x) => (x.e > m.e ? x : m), g[0]);
    const label = lead.a.order === 0 ? 'Direktschall' + (multi ? ' ' + lead.spk : '') : lead.a.surf.map((s) => names[s] || '?').join(' → ');
    return { t: g[0].a.t - t0, e: g.reduce((s, x) => s + x.e, 0), order: lead.a.order, surfaces: lead.a.surf, label, more: g.length - 1, pts: lead.a.pts, db: 0 };
  });
  const direct = out.find((r) => r.order === 0) ?? null, directE = direct ? direct.e : Math.max(...out.map((r) => r.e));
  for (const r of out) r.db = 10 * Math.log10(r.e / directE + 1e-30);
  return { direct, list: out.filter((r) => r !== direct && r.t <= tMax) };
}

/** die stärksten Reflexionen, nach Zeit sortiert */
export function strongest(list: Reflection[], n: number): Reflection[] {
  return [...list].sort((a, b) => b.e - a.e).slice(0, n).sort((a, b) => a.t - b.t);
}

/** Energie der Strahlen (später, gestreuter Anteil) je Zeitfenster, relativ zum Direktschall */
export function diffuseCurve(l: HfListenerResult, nBins: number, band: number, directE: number, tMax: number, binDt: number): Float32Array {
  const n = Math.min(nBins, Math.ceil(tMax / binDt)), out = new Float32Array(n), t0 = l.arrivals[0]?.t || 0, sh = Math.round(t0 / binDt);
  for (let i = 0; i < n; i++) {
    const j = i + sh; if (j >= nBins) { out[i] = NaN; continue; }
    const e = band >= 0 ? l.hist[band * nBins + j] : (l.hist[2 * nBins + j] + l.hist[3 * nBins + j] + l.hist[4 * nBins + j] + l.hist[5 * nBins + j]) / 4;
    out[i] = 10 * Math.log10(e / directE + 1e-30);
  }
  return out;
}

/** Mittelwert über die Bänder 500 Hz und 1 kHz (übliche Einzahlangabe der Nachhallzeit) */
export const midValue = (v: number[]) => { const a = v[2], b = v[3]; return isFinite(a) && isFinite(b) ? (a + b) / 2 : isFinite(a) ? a : b; };
