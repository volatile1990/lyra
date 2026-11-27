<script lang="ts">
  import { app } from '../lib/app.svelte';
  import type { Vec3 } from '../lib/types';

  const els = $derived(app.selectedMany);
  const group = $derived(app.commonGroup());
  const isWholeGroup = $derived(!!group && app.inGroup(group).length === els.length);
  // Begrenzungsquader der Auswahl
  const box = $derived.by(() => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const e of els) { const s = e.kind === 'listener' ? [0, 0, 0] : e.size; for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], e.at[i]); hi[i] = Math.max(hi[i], e.at[i] + s[i]); } }
    return { lo, size: hi.map((v, i) => v - lo[i]) };
  });
  const cm = (v: number) => Math.round(v * 1000) / 10;
  const names = ['von links (x)', 'über Boden (y)', 'ab Front (z)'];
  let step = $state(10);

  function setPos(i: number, ev: Event) {
    const v = Number((ev.target as HTMLInputElement).value) / 100; if (!isFinite(v)) return;
    const d: Vec3 = [0, 0, 0]; d[i] = v - box.lo[i]; app.moveSelection(d);
  }
  function nudge(i: number, sign: number) { const d: Vec3 = [0, 0, 0]; d[i] = sign * step / 100; app.moveSelection(d); }
  const blocks = $derived(els.filter((e) => e.kind === 'block'));
  let newGroup = $state('');
  $effect(() => { newGroup = group; });
</script>

<section class="props" aria-label="Auswahl bearbeiten">
  <div class="head">
    <p class="sub">{isWholeGroup ? 'Baugruppe' : 'Auswahl'} · {els.length} Elemente</p>
    <div class="tools">
      <button class="small ghost" onclick={() => app.duplicateSelection()}>Kopie</button>
      <button class="small ghost" onclick={() => app.duplicateSelection(true)}>Spiegeln</button>
      <button class="small danger" onclick={() => app.removeSelection()}>Entfernen</button>
    </div>
  </div>
  {#if group}<p class="note">{isWholeGroup ? 'Alle Elemente von „' + group + '“.' : 'Gemeinsame Gruppe: ' + group}</p>{/if}

  <p class="lbl">Position der Auswahl, Ecke vorn links unten, cm</p>
  <div class="grid">
    {#each [0, 1, 2] as i (i)}
      <label for={'sAt' + i}>{names[i]}</label>
      <input id={'sAt' + i} type="number" step="1" value={cm(box.lo[i])} onchange={(e) => setPos(i, e)} />
      <span class="nud"><button class="icon" aria-label={'Um ' + step + ' cm verringern'} onclick={() => nudge(i, -1)}>−</button><button class="icon" aria-label={'Um ' + step + ' cm vergrößern'} onclick={() => nudge(i, 1)}>+</button></span>
    {/each}
  </div>
  <div class="row"><label for="sStep">Schrittweite <output>{step} cm</output></label><input id="sStep" type="range" min="1" max="50" step="1" bind:value={step} /></div>
  <p class="note">Außenmaß {box.size.map((v) => cm(v).toLocaleString('de-DE')).join(' × ')} cm. In der 3D-Ansicht verschiebt der Griff in der Mitte die ganze Auswahl.</p>

  <label class="lbl" for="sGroup">Baugruppe (Pfad mit „/“, z. B. Reihe 1 / Sessel links)</label>
  <div class="inline">
    <input id="sGroup" type="text" bind:value={newGroup} />
    <button class="small ghost" disabled={!newGroup.trim() || newGroup.trim() === group} onclick={() => app.regroupSelection(newGroup)}>Zuordnen</button>
  </div>

  <div class="btns">
    <button class="small ghost" onclick={() => app.setSelection({ enabled: true })}>Alle aktiv</button>
    <button class="small ghost" onclick={() => app.setSelection({ enabled: false })}>Alle aus</button>
  </div>
  {#if blocks.length}
    <label class="lbl" for="sMat">Material für {blocks.length} Bauteile setzen</label>
    <select id="sMat" value="" onchange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) app.setSelection({ material: v }); (e.target as HTMLSelectElement).value = ''; }}>
      <option value="">unverändert</option>
      {#each app.materials as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
    </select>
  {/if}
</section>

<style>
  .props { display: flex; flex-direction: column; gap: 6px; border-top: 2px solid var(--accent); padding-top: 10px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .tools { display: flex; gap: 4px; flex-wrap: wrap; }
  .danger { border-color: var(--danger); color: var(--danger); }
  .grid { display: grid; grid-template-columns: 1fr 86px auto; gap: 4px 8px; align-items: center; font-size: 13px; }
  .nud { display: flex; gap: 3px; }
  .inline { display: flex; gap: 6px; }
  p.lbl { margin: 6px 0 0; }
</style>
