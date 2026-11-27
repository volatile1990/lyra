<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { CATALOG } from '../lib/catalog';
  import type { RoomElement } from '../lib/types';
  import Properties from './Properties.svelte';

  let filter = $state('');
  let closed = $state<Record<string, boolean>>({});

  const groups = $derived.by(() => {
    const p = app.project; if (!p) return [];
    const q = filter.trim().toLowerCase();
    const map = new Map<string, { el: RoomElement; index: number }[]>();
    p.elements.forEach((el, index) => {
      if (q && !(el.name.toLowerCase().includes(q) || el.group.toLowerCase().includes(q))) return;
      const g = el.group || 'Ohne Gruppe'; if (!map.has(g)) map.set(g, []); map.get(g)!.push({ el, index });
    });
    return [...map.entries()].map(([name, items]) => ({ name, items, on: items.filter((i) => i.el.enabled).length }));
  });

  const swatch = (el: RoomElement) => (el.kind === 'listener' ? 'var(--accent)' : app.materialMap.get(el.material)?.color || '#888');
  const kindIcon = (el: RoomElement) => (el.kind === 'source' ? 'Quelle' : el.kind === 'listener' ? 'Hörplatz' : '');
  const cm = (v: number) => Math.round(v * 1000) / 10;

  function setRoom(key: 'width' | 'length' | 'height', ev: Event) {
    const v = Number((ev.target as HTMLInputElement).value) / 100;
    if (!(v > 0.5 && v < 30)) return;
    app.edit((p) => { p.room[key] = Math.round(v * 1000) / 1000; });
  }
  function add(ev: Event) {
    const s = ev.target as HTMLSelectElement; const i = Number(s.value); s.value = '';
    if (!isFinite(i) || !CATALOG[i]) return;
    app.add(CATALOG[i].make() as never);
  }
</script>

{#if app.project}
  {@const p = app.project}
  <details class="box">
    <summary>Raummaße {[p.room.width, p.room.length, p.room.height].map((v) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 })).join(' × ')} m</summary>
    <div class="dims">
      <label class="lbl" for="rw">Breite (x), cm</label><input id="rw" type="number" step="1" value={cm(p.room.width)} onchange={(e) => setRoom('width', e)} />
      <label class="lbl" for="rl">Länge (z), cm</label><input id="rl" type="number" step="1" value={cm(p.room.length)} onchange={(e) => setRoom('length', e)} />
      <label class="lbl" for="rh">Höhe (y), cm</label><input id="rh" type="number" step="1" value={cm(p.room.height)} onchange={(e) => setRoom('height', e)} />
      <p class="note span">Maße bis zu den schallharten Wänden. Alles, was davor steht, ist ein Element mit Material: Dämmung, Verkleidung, Freiraum.</p>
    </div>
  </details>

  <div class="toolbar">
    <select id="addEl" aria-label="Element hinzufügen" onchange={add}>
      <option value="">Element hinzufügen …</option>
      {#each CATALOG as c, i (c.label)}<option value={i}>{c.label} · {c.hint}</option>{/each}
    </select>
    <input id="filter" type="text" placeholder="Suchen" bind:value={filter} aria-label="Elemente filtern" />
  </div>

  <div class="list" role="tree" aria-label="Elemente des Raums">
    {#each groups as g (g.name)}
      <div class="grp">
        <div class="gh">
          <input type="checkbox" checked={g.on === g.items.length} indeterminate={g.on > 0 && g.on < g.items.length}
            aria-label={'Gruppe ' + g.name + ' ein- oder ausschalten'} onchange={(e) => app.setGroupEnabled(g.name, (e.target as HTMLInputElement).checked)} />
          <button class="gt" onclick={() => (closed[g.name] = !closed[g.name])} aria-expanded={!closed[g.name]}>{closed[g.name] ? '▸' : '▾'} {g.name}</button>
          <span class="cnt">{g.on}/{g.items.length}</span>
        </div>
        {#if !closed[g.name]}
          {#each g.items as { el } (el.id)}
            <div class="item" class:sel={el.id === app.selectedId} class:off={!el.enabled} role="treeitem" aria-selected={el.id === app.selectedId}>
              <input type="checkbox" checked={el.enabled} aria-label={el.name + ' aktiv'} onchange={(e) => app.update(el.id, { enabled: (e.target as HTMLInputElement).checked })} />
              <button class="it" onclick={() => (app.selectedId = el.id)}>
                <span class="sw" style:background={swatch(el)} class:round={el.kind === 'listener'}></span>
                <span class="nm">{el.name}</span>
                {#if kindIcon(el)}<span class="kind">{kindIcon(el)}</span>{/if}
              </button>
            </div>
          {/each}
        {/if}
      </div>
    {/each}
  </div>
  <p class="note">Elemente werden in dieser Reihenfolge in den Raum gesetzt: spätere überschreiben frühere. So schneidet „Freiraum“ Platz aus einer Dämmung.</p>

  {#if app.selected}<Properties el={app.selected} />{/if}
{/if}

<style>
  .dims { display: grid; grid-template-columns: 1fr 110px; gap: 6px 10px; align-items: center; }
  .dims .span { grid-column: 1 / -1; }
  .toolbar { display: grid; grid-template-columns: 1fr 120px; gap: 8px; }
  .list { border: 1px solid var(--rule); max-height: 42vh; overflow-y: auto; background: var(--field); }
  .grp + .grp { border-top: 1px solid var(--rule); }
  .gh { display: flex; align-items: center; gap: 6px; padding: 5px 8px; background: var(--panel); position: sticky; top: 0; z-index: 1; }
  .gt { border: 0; padding: 3px 2px; flex: 1; text-align: left; font-size: 13px; letter-spacing: .08em; }
  .cnt { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .item { display: flex; align-items: center; gap: 6px; padding: 0 8px 0 24px; }
  .item.sel { background: var(--hi); }
  .item.off .nm { color: var(--muted); text-decoration: line-through; }
  .it { border: 0; flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 5px 0; text-transform: none; letter-spacing: 0; font: 13.5px/1.3 var(--font-body); text-align: left; }
  .sw { width: 12px; height: 12px; flex: none; border: 1px solid rgba(0,0,0,.25); }
  .sw.round { border-radius: 50%; }
  .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kind { font-size: 11px; color: var(--source); border: 1px solid currentColor; padding: 0 4px; border-radius: 2px; }
</style>
