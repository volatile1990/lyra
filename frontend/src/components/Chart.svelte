<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { curveOf, dipOf, fmtDb, fmtHz, kOf } from '../lib/sim/analysis';
  import { fMaxOf } from '../lib/sim/geometry';
  import { hf } from '../lib/hf/state.svelte';

  let { open = $bindable(true) }: { open?: boolean } = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  let hoverX = $state<number | null>(null);
  let wrapW = $state(0);
  let measId = $state('auto');

  // Anzeigebereich des Diagramms, 20 Hz bis 20 kHz, je Browser gemerkt
  const FMIN = 20, FMAX = 20000;
  try { const s = JSON.parse(localStorage.getItem('lyra.chartRange') || 'null'); if (s && s[0] >= FMIN && s[1] <= FMAX && s[1] > s[0]) { app.view.cf0 = s[0]; app.view.cf1 = s[1]; } } catch { /* ohne Speicher weiter */ }
  function setRange(a: number, b: number) {
    a = Math.max(FMIN, Math.min(FMAX / 1.5, Math.round(a))); b = Math.max(a * 1.5, Math.min(FMAX, Math.round(b)));
    app.view.cf0 = a; app.view.cf1 = Math.round(b);
    try { localStorage.setItem('lyra.chartRange', JSON.stringify([app.view.cf0, app.view.cf1])); } catch { /* egal */ }
  }
  const PRESETS: [number, number, string][] = [[20, 200, 'Bass'], [20, 500, 'Raum'], [100, 5000, 'Mitten'], [20, 20000, 'Alles']];

  const r = $derived(app.result);
  const listeners = $derived(app.project?.elements.filter((e) => e.kind === 'listener' && e.enabled) || []);
  const cell = $derived.by(() => {
    if (!r) return null; const s = app.sel;
    if (s.kind === 'probe') return r.probes.find((x) => x.id === s.id)?.off ?? null;
    const meta = r.planes.find((m) => m.key === s.plane); return meta ? meta.off + s.c : null;
  });
  const title = $derived.by(() => {
    const s = app.sel;
    if (s.kind === 'probe') return listeners.find((l) => l.id === s.id)?.name || 'Hörplatz';
    return 'Punkt ' + s.world.map((v) => v.toFixed(2).replace('.', ',')).join(' · ') + ' m';
  });
  const measList = $derived(app.sel.kind === 'probe' && r ? (app.project?.measurements || []).filter((m) => m.listener === (app.sel as { id: string }).id && m.channel === r.channel) : []);

  type Series = { name: string; v: Float32Array; color: string; dash?: number[]; width: number };
  const data = $derived.by(() => {
    if (!r || cell == null) return null;
    // Am Hörplatz: oberhalb der Rastergrenze mit der geometrischen Akustik bis 20 kHz verlängert
    const ext = app.sel.kind === 'probe' ? hf.blended(r, app.sel.id, cell) : null;
    const fr = ext ? ext.freqs : r.freqs, v = app.view, cur = ext ? curveOf(ext, 0, v.frac) : curveOf(r, cell, v.frac);
    const dark = getComputedStyle(document.documentElement).getPropertyValue('color-scheme').trim() === 'dark';
    const blue = dark ? '#3987e5' : '#2a78d6', gray = dark ? '#c3c2b7' : '#52514e';
    const s: Series[] = [{ name: 'Simulation', v: cur, color: blue, width: 2 }];
    if (app.ref && app.refMatches()) s.push({ name: 'Vergleich', v: curveOf(app.ref, cell, v.frac), color: blue, dash: [6, 4], width: 2 });
    const m = measId === 'auto' ? measList[0] : measList.find((x) => x.id === measId);
    if (m) {
      const mv = new Float32Array(fr.length).fill(NaN);
      // Messung auf das Rechenraster legen und im Bereich 150–450 Hz auf die Simulation schieben
      for (let k = 0; k < fr.length; k++) {
        const f = fr[k]; const pts = m.points; let j = 0; while (j < pts.length - 1 && pts[j + 1][0] < f) j++;
        if (pts[j][0] > f * 1.03 || f > pts[pts.length - 1][0] * 1.01) continue;
        const a = pts[j], b = pts[Math.min(pts.length - 1, j + 1)]; const u = b[0] > a[0] ? Math.max(0, Math.min(1, Math.log(f / a[0]) / Math.log(b[0] / a[0]))) : 0;
        mv[k] = a[1] + (b[1] - a[1]) * u;
      }
      // gleiche Glättung wie die Simulation (Leistungsmittel über ±1/(2·frac) Oktave)
      { const h = Math.round(24 / v.frac), raw = Float32Array.from(mv);
        for (let k = 0; k < fr.length; k++) { if (!isFinite(raw[k])) continue; let s = 0, n = 0; for (let j = Math.max(0, k - h); j <= Math.min(fr.length - 1, k + h); j++) if (isFinite(raw[j])) { s += Math.pow(10, raw[j] / 10); n++; } mv[k] = 10 * Math.log10(s / n); } }
      let sa = 0, sb = 0, n = 0; for (let k = 0; k < fr.length; k++) if (fr[k] >= 150 && fr[k] <= 450 && isFinite(mv[k])) { sa += cur[k]; sb += mv[k]; n++; }
      if (n) { for (let k = 0; k < fr.length; k++) mv[k] += (sa - sb) / n; s.push({ name: 'Messung ' + (m.date || ''), v: mv, color: gray, width: 1.5 }); }
    }
    return { fr, s, f0: v.cf0, f1: Math.max(v.cf1, v.cf0 * 1.5), dataMax: fr[fr.length - 1], dip: dipOf(cur, fr, v.fa, v.fb), xo: ext ? fMaxOf(r.dx) : 0 };
  });

  $effect(() => { void [data, hoverX, wrapW, app.view.fk, app.view.mode, app.view.cf0, app.view.cf1, canvas, open]; draw(); });

  function draw() {
    if (!canvas || !data || !open) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H) return;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const g = canvas.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const cs = getComputedStyle(document.documentElement), ink = cs.getPropertyValue('--ink').trim(), muted = cs.getPropertyValue('--muted').trim(), rule = cs.getPropertyValue('--rule').trim(), panel = cs.getPropertyValue('--panel').trim();
    const { fr, s, f0, f1 } = data, v = app.view;
    let mn = 1e9, mx = -1e9; s.forEach((x) => { for (let k = 0; k < fr.length; k++) if (fr[k] >= f0 && fr[k] <= f1 && isFinite(x.v[k])) { mn = Math.min(mn, x.v[k]); mx = Math.max(mx, x.v[k]); } });
    if (mn > mx) { mn = -10; mx = 0; }
    const hi = Math.ceil((mx + 2) / 5) * 5, lo = Math.max(hi - 50, Math.floor((mn - 2) / 5) * 5);
    const L = 36, R = 10, T = 8, B = 22, pw = W - L - R, ph = H - T - B;
    const X = (f: number) => L + Math.log(f / f0) / Math.log(f1 / f0) * pw, Y = (y: number) => T + (hi - y) / (hi - lo) * ph;
    g.font = '11px "IBM Plex Sans", sans-serif'; g.lineWidth = 1;
    if (v.mode === 'dip' || v.mode === 'ripple') { g.fillStyle = rule; g.globalAlpha = 0.35; g.fillRect(X(Math.max(f0, v.fa)), T, X(Math.min(f1, v.fb)) - X(Math.max(f0, v.fa)), ph); g.globalAlpha = 1; }
    g.strokeStyle = rule; g.fillStyle = muted; g.textAlign = 'right'; g.textBaseline = 'middle';
    const step = hi - lo > 30 ? 10 : 5;
    for (let y = lo; y <= hi; y += step) { const yy = Math.round(Y(y)) + 0.5; g.beginPath(); g.moveTo(L, yy); g.lineTo(L + pw, yy); g.stroke(); g.fillText(String(y).replace('-', '−'), L - 5, yy); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    // Achsenmarken mit Mindestabstand, damit sich die Beschriftungen nicht überlappen
    let lastX = -1e9;
    [20, 25, 30, 40, 50, 60, 70, 80, 100, 125, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 4000, 5000, 7000, 10000, 15000, 20000].forEach((f) => {
      if (f < f0 * 0.999 || f > f1 * 1.001) return; const x = Math.round(X(f)) + 0.5; if (x - lastX < (f >= 1000 ? 30 : 26) || x > L + pw - 24) return; lastX = x;
      g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.fillText(f >= 1000 ? String(f / 1000).replace('.', ',') + 'k' : String(f), x, T + ph + 5); });
    if (data.dataMax < f1 * 0.98) { g.fillStyle = rule; g.globalAlpha = 0.18; g.fillRect(X(Math.max(f0, data.dataMax)), T, L + pw - X(Math.max(f0, data.dataMax)), ph); g.globalAlpha = 1; g.fillStyle = muted; }
    if (data.xo && data.xo > f0 && 0.8 * data.xo < f1) { g.fillStyle = rule; g.globalAlpha = 0.25; g.fillRect(X(0.8 * data.xo), T, X(data.xo) - X(0.8 * data.xo), ph); g.globalAlpha = 1; g.fillStyle = muted; }
    g.textAlign = 'left'; g.fillText('Hz', L + pw - 14, T + ph + 5);
    if (v.mode !== 'dip' && v.mode !== 'ripple' && r && r.freqs[v.fk] >= f0 && r.freqs[v.fk] <= f1) { const x = X(r.freqs[v.fk]); g.strokeStyle = ink; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.setLineDash([]); }
    [...s].reverse().forEach((x) => {
      g.strokeStyle = x.color; g.lineWidth = x.width; g.setLineDash(x.dash || []); g.beginPath(); let on = false;
      for (let k = 0; k < fr.length; k++) { if (fr[k] < f0 || fr[k] > f1 || !isFinite(x.v[k])) { on = false; continue; } const px = X(fr[k]), py = Math.max(T, Math.min(T + ph, Y(x.v[k]))); if (on) g.lineTo(px, py); else g.moveTo(px, py); on = true; }
      g.stroke(); g.setLineDash([]);
    });
    const fh = hoverX != null ? f0 * Math.pow(f1 / f0, (hoverX - L) / pw) : 0;
    if (hoverX != null && hoverX >= L && hoverX <= L + pw && fh >= fr[0] * 0.99 && fh <= data.dataMax * 1.01) {
      const f = fh, k = kOf(fr, f), x = X(fr[k]);
      g.strokeStyle = muted; g.lineWidth = 1; g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke();
      s.forEach((q) => { if (!isFinite(q.v[k])) return; g.fillStyle = q.color; g.beginPath(); g.arc(x, Y(q.v[k]), 3.5, 0, 7); g.fill(); g.strokeStyle = panel; g.lineWidth = 2; g.stroke(); });
      tip = { x: Math.min(W - 160, x + 10), f: fr[k], rows: s.filter((q) => isFinite(q.v[k])).map((q) => ({ name: q.name, c: q.color, v: q.v[k] })) };
    } else tip = null;
    geom = { L, pw, f0, f1 };
  }
  let tip = $state<{ x: number; f: number; rows: { name: string; c: string; v: number }[] } | null>(null);
  let geom: { L: number; pw: number; f0: number; f1: number } | null = null;
  function click(e: MouseEvent) {
    if (!geom || !r) return; const rc = canvas!.getBoundingClientRect(), x = e.clientX - rc.left;
    if (x < geom.L || x > geom.L + geom.pw) return;
    app.view.fk = kOf(r.freqs, geom.f0 * Math.pow(geom.f1 / geom.f0, (x - geom.L) / geom.pw));
  }
</script>

<div class="head">
  <p class="ttl">{title} · Kanal {r?.channel}</p>
  <select aria-label="Hörplatz wählen" value={app.sel.kind === 'probe' ? app.sel.id : ''} onchange={(e) => { const id = (e.target as HTMLSelectElement).value; if (id) app.sel = { kind: 'probe', id }; }}>
    <option value="">Punkt auf einer Ebene</option>
    {#each listeners as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
  </select>
  <button class="small ghost" onclick={() => (open = !open)} aria-expanded={open}>{open ? 'Ausblenden' : 'Frequenzgang'}</button>
</div>
{#if open && data}
  <div class="plot" bind:clientWidth={wrapW}>
    <canvas bind:this={canvas} aria-label="Frequenzgang am gewählten Punkt. Klick wählt die Frequenz der Karte." onpointermove={(e) => { hoverX = e.clientX - canvas!.getBoundingClientRect().left; }} onpointerleave={() => (hoverX = null)} onclick={click}></canvas>
    {#if tip}<div class="tip" style:left={tip.x + 'px'}><b>{fmtHz(tip.f)}</b>{#each tip.rows as row (row.name)}<span style:--c={row.c}>{row.name}: {fmtDb(row.v)} dB</span>{/each}</div>{/if}
  </div>
  <div class="range" role="group" aria-label="Frequenzbereich der Anzeige">
    <span class="lbl">Bereich</span>
    <label for="cf0">von</label><input id="cf0" type="number" min={FMIN} max={FMAX} step="1" value={app.view.cf0} onchange={(e) => setRange(Number((e.target as HTMLInputElement).value), app.view.cf1)} />
    <label for="cf1">bis</label><input id="cf1" type="number" min={FMIN} max={FMAX} step="1" value={app.view.cf1} onchange={(e) => setRange(app.view.cf0, Number((e.target as HTMLInputElement).value))} />
    <span class="unit">Hz</span>
    <div class="seg">{#each PRESETS as [a, b, t] (t)}<button aria-pressed={app.view.cf0 === a && app.view.cf1 === b} onclick={() => setRange(a, b)} title={a + '–' + (b >= 1000 ? b / 1000 + ' k' : b) + 'Hz'}>{t}</button>{/each}</div>
  </div>
  <div class="legend">
    {#each data.s as q (q.name)}<span class="lg" class:dash={!!q.dash} style:color={q.color}><em>{q.name}</em></span>{/each}
    {#if measList.length > 1}
      <select aria-label="Messung wählen" bind:value={measId}><option value="auto">erste Messung</option>{#each measList as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select>
    {/if}
  </div>
  <p class="foot">Tiefster Einbruch {app.view.fa}–{app.view.fb} Hz: {fmtDb(data.dip.depth)} dB bei {fmtHz(data.dip.f)} · Glättung 1/{app.view.frac} Oktave · dB bezogen auf dieselbe Quelle im Freifeld in 1 m{data.xo ? ' · ab ' + Math.round(0.8 * data.xo) + '–' + data.xo + ' Hz Strahlenmodell (Spiegelquellen und Strahlen)' : ''}{measList.length ? ' · Messung gleich geglättet und auf 150–450 Hz angelegt' : ''}</p>
{/if}

<style>
  .head { display: flex; gap: 8px; align-items: center; padding: 8px 10px; }
  .ttl { margin: 0; flex: 1; min-width: 0; font: 600 15px/1.15 var(--font-display); letter-spacing: .03em; }
  .head select { width: auto; max-width: 40%; padding: 4px 5px; font-size: 12.5px; }
  .plot { position: relative; height: 210px; margin: 0 10px; }
  .plot canvas { width: 100%; height: 100%; display: block; cursor: crosshair; }
  .tip { position: absolute; top: 10px; pointer-events: none; background: var(--panel); border: 1px solid var(--rule); padding: 5px 8px; font-size: 12px; display: flex; flex-direction: column; gap: 2px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tip span::before { content: ""; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--c); margin-right: 6px; }
  .range { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; padding: 6px 10px 0; font-size: 12.5px; }
  .range input { width: 74px; padding: 3px 5px; font-size: 12.5px; }
  .range .unit { color: var(--muted); margin-right: 4px; }
  .range .seg { flex: 1 1 200px; }
  .range .seg button { padding: 4px 2px; font-size: 12px; }
  .legend { display: flex; flex-wrap: wrap; gap: 3px 14px; font-size: 12px; padding: 4px 10px 0; align-items: center; }
  .legend select { width: auto; padding: 2px 4px; font-size: 12px; }
  .lg::before { content: ""; display: inline-block; width: 18px; border-top: 2px solid currentColor; vertical-align: middle; margin-right: 6px; }
  .lg.dash::before { border-top-style: dashed; }
  .lg em { font-style: normal; color: var(--muted); }
  .foot { margin: 0; padding: 4px 10px 9px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  @media (max-width: 760px) { .plot { height: 140px; } }
</style>
