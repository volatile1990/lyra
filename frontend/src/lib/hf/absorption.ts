// Frequenzabhängige Absorption für die geometrische Akustik in Oktavbändern 125 Hz … 16 kHz.
// Poröse Stoffe nach Miki (1990) aus dem Strömungswiderstand, Schichtfolgen mit Luftspalt über Impedanztransformation
// auf schallhartem Grund, Umrechnung von senkrechtem auf statistischen Schalleinfall (Paris-Integral, lokal reagierend).
// Lochplatten als Masse (Massegesetz), Luftdämpfung nach ISO 9613-1.

export const BANDS = [125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const NB = BANDS.length;
export const BAND_LABEL = ['125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const RHO = 1.204, C0 = 343;

/** schallharte Flächen (Beton, Holz, Gehäuse, Leder): leicht steigend */
export const RIGID_ALPHA = [0.02, 0.02, 0.03, 0.03, 0.04, 0.05, 0.05, 0.05];
/** Streugrad für alle Flächen (Lambert-Anteil der Reflexion) */
export const SCATTER = 0.15;

export interface Layer { sigma: number; d: number }   // sigma 0 = Luftspalt

type Cx = [number, number];
const add = (a: Cx, b: Cx): Cx => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Cx, b: Cx): Cx => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: Cx, b: Cx): Cx => { const n = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / n, (a[1] * b[0] - a[0] * b[1]) / n]; };
function tan(z: Cx): Cx {
  const x = 2 * z[0], y = Math.max(-40, Math.min(40, 2 * z[1])), den = Math.cos(x) + Math.cosh(y);
  return [Math.sin(x) / den, Math.sinh(y) / den];
}

/** Kennimpedanz und Wellenzahl eines porösen Stoffs nach Miki (Zeitkonvention e^{jωt}) */
export function miki(f: number, sigma: number): { zc: Cx; k: Cx } {
  const X = Math.max(1e-4, f / sigma), a = Math.pow(X, -0.632), b = Math.pow(X, -0.618), k0 = 2 * Math.PI * f / C0;
  return { zc: [RHO * C0 * (1 + 0.0699 * a), -RHO * C0 * 0.1071 * a], k: [k0 * (1 + 0.1093 * b), -k0 * 0.1597 * b] };
}

/** Oberflächenimpedanz einer Schichtfolge (vorn → hinten) vor schallhartem Grund */
export function surfaceImpedance(f: number, layers: Layer[]): Cx {
  let z: Cx | null = null;                                  // null = schallhart (unendlich)
  for (let i = layers.length - 1; i >= 0; i--) {
    const L = layers[i];
    const m = L.sigma > 0 ? miki(f, L.sigma) : { zc: [RHO * C0, 0] as Cx, k: [2 * Math.PI * f / C0, 0] as Cx };
    const t = tan([m.k[0] * L.d, m.k[1] * L.d]), jt: Cx = [-t[1], t[0]];
    z = z === null ? div(m.zc, jt) : mul(m.zc, div(add(z, mul(m.zc, jt)), add(m.zc, mul(z, jt))));
  }
  return z ?? [1e12, 0];
}

/** Absorptionsgrad bei statistischem Schalleinfall aus der Oberflächenimpedanz (lokal reagierend) */
export function randomIncidence(z: Cx): number {
  const zr = z[0] / (RHO * C0), zi = z[1] / (RHO * C0), N = 45;
  let s = 0;
  for (let i = 0; i < N; i++) {
    const th = (i + 0.5) / N * Math.PI / 2, c = Math.cos(th);
    const nr = zr * c - 1, ni = zi * c, dr = zr * c + 1, di = zi * c;
    const R2 = (nr * nr + ni * ni) / (dr * dr + di * di);
    s += (1 - R2) * Math.sin(2 * th);
  }
  return Math.max(0, Math.min(1, s * (Math.PI / 2) / N));
}
/** Absorptionsgrad bei senkrechtem Einfall (für Tests und zum Vergleich) */
export function normalIncidence(z: Cx): number {
  const zr = z[0] / (RHO * C0), zi = z[1] / (RHO * C0);
  return 1 - ((zr - 1) ** 2 + zi * zi) / ((zr + 1) ** 2 + zi * zi);
}

const SUB = [-0.4, -0.2, 0, 0.2, 0.4];    // Stützstellen je Oktave (log2)
function bandAvg(fn: (f: number) => number): number[] {
  return BANDS.map((fc) => SUB.reduce((s, o) => s + fn(fc * Math.pow(2, o)), 0) / SUB.length);
}

/** Absorptionsgrade je Oktavband einer Schichtfolge auf schallhartem Grund */
export function stackAlpha(layers: Layer[]): number[] {
  const porous = layers.some((l) => l.sigma > 0 && l.d > 0);
  if (!porous) return [...RIGID_ALPHA];
  return bandAvg((f) => randomIncidence(surfaceImpedance(f, layers))).map((a, i) => Math.max(RIGID_ALPHA[i], Math.min(0.99, a)));
}
export const porousAlpha = (sigma: number, d: number) => stackAlpha([{ sigma, d }]);

/** Eckfrequenz einer Lochplatte als Masse: ωM = 2ρc mit M = ρ(t + 0,85·d)/ε */
export function perforatedCorner(open: number, hole: number, thickness: number): number {
  const eps = Math.min(1, Math.max(0.01, open)), d = Math.max(0.001, hole);
  return C0 * eps / (Math.PI * (thickness + 0.85 * d));
}
/** Durchlassgrad (Energie) einer Lochplatte je Band: unterhalb der Eckfrequenz durchlässig, darüber Massegesetz */
export function perforatedTau(open: number, hole: number, thickness: number): number[] {
  const fc = perforatedCorner(open, hole, thickness);
  return bandAvg((f) => 1 / (1 + (f / fc) ** 2));
}

/** Luftdämpfung nach ISO 9613-1 als Energie-Dämpfungskonstante m in 1/m (I = I₀·e^(−m·x)) */
export function airAbsorption(f: number, tempC = 20, rh = 50): number {
  const T = tempC + 273.15, T0 = 293.15, T01 = 273.16;
  const psat = Math.pow(10, -6.8346 * Math.pow(T01 / T, 1.261) + 4.6151);
  const h = rh * psat;
  const frO = 24 + 4.04e4 * h * (0.02 + h) / (0.391 + h);
  const frN = Math.pow(T / T0, -0.5) * (9 + 280 * h * Math.exp(-4.170 * (Math.pow(T / T0, -1 / 3) - 1)));
  const a = 8.686 * f * f * (1.84e-11 * Math.pow(T / T0, 0.5) + Math.pow(T / T0, -2.5) * (0.01275 * Math.exp(-2239.1 / T) / (frO + f * f / frO) + 0.1068 * Math.exp(-3352 / T) / (frN + f * f / frN)));
  return a / 4.343;
}
export const AIR_M = BANDS.map((f) => airAbsorption(f));

/** Kennwerte eines Materials je Band für die Anzeige: Absorptionsgrad oder (Lochplatte) Durchlassgrad */
export function materialBands(m: { kind: string; sigma?: number; open?: number; hole?: number }, thickness: number): { kind: 'alpha' | 'tau' | 'none'; v: number[]; fc?: number } {
  if (m.kind === 'air') return { kind: 'none', v: [] };
  if (m.kind === 'porous') return { kind: 'alpha', v: porousAlpha(Math.max(1, m.sigma || 5000), thickness) };
  if (m.kind === 'perforated') return { kind: 'tau', v: perforatedTau(m.open ?? 0.3, m.hole ?? 0.01, thickness), fc: perforatedCorner(m.open ?? 0.3, m.hole ?? 0.01, thickness) };
  return { kind: 'alpha', v: [...RIGID_ALPHA] };
}
