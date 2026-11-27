// Frequenzgang aus Wellensimulation (unten) und geometrischer Akustik (oben) zu einer Kurve 20 Hz … 20 kHz verbinden.

/**
 * Leistung |P|² auf dem 1/48-Oktav-Raster der Wellensimulation, verlängert bis 20 kHz. Zwischen fa und fb wird in dB
 * linear über log f übergeblendet. Das Ergebnis hat die Form { pow, nP: 1, freqs } und passt so zu curveOf(…, 0, frac).
 */
export function blendPow(r: { pow: Float32Array; nP: number; freqs: Float32Array }, cell: number, hfPow: Float32Array, hfF0: number, fa: number, fb: number) {
  const f0 = r.freqs[0], nF = r.freqs.length;
  const nK = Math.max(nF, Math.floor(48 * Math.log2(20000 / f0)) + 1);
  const freqs = new Float32Array(nK), pow = new Float32Array(nK);
  for (let k = 0; k < nK; k++) {
    const f = k < nF ? r.freqs[k] : f0 * Math.pow(2, k / 48); freqs[k] = f;
    const kh = Math.round(48 * Math.log2(f / hfF0)), ph = kh >= 0 && kh < hfPow.length ? hfPow[kh] : NaN;
    const pf = k < nF ? r.pow[k * r.nP + cell] : NaN;
    const w = f <= fa ? 0 : f >= fb ? 1 : Math.log(f / fa) / Math.log(fb / fa);
    if (!(ph > 0)) pow[k] = k < nF ? pf : NaN;
    else if (!(pf > 0) || w >= 1) pow[k] = ph;
    else if (w <= 0) pow[k] = pf;
    else pow[k] = Math.exp((1 - w) * Math.log(pf) + w * Math.log(ph));
  }
  return { pow, nP: 1, freqs };
}
