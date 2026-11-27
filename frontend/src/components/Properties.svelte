<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { FACE_LABEL, type Face, type RoomElement, type Vec3 } from '../lib/types';
  import { normGroup } from '../lib/app.svelte';

  let { el }: { el: RoomElement } = $props();

  const cm = (v: number) => Math.round(v * 1000) / 10;
  const groupsAll = $derived([...new Set(app.project?.elements.map((e) => e.group) || [])]);
  const mats = $derived(app.materials);
  const matsByKind = $derived([
    { label: 'Porös (Dämmung)', list: mats.filter((m) => m.kind === 'porous') },
    { label: 'Lochplatten', list: mats.filter((m) => m.kind === 'perforated') },
    { label: 'Schallhart', list: mats.filter((m) => m.kind === 'rigid') },
    { label: 'Luft', list: mats.filter((m) => m.kind === 'air') }
  ]);
  const curMat = $derived(el.kind !== 'listener' ? app.materialMap.get(el.material) : undefined);

  function num(ev: Event, scale = 100) { const v = Number((ev.target as HTMLInputElement).value); return isFinite(v) ? v / scale : null; }
  function setVec(key: 'at' | 'size', i: number, ev: Event) {
    const v = num(ev); if (v == null) return;
    if (key === 'size' && v <= 0) return;
    const cur = [...(el as { at: Vec3; size: Vec3 })[key]] as Vec3; cur[i] = Math.round(v * 1000) / 1000;
    app.update(el.id, { [key]: cur } as Partial<RoomElement>);
  }
  function setList(key: 'drivers' | 'channels', ev: Event) {
    const raw = (ev.target as HTMLInputElement).value.split(/[,;\s]+/).filter(Boolean);
    const v = key === 'drivers' ? raw.map(Number).filter((x) => isFinite(x)).map((x) => Math.round(x * 10) / 1000) : raw.map((s) => s.toUpperCase());
    app.update(el.id, { [key]: v } as Partial<RoomElement>);
  }
  const axes = ['x', 'y', 'z'];
  const sizeNames = ['Breite (x)', 'Höhe (y)', 'Tiefe (z)'];
  const posNames = ['von links (x)', 'über Boden (y)', 'ab Front (z)'];
</script>

<section class="props" aria-label="Eigenschaften">
  <div class="head">
    <p class="sub">{el.kind === 'source' ? 'Lautsprecher' : el.kind === 'listener' ? 'Hörplatz' : 'Element'}</p>
    <div class="tools">
      <button class="icon" title="Nach oben (früher setzen)" aria-label="Nach oben" onclick={() => app.move(el.id, -1)}>↑</button>
      <button class="icon" title="Nach unten (später setzen)" aria-label="Nach unten" onclick={() => app.move(el.id, 1)}>↓</button>
      {#if app.inGroup(el.group).length > 1}<button class="small ghost" title="Alle Elemente dieser Baugruppe auswählen" onclick={() => app.selectGroup(el.group)}>Baugruppe</button>{/if}
      <button class="small ghost" onclick={() => app.duplicate(el.id)}>Kopie</button>
      <button class="small ghost" onclick={() => app.duplicate(el.id, true)}>Spiegeln</button>
      <button class="small danger" onclick={() => app.remove(el.id)}>Entfernen</button>
    </div>
  </div>

  <label class="lbl" for="pName">Name</label>
  <input id="pName" type="text" value={el.name} onchange={(e) => app.update(el.id, { name: (e.target as HTMLInputElement).value })} />
  <div class="two">
    <div class="row"><label class="lbl" for="pGroup">Gruppe</label>
      <input id="pGroup" type="text" list="groupList" value={el.group} onchange={(e) => app.update(el.id, { group: normGroup((e.target as HTMLInputElement).value) || 'Ohne Gruppe' })} />
      <datalist id="groupList">{#each groupsAll as g (g)}<option value={g}></option>{/each}</datalist></div>
    <label class="chk"><input type="checkbox" checked={el.enabled} onchange={(e) => app.update(el.id, { enabled: (e.target as HTMLInputElement).checked })} /> aktiv</label>
  </div>

  {#if el.kind !== 'listener'}
    <label class="lbl" for="pMat">Material</label>
    <select id="pMat" value={el.material} onchange={(e) => app.update(el.id, { material: (e.target as HTMLSelectElement).value })}>
      {#each matsByKind as g (g.label)}{#if g.list.length}<optgroup label={g.label}>{#each g.list as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</optgroup>{/if}{/each}
    </select>
    {#if curMat}<p class="note">{curMat.kind === 'porous' ? 'Strömungswiderstand ' + ((curMat.sigma || 0) / 1000).toLocaleString('de-DE') + ' kPa·s/m². ' : curMat.kind === 'perforated' ? Math.round((curMat.open || 0) * 100) + ' % offen, Löcher ' + Math.round((curMat.hole || 0) * 1000) + ' mm, Plattenstärke = kleinste Abmessung. ' : ''}{curMat.note || ''}</p>{/if}
  {/if}

  <p class="lbl">{el.kind === 'listener' ? 'Position, cm' : 'Ecke vorn links unten, cm'}</p>
  <div class="grid3">
    {#each axes as a, i (a)}
      <label for={'pAt' + i}>{posNames[i]}</label>
      <input id={'pAt' + i} type="number" step="1" value={cm(el.at[i])} onchange={(e) => setVec('at', i, e)} />
    {/each}
  </div>
  {#if el.kind !== 'listener'}
    <p class="lbl">Abmessungen, cm</p>
    <div class="grid3">
      {#each axes as a, i (a)}
        <label for={'pSz' + i}>{sizeNames[i]}</label>
        <input id={'pSz' + i} type="number" step="1" min="0.5" value={cm(el.size[i])} onchange={(e) => setVec('size', i, e)} />
      {/each}
    </div>
  {/if}

  {#if el.kind === 'source'}
    <label class="lbl" for="pFace">Abstrahlrichtung</label>
    <select id="pFace" value={el.face} onchange={(e) => app.update(el.id, { face: (e.target as HTMLSelectElement).value as Face })}>
      {#each Object.entries(FACE_LABEL) as [k, t] (k)}<option value={k}>{t}</option>{/each}
    </select>
    <label class="lbl" for="pDrv">Tieftöner, Höhe über Boden in cm</label>
    <input id="pDrv" type="text" value={el.drivers.map((d) => cm(d)).join(', ')} placeholder="leer = Mitte der Schallwand" onchange={(e) => setList('drivers', e)} />
    <label class="lbl" for="pCh">Kanäle</label>
    <input id="pCh" type="text" value={el.channels.join(', ')} onchange={(e) => setList('channels', e)} />
    <p class="note">Gerechnet wird je Kanal. Mehrere Lautsprecher mit demselben Kanal spielen gemeinsam, z. B. alle Subwoofer eines DBA.</p>
    <div class="grid3">
      <label for="pGain">Pegel, linear</label><input id="pGain" type="number" step="0.1" min="0" value={el.gain} onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v >= 0) app.update(el.id, { gain: v }); }} />
      <label for="pDel">Verzögerung, ms</label><input id="pDel" type="number" step="0.1" value={el.delay} onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (isFinite(v)) app.update(el.id, { delay: v }); }} />
      <label class="chk wide"><input type="checkbox" checked={el.polarity < 0} onchange={(e) => app.update(el.id, { polarity: (e.target as HTMLInputElement).checked ? -1 : 1 })} /> Polarität umgekehrt</label>
    </div>
  {/if}
</section>

<style>
  .props { display: flex; flex-direction: column; gap: 6px; border-top: 2px solid var(--accent); padding-top: 10px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .tools { display: flex; gap: 4px; flex-wrap: wrap; }
  .danger { border-color: var(--danger); color: var(--danger); }
  .two { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: end; }
  .chk { display: flex; gap: 6px; align-items: center; font-size: 13.5px; padding-bottom: 6px; }
  .grid3 { display: grid; grid-template-columns: 1fr 96px; gap: 4px 10px; align-items: center; font-size: 13px; }
  .grid3 .wide { grid-column: 1 / -1; }
  p.lbl { margin: 6px 0 0; }
</style>
