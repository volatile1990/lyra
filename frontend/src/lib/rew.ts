// Liest einen REW-Textexport („Export measurement as text“): Zeilen „Frequenz Pegel [Phase]“, Kommentare mit *.
// Ergebnis: Punkte auf 1/48-Oktav-Raster zwischen 15 Hz und 20 kHz (gemittelt), damit Projekte klein bleiben.
export function parseRewText(text: string): { points: [number, number][]; note: string } {
  const raw: [number, number][] = [];
  const notes: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('*')) { if (notes.length < 6) notes.push(t.replace(/^\*+\s*/, '')); continue; }
    const parts = t.split(/[\s,;]+/).map((s) => Number(s));
    if (parts.length >= 2 && isFinite(parts[0]) && isFinite(parts[1]) && parts[0] > 0) raw.push([parts[0], parts[1]]);
  }
  if (raw.length < 10) throw new Error('In der Datei stehen keine Frequenz- und Pegelwerte. Erwartet wird ein REW-Textexport.');
  raw.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  const f0 = Math.max(15, raw[0][0]), f1 = Math.min(20000, raw[raw.length - 1][0]);
  let i = 0;
  for (let k = Math.ceil(48 * Math.log2(f0 / 20)); 20 * Math.pow(2, k / 48) <= f1; k++) {
    const fc = 20 * Math.pow(2, k / 48), lo = fc * Math.pow(2, -1 / 96), hi = fc * Math.pow(2, 1 / 96);
    while (i < raw.length && raw[i][0] < lo) i++;
    let s = 0, n = 0;
    for (let j = i; j < raw.length && raw[j][0] < hi; j++) { s += Math.pow(10, raw[j][1] / 10); n++; }
    if (n) out.push([Math.round(fc * 100) / 100, Math.round(10 * Math.log10(s / n) * 100) / 100]);
    else {   // dünn besetzt: linear zwischen Nachbarn
      const b = raw.findIndex((r) => r[0] >= fc); if (b <= 0) continue;
      const a = raw[b - 1], c = raw[b], u = (Math.log(fc) - Math.log(a[0])) / (Math.log(c[0]) - Math.log(a[0]));
      out.push([Math.round(fc * 100) / 100, Math.round((a[1] + (c[1] - a[1]) * u) * 100) / 100]);
    }
  }
  return { points: out, note: notes.join(' · ').slice(0, 300) };
}
