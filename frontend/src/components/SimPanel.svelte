<script lang="ts">
  import { app, type Mode } from '../lib/app.svelte';
  import { curveOf, dipOf, fmtDb, fmtHz, fmtM } from '../lib/sim/analysis';
  import { fMaxOf } from '../lib/sim/geometry';
  import { hf } from '../lib/hf/state.svelte';
  import { midValue } from '../lib/hf/report';

  const p = $derived(app.project!);
  const r = $derived(app.result);
  const v = app.view;
  const subs = $derived(app.channels.find((c) => c.id === p.sim.channel)?.count || 0);

  function setSim(fn: () => void) { app.edit(() => fn()); }
  const listeners = $derived(p.elements.filter((e) => e.kind === 'listener' && e.enabled));
  const table = $derived.by(() => {
    if (!r) return [];
    return listeners.map((l) => {
      const pr = r.probes.find((x) => x.id === l.id); if (!pr) return null;
      const d = dipOf(curveOf(r, pr.off, v.frac), r.freqs, v.fa, v.fb);
      const h = hf.listener(r.channel, l.id);
      return { id: l.id, name: l.name, depth: d.depth, f: d.f, t30: h ? midValue(h.t30) : NaN };
    }).filter(Boolean) as { id: string; name: string; depth: number; f: number; t30: number }[];
  });
  const fNow = $derived(r ? r.freqs[v.fk] : 0);
  const tNow = $derived(r ? Math.max(0, (v.time * r.frameDt - r.t0) * 1000) : 0);
  const thrText = $derived(v.mode === 'level' || v.mode === 'diff' ? 'ab ±' + (v.thr * 12).toFixed(1).replace('.', ',') + ' dB' : v.mode === 'dip' ? 'ab ' + (v.thr * 20).toFixed(1).replace('.', ',') + ' dB Einbruch' : v.mode === 'ripple' ? 'ab ' + (v.thr * 8).toFixed(1).replace('.', ',') + ' dB' : 'ab ' + Math.round(v.thr * 100) + ' % des Maximums');
  const modes: [Mode, string][] = [['level', 'Pegel bei einer Frequenz'], ['dip', 'Tiefster Einbruch im Band'], ['ripple', 'Welligkeit im Band'], ['wave', 'Stehende Welle (Animation)'], ['impulse', 'Impuls und Reflexionen'], ['diff', 'Änderung zum Vergleich']];
</script>

<section class="blk" aria-labelledby="calcH">
  <p class="sub" id="calcH">Berechnung</p>
  <label class="lbl" for="sCh">Kanal</label>
  <select id="sCh" value={p.sim.channel} onchange={(e) => setSim(() => (p.sim.channel = (e.target as HTMLSelectElement).value))}>
    {#each app.channels as c (c.id)}<option value={c.id}>{c.id} · {c.names[0]}{c.count > 1 ? ' + ' + (c.count - 1) + ' weitere' : ''}</option>{/each}
  </select>
  <div class="row"><span class="lbl">Raster</span>
    <div class="seg">{#each [[0.1, '10 cm'], [0.075, '7,5 cm'], [0.05, '5 cm']] as [d, t] (d)}<button aria-pressed={p.sim.dx === d} onclick={() => setSim(() => (p.sim.dx = d as number))}>{t}</button>{/each}</div>
    <span class="note">Wellensimulation gültig bis {fMaxOf(p.sim.dx)} Hz, darüber bis 20 kHz Spiegelquellen und Strahlen. 10 cm rechnet in wenigen Sekunden, 5 cm in rund 20 Sekunden.</span>
    {#if p.sim.dx > 0.05 && p.measurements.length}<span class="note warn">Für den Vergleich mit Messungen 5 cm wählen: Im groben Raster werden dünne Teile aufgedickt und Positionen gerundet.</span>{/if}
  </div>
  <div class="row"><span class="lbl">Schalldauer</span>
    <div class="seg">{#each [0.2, 0.3, 0.6, 1] as d (d)}<button aria-pressed={p.sim.duration === d} onclick={() => setSim(() => (p.sim.duration = d))}>{String(d).replace('.', ',')} s</button>{/each}</div>
    {#if subs > 2 && p.sim.duration < 0.6}<span class="note">Für Subwoofer 0,6 s oder mehr wählen, sonst ist die Auflösung im Bass zu grob.</span>{/if}
  </div>
  <details class="box">
    <summary>Schnittebenen</summary>
    <div>
      <div class="row"><label for="pY">Waagrecht in der Höhe <output>{fmtM(p.sim.planes.y)}</output></label>
        <input id="pY" type="range" min="0.1" max={p.room.height - 0.1} step="0.05" value={p.sim.planes.y} onchange={(e) => setSim(() => (p.sim.planes.y = +(e.target as HTMLInputElement).value))} /></div>
      <div class="row"><label for="pX">Längs bei x <output>{fmtM(p.sim.planes.x)}</output></label>
        <input id="pX" type="range" min="0.1" max={p.room.width - 0.1} step="0.05" value={p.sim.planes.x} onchange={(e) => setSim(() => (p.sim.planes.x = +(e.target as HTMLInputElement).value))} /></div>
      <div class="row"><label for="pZ">Quer bei z <output>{fmtM(p.sim.planes.z)}</output></label>
        <input id="pZ" type="range" min="0.1" max={p.room.length - 0.1} step="0.05" value={p.sim.planes.z} onchange={(e) => setSim(() => (p.sim.planes.z = +(e.target as HTMLInputElement).value))} /></div>
      <p class="note">Die Schnittebenen werden mitgerechnet. Nach einer Änderung neu berechnen.</p>
    </div>
  </details>
  <div class="btns">
    <button id="runBtn" class="primary" class:pending={app.dirtySim && !app.running} onclick={() => app.run()}>{app.running ? 'Abbrechen' : 'Berechnen'}</button>
    <button class="ghost" disabled={!r || app.running} onclick={() => app.keepAsReference()}>Als Vergleich merken</button>
  </div>
  {#if app.running}<div class="prog" role="progressbar" aria-label="Fortschritt" aria-valuenow={Math.round(app.progress * 100)}><div style:width={(app.progress * 100).toFixed(1) + '%'}></div></div>{/if}
  <p class="note" role="status">{app.status}{#if app.dirtySim && !app.running}{" "}Der Raum wurde seitdem geändert; die Ansicht zeigt noch den alten Stand.{/if}</p>
  {#if hf.status}<p class="note" role="status">{hf.status}</p>{/if}
  {#if app.ref}<p class="note">Vergleich: {app.ref.label}{app.refMatches() ? '' : ' (passt nicht zu dieser Rechnung: anderes Raster oder andere Schnittebenen)'}</p>{/if}
</section>

<section class="blk" aria-labelledby="viewH">
  <p class="sub" id="viewH">Darstellung</p>
  <label class="lbl" for="vMode">Karte</label>
  <select id="vMode" bind:value={v.mode}>{#each modes as [m, t] (m)}<option value={m} disabled={m === 'diff' && !app.refMatches()}>{t}</option>{/each}</select>
  {#if r && !(v.mode === 'dip' || v.mode === 'ripple') && !(v.mode === 'impulse' && !v.impBand)}
    <div class="row"><label for="vF">Frequenz <output>{fmtHz(fNow)}</output></label><input id="vF" type="range" min="0" max={r.freqs.length - 1} step="1" bind:value={v.fk} /></div>
  {/if}
  {#if v.mode === 'dip' || v.mode === 'ripple'}
    <div class="row"><label for="vFa">Band von <output>{v.fa} Hz</output></label><input id="vFa" type="range" min="30" max="480" step="5" bind:value={v.fa} oninput={() => { if (v.fa > v.fb - 20) v.fb = v.fa + 20; }} /></div>
    <div class="row"><label for="vFb">bis <output>{v.fb} Hz</output></label><input id="vFb" type="range" min="50" max="500" step="5" bind:value={v.fb} oninput={() => { if (v.fb < v.fa + 20) v.fa = v.fb - 20; }} /></div>
  {/if}
  {#if v.mode === 'impulse' && r}
    <div class="row"><label for="vT">Zeit nach dem Impuls <output>{tNow.toFixed(1).replace('.', ',')} ms</output></label><input id="vT" type="range" min="0" max={r.nFr - 1} step="1" bind:value={v.time} oninput={() => (v.play = false)} /></div>
    <div class="btns"><button class="ghost" onclick={() => { if (!v.play && v.time >= r.nFr - 1) v.time = 0; v.play = !v.play; }}>{v.play ? 'Anhalten' : 'Abspielen'}</button></div>
    <label class="chk"><input type="checkbox" bind:checked={v.impBand} /> nur das Band um die Frequenz</label>
  {/if}
  {#if v.mode !== 'wave' && v.mode !== 'impulse'}
    <div class="row"><span class="lbl">Glättung in Oktaven</span>
      <div class="seg">{#each [24, 12, 6, 3] as f (f)}<button aria-pressed={v.frac === f} onclick={() => (v.frac = f)}>1/{f}</button>{/each}</div></div>
  {/if}
  <div class="row"><span class="lbl">Im Raum zeigen</span>
    <div class="seg">{#each [[1, '3D-Feld'], [2, 'Ebenen'], [3, 'beides']] as [d, t] (d)}<button aria-pressed={v.disp === d} onclick={() => (v.disp = d as number)}>{t}</button>{/each}</div></div>
  {#if v.disp !== 2}
    <div class="row"><label for="vThr">3D-Feld zeigen <output>{thrText}</output></label><input id="vThr" type="range" min="0" max="0.9" step="0.05" bind:value={v.thr} /></div>
  {/if}
  <div class="checks">
    {#if v.disp !== 1}
      <label><input type="checkbox" bind:checked={v.showH} /> Ebene waagrecht</label>
      <label><input type="checkbox" bind:checked={v.showX} /> Ebene längs</label>
      <label><input type="checkbox" bind:checked={v.showZ} /> Ebene quer</label>
    {/if}
    <label><input type="checkbox" bind:checked={v.showModel} /> Raummodell</label>
    <label><input type="checkbox" bind:checked={v.ghost} /> Elemente durchsichtig</label>
  </div>
  {#if table.length}
    <p class="sub">Einbruch {v.fa}–{v.fb} Hz, Glättung 1/{v.frac}{table.some((t) => isFinite(t.t30)) ? ' · T30 500 Hz–1 kHz' : ''}</p>
    <table class="tbl">
      <tbody>{#each table as t (t.id)}<tr class:cur={app.sel.kind === 'probe' && app.sel.id === t.id}><td><button class="lnk" onclick={() => (app.sel = { kind: 'probe', id: t.id })}>{t.name}</button></td><td class="v">{fmtDb(t.depth)} dB</td><td class="v">{fmtHz(t.f)}</td>{#if isFinite(t.t30)}<td class="v" title="Nachhallzeit T30, Mittel 500 Hz–1 kHz">{t.t30.toFixed(2).replace('.', ',')} s</td>{/if}</tr>{/each}</tbody>
    </table>
  {/if}
</section>

<style>
  .blk { display: flex; flex-direction: column; gap: 8px; }
  .blk + .blk { border-top: 1px solid var(--rule); padding-top: 14px; }
  .warn { color: var(--warn); }
  .chk { display: flex; gap: 8px; align-items: center; font-size: 13.5px; }
  .tbl { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
  .tbl td { padding: 4px 0; border-bottom: 1px solid var(--rule); }
  .tbl td.v { text-align: right; white-space: nowrap; padding-left: 8px; }
  .tbl tr.cur td { background: var(--hi); }
  .lnk { border: 0; padding: 0; text-transform: none; letter-spacing: 0; font: 13px/1.3 var(--font-body); text-align: left; text-decoration: underline; text-decoration-color: var(--rule); }
</style>
