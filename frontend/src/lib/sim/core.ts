// FDTD-Rechenkern: lineare Akustik auf versetztem Gitter, poröse Stoffe als Strömungswiderstand (Rayleigh-Modell).
// Läuft im Web Worker. Ergebnis: laufende DFT auf Schnittebenen, an Hörplätzen und in einem 10-cm-Volumen,
// dazu Einzelbilder der ersten Millisekunden für die Impulsanimation.

export interface SimBox { b: [number, number, number, number, number, number]; s: number; m?: number; k?: number; plate?: boolean }   // x0,x1,y0,y1,z0,z1 · s: −1 schallhart, 0 Luft, >0 Pa·s/m² · m: Dichte-, k: Steifigkeitsfaktor · plate: Lochplatte
export interface SimSource { x: number; y: number; z: number; dir: [number, number, number]; w: number; delay: number }
export interface SimInput {
  W: number; H: number; L: number; dx: number; T: number;
  boxes: SimBox[]; sources: SimSource[];
  sT: number; f0: number; f1: number; animMs: number;
  planes: { key: 'h' | 'x' | 'z'; y?: number; x?: number; z?: number }[];
  probes: { id: string; x: number; y: number; z: number }[];
}
export interface PlaneMeta { key: 'h' | 'x' | 'z'; off: number; W: number; H: number; at: number }
export interface SimResult {
  NX: number; NY: number; NZ: number; dx: number; dt: number; steps: number; cells: number; D: number; Da: number;
  nFr: number; t0: number; frameDt: number;
  freqs: Float32Array; ref: Float32Array; re: Float32Array; im: Float32Array; frames: Float32Array; mask: Int8Array;
  planes: PlaneMeta[]; probes: { id: string; off: number }[]; nP: number; nPlane: number;
  vre: Float32Array; vim: Float32Array; vframes: Float32Array; vpos: Float32Array; nV: number; nFv: number;
  srcPos: [number, number, number][];
}

export function createSim(m: SimInput) {
  const dx = m.dx, c = 343, rho = 1.2;
  const NX = Math.max(4, Math.round(m.W / dx)), NY = Math.max(4, Math.round(m.H / dx)), NZ = Math.max(4, Math.round(m.L / dx));
  const nx = NX + 2, ny = NY + 2, nz = NZ + 2, sx = ny * nz, N = nx * ny * nz;
  const id = (i: number, j: number, k: number) => (i * ny + j) * nz + k;
  const sig = new Float32Array(N).fill(-1);
  const mf = new Float32Array(N).fill(1);
  const kf = new Float32Array(N).fill(1);    // Steifigkeitsfaktor (Lochplatte = m, poröse Stoffe isotherm < 1)
  for (let i = 1; i <= NX; i++) for (let j = 1; j <= NY; j++) for (let k = 1; k <= NZ; k++) sig[id(i, j, k)] = 0;
  const rng = (a: number, b: number, n: number): [number, number] => {
    let i0 = Math.ceil(a / dx + 0.5), i1 = Math.floor(b / dx + 0.5);
    if (i1 < i0) i0 = i1 = Math.floor((a + b) / 2 / dx) + 1;       // dünne Teile belegen mindestens eine Zelle
    return [Math.max(1, i0), Math.min(n, i1)];
  };
  for (const bx of m.boxes) {
    const [x0, x1, y0, y1, z0, z1] = bx.b;
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) continue;
    const [i0, i1] = rng(x0, x1, NX), [j0, j1] = rng(y0, y1, NY), [k0, k1] = rng(z0, z1, NZ);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const b0 = id(i, j, 0); for (let k = k0; k <= k1; k++) {
      // Lochplatte (m > 1): Dämmung in derselben Zelle bleibt erhalten, sonst Luft mit Masse. Wichtig, wenn das Raster
      // gröber als die Platte ist und beide in eine Zelle fallen.
      if (bx.plate) { const por = sig[b0 + k] > 0; if (!por) sig[b0 + k] = 0; const m = Math.max(1, bx.m || 1); mf[b0 + k] = m * (por ? mf[b0 + k] : 1); kf[b0 + k] = m * (por ? kf[b0 + k] : 1); }
      else { sig[b0 + k] = bx.s; mf[b0 + k] = bx.s > 0 && bx.m && bx.m > 0 ? bx.m : 1; kf[b0 + k] = bx.s > 0 && bx.k && bx.k > 0 ? bx.k : 1; }
    } }
  }
  const cellOf = (x: number, y: number, z: number): [number, number, number] => [
    Math.min(NX, Math.max(1, Math.floor(x / dx) + 1)), Math.min(NY, Math.max(1, Math.floor(y / dx) + 1)), Math.min(NZ, Math.max(1, Math.floor(z / dx) + 1))];

  const dt = 0.995 * dx / (c * Math.sqrt(3)), steps = Math.round(m.T / dt);
  const Ax = new Float32Array(N), Bx = new Float32Array(N), Ay = new Float32Array(N), By = new Float32Array(N), Az = new Float32Array(N), Bz = new Float32Array(N);
  const coef = (A: Float32Array, B: Float32Array, off: number) => {
    for (let q = 0; q < N - off; q++) {
      const a = sig[q], b = sig[q + off]; if (a < 0 || b < 0) continue;
      const re = rho * (mf[q] + mf[q + off]) / 2;            // Lochplatten wirken als zusätzliche Masse
      const al = (a + b) / 2 * dt / (2 * re); A[q] = (1 - al) / (1 + al); B[q] = dt / (re * dx) / (1 + al);
    }
  };
  coef(Ax, Bx, sx); coef(Ay, By, nz); coef(Az, Bz, 1);
  const pad = sx + 2;
  const p = new Float32Array(N + pad), vx = new Float32Array(N + pad), vy = new Float32Array(N + pad), vz = new Float32Array(N + pad);
  const Kp = rho * c * c * dt / dx, Ks = rho * c * c * dt / (dx * dx * dx);

  const sT = m.sT, t0 = 5 * sT;
  const srcs = m.sources.map((s) => {
    let [i, j, k] = cellOf(s.x, s.y, s.z);
    for (let n = 0; n < 8 && (sig[id(i, j, k)] !== 0 || mf[id(i, j, k)] !== 1); n++) {   // aus Gehäuse oder Dämmung heraus in den Raum
      i = Math.min(NX, Math.max(1, i + s.dir[0])); j = Math.min(NY, Math.max(1, j + s.dir[1])); k = Math.min(NZ, Math.max(1, k + s.dir[2]));
    }
    return { q: id(i, j, k), w: s.w, delay: s.delay, pos: [(i - 0.5) * dx, (j - 0.5) * dx, (k - 0.5) * dx] as [number, number, number] };
  });

  const planes: PlaneMeta[] = [], cells: number[] = [];
  for (const pl of m.planes) {
    if (pl.key === 'h') { const j = cellOf(0, pl.y!, 0)[1]; planes.push({ key: 'h', off: cells.length, W: NX, H: NZ, at: (j - 0.5) * dx }); for (let k = 1; k <= NZ; k++) for (let i = 1; i <= NX; i++) cells.push(id(i, j, k)); }
    if (pl.key === 'x') { const i = cellOf(pl.x!, 0, 0)[0]; planes.push({ key: 'x', off: cells.length, W: NZ, H: NY, at: (i - 0.5) * dx }); for (let j = 1; j <= NY; j++) for (let k = 1; k <= NZ; k++) cells.push(id(i, j, k)); }
    if (pl.key === 'z') { const k = cellOf(0, 0, pl.z!)[2]; planes.push({ key: 'z', off: cells.length, W: NX, H: NY, at: (k - 0.5) * dx }); for (let j = 1; j <= NY; j++) for (let i = 1; i <= NX; i++) cells.push(id(i, j, k)); }
  }
  const nPlane = cells.length;
  const probes = m.probes.map((pr) => { const [i, j, k] = cellOf(pr.x, pr.y, pr.z); cells.push(id(i, j, k)); return { id: pr.id, off: cells.length - 1 }; });
  const nP = cells.length, CQ = Int32Array.from(cells);
  const mask = new Int8Array(nPlane);
  for (let q = 0; q < nPlane; q++) { const s = sig[CQ[q]]; mask[q] = s < 0 ? 2 : (s > 0 || mf[CQ[q]] !== 1 ? 1 : 0); }

  const vs = Math.max(1, Math.round(0.1 / dx)), VQl: number[] = [], vposl: number[] = [];
  for (let i = 1; i <= NX; i += vs) for (let j = 1; j <= NY; j += vs) for (let k = 1; k <= NZ; k += vs) {
    const q = id(i, j, k); if (sig[q] !== 0 || mf[q] !== 1) continue; VQl.push(q); vposl.push((i - 0.5) * dx, (j - 0.5) * dx, (k - 0.5) * dx);
  }
  const nV = VQl.length, VQ = Int32Array.from(VQl), vv = new Float32Array(nV);

  const freqs: number[] = []; for (let f = m.f0; f <= m.f1 * 1.0001; f *= Math.pow(2, 1 / 48)) freqs.push(f);
  const nF = freqs.length, nFv = Math.ceil(nF / 4);
  const D = Math.max(1, Math.floor(1 / (dt * 3 * m.f1)));
  const re = new Float32Array(nF * nP), im = new Float32Array(nF * nP), v = new Float32Array(nP);
  const vre = new Float32Array(nFv * nV), vim = new Float32Array(nFv * nV);
  const pr = new Float64Array(nF), pi = new Float64Array(nF), rr = new Float64Array(nF), ri = new Float64Array(nF);
  for (let f = 0; f < nF; f++) { pr[f] = 1; pi[f] = 0; const a = 2 * Math.PI * freqs[f] * D * dt; rr[f] = Math.cos(a); ri[f] = Math.sin(a); }
  const Da = Math.max(1, Math.round(1 / (dt * 3000)));
  const nFr = Math.min(Math.floor(steps / Da), Math.ceil((m.animMs / 1000 + t0) / (dt * Da)));
  const frames = new Float32Array(nFr * nPlane), vframes = new Float32Array(nFr * nV);
  let n = 0;
  const taper = (k: number) => (k < 0.6 * steps ? 1 : 0.5 * (1 + Math.cos(Math.PI * (k - 0.6 * steps) / (0.4 * steps))));

  function chunk(count: number): boolean {
    const end = Math.min(steps, n + count);
    for (; n < end; n++) {
      for (let q = 0; q < N; q++) {
        const pq = p[q];
        vx[q] = Ax[q] * vx[q] - Bx[q] * (p[q + sx] - pq);
        vy[q] = Ay[q] * vy[q] - By[q] * (p[q + nz] - pq);
        vz[q] = Az[q] * vz[q] - Bz[q] * (p[q + 1] - pq);
      }
      // Lochplatten: Dichte und Steifigkeit um denselben Faktor erhöht. So bleibt die Schallgeschwindigkeit gleich,
      // die Schicht hat keine eigene Resonanz und wirkt wie eine dünne Masse (Massegesetz).
      for (let q = sx; q < N; q++) p[q] -= Kp * kf[q] * (vx[q] - vx[q - sx] + vy[q] - vy[q - nz] + vz[q] - vz[q - 1]);
      const t = n * dt;
      for (const s of srcs) { const u = (t - t0 - s.delay) / sT; if (u > -8 && u < 8) p[s.q] += Ks * s.w * Math.exp(-0.5 * u * u); }
      if (n % Da === 0 && n / Da < nFr) {
        const o = (n / Da) * nPlane; for (let q = 0; q < nPlane; q++) frames[o + q] = p[CQ[q]];
        const ov = (n / Da) * nV; for (let q = 0; q < nV; q++) vframes[ov + q] = p[VQ[q]];
      }
      if (n % D === 0) {
        const w = taper(n);
        for (let q = 0; q < nP; q++) v[q] = p[CQ[q]] * w;
        for (let q = 0; q < nV; q++) vv[q] = p[VQ[q]] * w;
        for (let f = 0; f < nF; f++) {
          const cr = pr[f], ci = pi[f], o = f * nP;
          for (let q = 0; q < nP; q++) { const x = v[q]; re[o + q] += x * cr; im[o + q] -= x * ci; }
          if ((f & 3) === 0) { const o2 = (f >> 2) * nV; for (let q = 0; q < nV; q++) { const x = vv[q]; vre[o2 + q] += x * cr; vim[o2 + q] -= x * ci; } }
          const a = cr * rr[f] - ci * ri[f]; pi[f] = cr * ri[f] + ci * rr[f]; pr[f] = a;
        }
      }
    }
    return n >= steps;
  }

  function result(): SimResult {
    // Bezug: dieselbe Quelle im Freifeld in 1 m Abstand
    const ref = new Float32Array(nF);
    for (let f = 0; f < nF; f++) { const w = 2 * Math.PI * freqs[f]; ref[f] = w * rho * sT * Math.sqrt(2 * Math.PI) * Math.exp(-0.5 * Math.pow(w * sT, 2)) / (4 * Math.PI) / (D * dt); }
    return {
      NX, NY, NZ, dx, dt, steps, cells: NX * NY * NZ, D, Da, nFr, t0, frameDt: Da * dt,
      freqs: Float32Array.from(freqs), ref, re, im, frames, mask, planes, probes, nP, nPlane,
      vre, vim, vframes, vpos: Float32Array.from(vposl), nV, nFv, srcPos: srcs.map((s) => s.pos)
    };
  }
  return { chunk, result, get progress() { return n / steps; }, steps };
}
