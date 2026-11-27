<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { Viewport, type Colorbar } from '../lib/view/viewport';
  import { makeLuts, type Luts } from '../lib/sim/analysis';
  import type { Vec3 } from '../lib/types';
  import Chart from './Chart.svelte';
  import Echo from './Echo.svelte';
  import { hf } from '../lib/hf/state.svelte';

  let host: HTMLDivElement;
  let vp: Viewport | null = $state.raw(null);
  let dark = $state(false);
  let luts: Luts = makeLuts(false);
  let bar = $state<Colorbar | null>(null);
  let barCanvas: HTMLCanvasElement | undefined = $state();
  let phase = 0;
  let labels = $state(true);
  let chartOpen = $state(true);

  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    dark = cs.getPropertyValue('color-scheme').trim() === 'dark';
    luts = makeLuts(dark);
    vp?.setTheme(dark, cs.getPropertyValue('--stage').trim() || '#dfe3de');
  }

  onMount(() => {
    vp = new Viewport(host, {
      element: (id, mods) => {
        const e = id ? app.project?.elements.find((x) => x.id === id) : null;
        if (mods.group && e) app.selectGroup(e.group, mods.additive); else app.select(id, mods.additive);
        if (e?.kind === 'listener' && !mods.group) app.sel = { kind: 'probe', id: e.id };
      },
      plane: (plane, c, world) => { app.sel = { kind: 'plane', plane, c, world }; },
      moved: (_ids, delta) => app.moveSelection(delta)
    });
    readTheme();
    const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', readTheme);
    const mo = new MutationObserver(readTheme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (matchMedia('(max-width: 760px)').matches) chartOpen = false;
    let last = performance.now(), acc = 0, raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const r = app.result, v = app.view;
      if (r && v.mode === 'wave') { phase += dt * 2 * Math.PI * 0.6; paint(); }
      if (r && v.mode === 'impulse' && v.play) { acc += dt; if (acc > 1 / 40) { acc = 0; if (v.time >= r.nFr - 1) v.play = false; else v.time += 1; } }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); mq.removeEventListener('change', readTheme); mo.disconnect(); vp?.dispose(); };
  });

  // Raum neu aufbauen, wenn sich Elemente, Materialien oder die Ansichtsoptionen ändern
  $effect(() => {
    const _rev = app.revision, ghost = app.view.ghost, lab = labels, d = dark; void _rev; void d;
    if (vp && app.project) vp.setProject($state.snapshot(app.project) as never, new Map(app.materials.map((m) => [m.id, $state.snapshot(m) as never])), ghost, lab);
  });
  $effect(() => { vp?.setSelected([...app.selection]); });
  $effect(() => { vp?.setShowModel(app.view.showModel); });
  $effect(() => { const p = hf.paths, d = dark; void d; vp?.setPaths(p); });

  function paint() {
    if (!vp) return;
    const v = app.view;
    bar = vp.paint(app.result, app.ref, { ...v }, luts, phase);
  }
  $effect(() => {
    const v = app.view; void [v.mode, v.fk, v.frac, v.fa, v.fb, v.time, v.impBand, v.disp, v.thr, v.showH, v.showX, v.showZ, app.result, app.ref, dark, vp];
    paint();
  });
  // Markierung des gewählten Punkts
  $effect(() => {
    if (!vp) return;
    const s = app.sel;
    if (s.kind === 'plane') vp.markSelection(s.world, s.plane);
    else { const e = app.project?.elements.find((x) => x.id === s.id); vp.markSelection(e ? (e.at as Vec3) : null, 'p'); }
  });
  // Farbskala zeichnen
  $effect(() => {
    if (!barCanvas || !bar) return;
    const L = luts[bar.lut], g = barCanvas.getContext('2d')!; barCanvas.width = 256; barCanvas.height = 1;
    const img = g.createImageData(256, 1);
    for (let i = 0; i < 256; i++) { img.data[i * 4] = L[i * 3]; img.data[i * 4 + 1] = L[i * 3 + 1]; img.data[i * 4 + 2] = L[i * 3 + 2]; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
  });
</script>

<div class="vp" bind:this={host}></div>

{#if bar}
  <div class="bar" aria-live="polite">
    <p>{bar.label}</p>
    <canvas bind:this={barCanvas} width="256" height="1" aria-hidden="true"></canvas>
    <div class="ticks">{#each bar.ticks as t, i (i)}<span>{t}</span>{/each}</div>
  </div>
{:else if app.project}
  <div class="bar hint"><p>{app.running ? 'Rechnung läuft …' : 'Noch keine Rechnung. Rechts „Berechnen“ startet die Wellensimulation für den gewählten Kanal.'}</p></div>
{/if}

<div class="views" role="group" aria-label="Kamera">
  {#each [['iso', 'Schräg'], ['top', 'Oben'], ['side', 'Seite'], ['front', 'Von hinten'], ['seat', 'Hörplatz']] as [k, t] (k)}<button class="small" onclick={() => vp?.view(k)}>{t}</button>{/each}
  <label class="lab"><input type="checkbox" bind:checked={labels} /> Beschriftung</label>
</div>

{#if app.result}
  <div class="chartbox" class:min={!chartOpen}>
    {#if chartOpen && (hf.result || hf.running)}
      <div class="rtabs" role="tablist" aria-label="Auswertung am Hörplatz">
        {#each [['fr', 'Frequenzgang'], ['etc', 'Reflexionen'], ['rt', 'Nachhall']] as [k, t] (k)}<button role="tab" aria-selected={hf.tab === k} onclick={() => (hf.tab = k as typeof hf.tab)}>{t}</button>{/each}
      </div>
    {/if}
    {#if hf.tab === 'fr' || !chartOpen}<Chart bind:open={chartOpen} />{:else}<Echo bind:open={chartOpen} kind={hf.tab} />{/if}
  </div>
{/if}

<style>
  .vp { position: absolute; inset: 0; }
  .vp :global(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
  .bar { position: absolute; left: 12px; top: 12px; width: min(330px, calc(100% - 24px)); background: var(--panel); border: 1px solid var(--rule); padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; pointer-events: none; }
  .bar p { margin: 0; font-size: 12px; }
  .bar.hint p { color: var(--muted); }
  .bar canvas { width: 100%; height: 10px; }
  .ticks { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .views { position: absolute; left: 12px; bottom: 12px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; background: var(--panel); border: 1px solid var(--rule); padding: 5px; max-width: calc(100% - 24px); }
  .views button { border-color: var(--rule); }
  .lab { display: flex; gap: 6px; align-items: center; font-size: 12.5px; padding: 0 4px; }
  .chartbox { position: absolute; right: 12px; bottom: 12px; width: min(520px, calc(100% - 24px)); background: var(--panel); border: 1px solid var(--rule); }
  .rtabs { display: grid; grid-template-columns: repeat(3, 1fr); border-bottom: 1px solid var(--rule); }
  .rtabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 8px 4px 6px; font-size: 13px; color: var(--muted); }
  .rtabs button[aria-selected="true"] { color: var(--ink); border-bottom-color: var(--accent); }
  @media (max-width: 1300px) { .chartbox { bottom: 58px; } }
  @media (max-width: 760px) { .chartbox { left: 8px; right: 8px; width: auto; bottom: 52px; } .bar { left: 8px; top: 8px; width: calc(100% - 16px); } }
</style>
