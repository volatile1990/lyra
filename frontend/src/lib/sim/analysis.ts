import type { SimResult } from './core';

// Ergebnis mit vorberechneten Leistungsanteilen (|P|² bezogen auf das Freifeld in 1 m)
export interface Result extends SimResult {
  pow: Float32Array; vpow: Float32Array; impScale: number; vImpScale: number;
  key: number; label: string; channel: string; planeKey: string; seconds: number;
}
export interface Reference { pow: Float32Array; vpow: Float32Array; nP: number; nV: number; nFv: number; freqs: Float32Array; dx: number; planeKey: string; label: string; probes: { id: string; off: number }[] }

export function prepare(r: SimResult, extra: { label: string; channel: string; planeKey: string; seconds: number }): Result {
  const pow = new Float32Array(r.re.length);
  for (let k = 0; k < r.freqs.length; k++) { const rr = r.ref[k] * r.ref[k], o = k * r.nP; for (let c = 0; c < r.nP; c++) pow[o + c] = (r.re[o + c] ** 2 + r.im[o + c] ** 2) / rr; }
  const vpow = new Float32Array(r.vre.length);
  for (let k = 0; k < r.nFv; k++) { const rr = r.ref[k * 4] ** 2, o = k * r.nV; for (let c = 0; c < r.nV; c++) vpow[o + c] = (r.vre[o + c] ** 2 + r.vim[o + c] ** 2) / rr; }
  return { ...r, pow, vpow, impScale: q995(r.frames), vImpScale: q995(r.vframes), key: Math.random(), ...extra };
}
export function q995(a: Float32Array): number {
  const s: number[] = []; for (let i = 0; i < a.length; i += 53) s.push(Math.abs(a[i])); s.sort((x, y) => x - y);
  return s[Math.floor(s.length * 0.995)] || 1;
}

export const kOf = (freqs: Float32Array, f: number) => Math.max(0, Math.min(freqs.length - 1, Math.round(48 * Math.log2(f / freqs[0]))));

/** Pegel in dB an Zelle c, Leistungsmittel über ±1/(2·frac) Oktave */
export function lvl(res: { pow: Float32Array; nP: number; freqs: Float32Array }, c: number, k: number, frac: number): number {
  const h = Math.round(24 / frac), n = res.freqs.length; let s = 0, m = 0;
  for (let j = Math.max(0, k - h); j <= Math.min(n - 1, k + h); j++) { s += res.pow[j * res.nP + c]; m++; }
  return 10 * Math.log10(s / m + 1e-30);
}
export function curveOf(res: { pow: Float32Array; nP: number; freqs: Float32Array }, c: number, frac: number): Float32Array {
  const out = new Float32Array(res.freqs.length); for (let k = 0; k < out.length; k++) out[k] = lvl(res, c, k, frac); return out;
}
export function dipOf(curve: ArrayLike<number>, freqs: ArrayLike<number>, fa: number, fb: number) {
  let mn = 1e9, fm = 0, s = 0, n = 0;
  for (let k = 0; k < curve.length; k++) { if (freqs[k] < fa || freqs[k] > fb) continue; s += curve[k]; n++; if (curve[k] < mn) { mn = curve[k]; fm = freqs[k]; } }
  return { depth: mn - s / Math.max(1, n), f: fm };
}
export function rippleOf(curve: ArrayLike<number>, freqs: ArrayLike<number>, fa: number, fb: number) {
  let s = 0, s2 = 0, n = 0;
  for (let k = 0; k < curve.length; k++) { if (freqs[k] < fa || freqs[k] > fb) continue; s += curve[k]; s2 += curve[k] * curve[k]; n++; }
  const m = s / Math.max(1, n); return Math.sqrt(Math.max(0, s2 / Math.max(1, n) - m * m));
}

/** Gabor-Bandfilter über eine Bildfolge (Realteil), Skala = 99,5-%-Quantil */
export function bandFilter(frames: Float32Array, n: number, nf: number, frameDt: number, f: number, skip?: (c: number) => boolean) {
  const sg = 1 / (2 * Math.PI * f * 0.25), h = Math.ceil(3 * sg / frameDt);
  const kr = new Float32Array(2 * h + 1); let norm = 0;
  for (let j = -h; j <= h; j++) { const g = Math.exp(-0.5 * (j * frameDt / sg) ** 2); kr[j + h] = g * Math.cos(2 * Math.PI * f * j * frameDt); norm += g; }
  const out = new Float32Array(nf * n), x = new Float32Array(nf);
  for (let c = 0; c < n; c++) {
    if (skip && skip(c)) continue;
    for (let t = 0; t < nf; t++) x[t] = frames[t * n + c];
    for (let t = 0; t < nf; t++) { let s = 0; const a = Math.max(0, t - h), b = Math.min(nf - 1, t + h); for (let u = a; u <= b; u++) s += x[u] * kr[t - u + h]; out[t * n + c] = 2 * s / norm; }
  }
  return { out, scale: q995(out) };
}

// ---------- Farbskalen ----------
const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function ramp(stops: string[]): Uint8Array {
  const lut = new Uint8Array(256 * 3), cs = stops.map(hex);
  for (let i = 0; i < 256; i++) {
    const u = i / 255 * (cs.length - 1), a = Math.min(cs.length - 2, Math.floor(u)), t = u - a;
    for (let k = 0; k < 3; k++) lut[i * 3 + k] = Math.round(cs[a][k] + (cs[a + 1][k] - cs[a][k]) * t);
  }
  return lut;
}
export interface Luts { div: Uint8Array; seq: Uint8Array; neutral: number[] }
export function makeLuts(dark: boolean): Luts {
  return {
    div: ramp(dark ? ['#2f7fe0', '#255aa0', '#2a3446', '#383835', '#4a2e2c', '#b54140', '#ff7a6e'] : ['#0d366b', '#2a78d6', '#9ec5f4', '#f0efec', '#f3b0ad', '#e34948', '#8f1f1e']),
    seq: ramp(dark ? ['#2b2622', '#6b3a22', '#b8481d', '#eb6834', '#ffb48f'] : ['#f6f1ec', '#f6c2a8', '#eb6834', '#b8481d', '#6e280d']),
    neutral: hex(dark ? '#4a4a46' : '#c9c8c2')
  };
}

export const fmtDb = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',');
export const fmtHz = (f: number) => (f >= 100 ? String(Math.round(f)) : f.toFixed(1).replace('.', ',')) + ' Hz';
export const fmtM = (v: number) => v.toFixed(2).replace('.', ',') + ' m';
