<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { hf } from '../lib/hf/state.svelte';
  import { BAND_LABEL } from '../lib/hf/absorption';
  import { diffuseCurve, midValue, reflections, strongest } from '../lib/hf/report';
  import { fmtDb } from '../lib/sim/analysis';

  let { open = $bindable(true), kind }: { open?: boolean; kind: 'etc' | 'rt' } = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  let wrapW = $state(0);
  const TMAX = 0.08, TOP = 8;

  const listeners = $derived(app.project?.elements.filter((e) => e.kind === 'listener' && e.enabled) || []);
  const probeId = $derived(app.sel.kind === 'probe' ? app.sel.id : '');
  const hr = $derived(hf.matching(app.result?.channel));
  const l = $derived(hr ? hr.listeners.find((x) => x.id === probeId) ?? null : null);
  const name = $derived(listeners.find((x) => x.id === probeId)?.name || 'Hörplatz');
  const refl = $derived(l && hr ? reflections(l, hr.names, hf.band, TMAX, hr.sources) : null);
  const top = $derived(refl ? strongest(refl.list.filter((r) => r.db > -40), TOP) : []);
  const ms = (t: number) => (t * 1000).toFixed(1).replace('.', ',');
  const sec = (t: number) => (isFinite(t) ? t.toFixed(2).replace('.', ',') : '–');
  const bandName = (b: number) => (b < 0 ? 'Mittel 500 Hz–4 kHz' : BAND_LABEL[b].replace('k', ' kHz').replace(/^(\d+)$/, '$1 Hz'));

  // Pfade der stärksten Reflexionen in der 3D-Ansicht
  $effect(() => {
    const show = kind === 'etc' && open && hf.showPaths;
    hf.paths = show ? top.map((r, i) => ({ pts: r.pts!, order: r.order, n: i + 1 })).filter((r) => r.pts) : [];
    return () => { hf.paths = []; };
  });

  $effect(() => { void [refl, wrapW, canvas, open, kind]; draw(); });
  function draw() {
    if (!canvas || !refl || !l || !hr || kind !== 'etc') return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H) return;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const g = canvas.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const cs = getComputedStyle(document.documentElement), ink = cs.getPropertyValue('--ink').trim(), muted = cs.getPropertyValue('--muted').trim(), rule = cs.getPropertyValue('--rule').trim();
    const accent = cs.getPropertyValue('--accent').trim(), src = cs.getPropertyValue('--source').trim();
    const lo = -45, hi = 3, L = 36, R = 10, T = 14, B = 22, pw = W - L - R, ph = H - T - B;
    const X = (t: number) => L + t / TMAX * pw, Y = (d: number) => T + (hi - Math.max(lo, Math.min(hi, d))) / (hi - lo) * ph;
    g.font = '11px "IBM Plex Sans", sans-serif'; g.lineWidth = 1;
    g.strokeStyle = rule; g.fillStyle = muted; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let d = 0; d >= lo; d -= 10) { const y = Math.round(Y(d)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke(); g.fillText(String(d).replace('-', '−'), L - 5, y); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let t = 0; t <= TMAX * 1000 + 0.1; t += 10) { const x = Math.round(X(t / 1000)) + 0.5; g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.fillText(String(t), x, T + ph + 5); }
    g.textAlign = 'left'; g.fillText('ms', L + pw - 16, T + ph + 5);
    // später, gestreuter Anteil der Strahlen (je Millisekunde)
    const dE = refl.direct ? refl.direct.e : 1, dc = diffuseCurve(l, hr.nBins, hf.band, dE, TMAX, hr.binDt);
    g.fillStyle = muted; g.globalAlpha = 0.25; g.beginPath(); g.moveTo(X(0), Y(lo));
    for (let i = 0; i < dc.length; i++) { const y = isFinite(dc[i]) ? Y(dc[i]) : Y(lo); g.lineTo(X(i * hr.binDt), y); g.lineTo(X((i + 1) * hr.binDt), y); }
    g.lineTo(X(TMAX), Y(lo)); g.closePath(); g.fill(); g.globalAlpha = 1;
    // Direktschall und Spiegelquellen
    const all = refl.direct ? [refl.direct, ...refl.list] : refl.list;
    for (const r of all) {
      g.strokeStyle = r.order === 0 ? ink : r.order === 1 ? src : accent; g.lineWidth = r.order === 0 ? 2 : 1.3; g.globalAlpha = r.order <= 1 ? 1 : 0.75;
      const x = Math.round(X(r.t)) + 0.5; g.beginPath(); g.moveTo(x, Y(lo)); g.lineTo(x, Y(r.db)); g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.font = '600 11px "IBM Plex Sans", sans-serif';
    top.forEach((r, i) => g.fillText(String(i + 1), X(r.t), Y(r.db) - 2));
  }
</script>

<div class="head">
  <p class="ttl">{name} · {kind === 'etc' ? 'Reflexionen' : 'Nachhall'} · Kanal {app.result?.channel}</p>
  <select aria-label="Hörplatz wählen" value={probeId} onchange={(e) => { const id = (e.target as HTMLSelectElement).value; if (id) app.sel = { kind: 'probe', id }; }}>
    {#if !probeId}<option value="">Hörplatz wählen</option>{/if}
    {#each listeners as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
  </select>
  <button class="small ghost" onclick={() => (open = !open)} aria-expanded={open}>{open ? 'Ausblenden' : 'Auswertung'}</button>
</div>
{#if open}
  {#if !hr}
    <p class="foot">{hf.running ? hf.status : 'Noch keine Hochton-Rechnung für diesen Kanal. „Berechnen“ rechnet sie mit.'}</p>
  {:else if !l}
    <p class="foot">Für diese Auswertung einen Hörplatz wählen; Punkte auf den Schnittebenen rechnet nur die Wellensimulation.</p>
  {:else if kind === 'etc'}
    <div class="plot" bind:clientWidth={wrapW}>
      <canvas bind:this={canvas} aria-label="Energie-Zeit-Kurve der ersten 80 ms am Hörplatz, Pegel relativ zum Direktschall"></canvas>
    </div>
    <div class="legend">
      <span class="lg" style:color="var(--ink)"><em>Direktschall</em></span>
      <span class="lg" style:color="var(--source)"><em>1. Ordnung</em></span>
      <span class="lg" style:color="var(--accent)"><em>höhere Ordnung</em></span>
      <span class="lg area"><em>gestreut (Strahlen)</em></span>
      <select aria-label="Frequenzband" bind:value={hf.band}><option value={-1}>Mittel 500 Hz–4 kHz</option>{#each BAND_LABEL as b, i (b)}<option value={i}>{bandName(i)}</option>{/each}</select>
      <label class="chk"><input type="checkbox" bind:checked={hf.showPaths} /> im Raum zeigen</label>
    </div>
    {#if top.length}
      <ol class="refl">
        {#each top as r, i (i)}<li><b>{i + 1}</b><span class="v">{ms(r.t)} ms</span><span class="v">{fmtDb(r.db)} dB</span><span class="s">{r.label}{r.more ? ' (+' + r.more + ' gleichzeitig)' : ''}</span></li>{/each}
      </ol>
    {/if}
    <p class="foot">{bandName(hf.band)} · Zeit nach dem Direktschall · Spiegelquellen bis {hr.stats.order}. Ordnung, späterer Anteil aus Strahlen mit Streuung{l.inside ? ' · Hörplatz liegt in „' + l.inside + '“' : ''}</p>
  {:else}
    <table class="rt">
      <thead><tr><th scope="col">Band</th>{#each BAND_LABEL as b (b)}<th scope="col">{b}</th>{/each}</tr></thead>
      <tbody>
        <tr><th scope="row">T30</th>{#each l.t30 as v, i (i)}<td>{sec(v)}</td>{/each}</tr>
        <tr><th scope="row">T20</th>{#each l.t20 as v, i (i)}<td>{sec(v)}</td>{/each}</tr>
        <tr><th scope="row">EDT</th>{#each l.edt as v, i (i)}<td>{sec(v)}</td>{/each}</tr>
      </tbody>
    </table>
    <p class="foot">Nachhallzeiten in s je Oktave aus der Rückwärtsintegration (Schroeder) der Energie-Impulsantwort. T30 bei 500 Hz–1 kHz: {sec(midValue(l.t30))} s · EDT: {sec(midValue(l.edt))} s. Unter rund 250 Hz gilt die Wellensimulation; das Strahlenmodell kennt dort keine Raummoden.{l.inside ? ' Hörplatz liegt in „' + l.inside + '“.' : ''}</p>
  {/if}
{/if}

<style>
  .head { display: flex; gap: 8px; align-items: center; padding: 8px 10px; }
  .ttl { margin: 0; flex: 1; min-width: 0; font: 600 15px/1.15 var(--font-display); letter-spacing: .03em; }
  .head select { width: auto; max-width: 40%; padding: 4px 5px; font-size: 12.5px; }
  .plot { position: relative; height: 180px; margin: 0 10px; }
  .plot canvas { width: 100%; height: 100%; display: block; }
  .legend { display: flex; flex-wrap: wrap; gap: 3px 14px; font-size: 12px; padding: 4px 10px 0; align-items: center; }
  .legend select { width: auto; padding: 2px 4px; font-size: 12px; }
  .lg::before { content: ""; display: inline-block; width: 2px; height: 11px; background: currentColor; vertical-align: middle; margin-right: 6px; }
  .lg.area::before { width: 14px; background: var(--muted); opacity: .35; }
  .lg em { font-style: normal; color: var(--muted); }
  .chk { display: flex; gap: 6px; align-items: center; color: var(--muted); }
  .refl { list-style: none; margin: 6px 10px 0; padding: 0; font-size: 12.5px; font-variant-numeric: tabular-nums; max-height: 150px; overflow-y: auto; }
  .refl li { display: grid; grid-template-columns: 18px 58px 64px minmax(0, 1fr); gap: 6px; padding: 3px 0; border-bottom: 1px solid var(--rule); }
  .refl .v { text-align: right; white-space: nowrap; }
  .refl .s { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rt { width: calc(100% - 20px); margin: 0 10px; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .rt th, .rt td { padding: 4px 3px; border-bottom: 1px solid var(--rule); text-align: right; }
  .rt th[scope="row"], .rt thead th:first-child { text-align: left; font: 600 12px/1.2 var(--font-display); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .rt thead th { font-weight: 600; color: var(--muted); }
  .foot { margin: 0; padding: 4px 10px 9px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  @media (max-width: 760px) { .plot { height: 130px; } .refl { max-height: 100px; } }
</style>
