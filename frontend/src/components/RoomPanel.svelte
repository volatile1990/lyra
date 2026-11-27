<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { CATALOG } from '../lib/catalog';
  import type { RoomElement } from '../lib/types';
  import Properties from './Properties.svelte';
  import SelectionPanel from './SelectionPanel.svelte';

  let filter = $state('');
  let closed = $state<Record<string, boolean>>({});

  // Baum aus Gruppenpfaden wie „Reihe 1 / Sessel links“
  type Node = { name: string; path: string; children: Node[]; items: RoomElement[]; ids: string[]; on: number };
  const tree = $derived.by(() => {
    const p = app.project; if (!p) return [] as Node[];
    const q = filter.trim().toLowerCase();
    const root: Node = { name: '', path: '', children: [], items: [], ids: [], on: 0 };
    for (const el of p.elements) {
      if (q && !(el.name.toLowerCase().includes(q) || el.group.toLowerCase().includes(q))) continue;
      let node = root, path = '';
      for (const part of (el.group || 'Ohne Gruppe').split(' / ')) {
        path = path ? path + ' / ' + part : part;
        let c = node.children.find((x) => x.name === part);
        if (!c) { c = { name: part, path, children: [], items: [], ids: [], on: 0 }; node.children.push(c); }
        c.ids.push(el.id); if (el.enabled) c.on++;
        node = c;
      }
      node.items.push(el);
    }
    return root.children;
  });
  const selSet = $derived(new Set(app.selection));
  const groupSelected = (n: Node) => n.ids.length > 0 && n.ids.every((id) => selSet.has(id));

  const swatch = (el: RoomElement) => (el.kind === 'listener' ? 'var(--accent)' : app.materialMap.get(el.material)?.color || '#888');
  const kindIcon = (el: RoomElement) => (el.kind === 'source' ? 'Quelle' : el.kind === 'listener' ? 'Hörplatz' : '');
  const cm = (v: number) => Math.round(v * 1000) / 10;
  const mod = (e: MouseEvent) => e.ctrlKey || e.metaKey || e.shiftKey;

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

{#snippet node(n: Node, depth: number)}
  <div class="grp" style:--d={depth}>
    <div class="gh" class:gsel={groupSelected(n)}>
      <button class="tw" onclick={() => (closed[n.path] = !closed[n.path])} aria-expanded={!closed[n.path]} aria-label={(closed[n.path] ? 'Aufklappen: ' : 'Zuklappen: ') + n.name}>{closed[n.path] ? '▸' : '▾'}</button>
      <input type="checkbox" checked={n.on === n.ids.length} indeterminate={n.on > 0 && n.on < n.ids.length}
        aria-label={'Baugruppe ' + n.path + ' ein- oder ausschalten'} onchange={(e) => app.setGroupEnabled(n.path, (e.target as HTMLInputElement).checked)} />
      <button class="gt" title="Ganze Baugruppe auswählen" onclick={(e) => app.selectGroup(n.path, mod(e))}>{n.name}</button>
      <span class="cnt">{n.on}/{n.ids.length}</span>
    </div>
    {#if !closed[n.path]}
      {#each n.children as c (c.path)}{@render node(c, depth + 1)}{/each}
      {#each n.items as el (el.id)}
        <div class="item" class:sel={selSet.has(el.id)} class:off={!el.enabled} role="treeitem" aria-selected={selSet.has(el.id)} style:--d={depth + 1}>
          <input type="checkbox" checked={el.enabled} aria-label={el.name + ' aktiv'} onchange={(e) => app.update(el.id, { enabled: (e.target as HTMLInputElement).checked })} />
          <button class="it" onclick={(e) => app.select(el.id, mod(e))}>
            <span class="sw" style:background={swatch(el)} class:round={el.kind === 'listener'}></span>
            <span class="nm">{el.name}</span>
            {#if kindIcon(el)}<span class="kind">{kindIcon(el)}</span>{/if}
          </button>
        </div>
      {/each}
    {/if}
  </div>
{/snippet}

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

  <div class="list" role="tree" aria-label="Elemente des Raums" aria-multiselectable="true">
    {#each tree as n (n.path)}{@render node(n, 0)}{/each}
  </div>
  <p class="note">Klick auf einen Gruppennamen oder Doppelklick in der 3D-Ansicht wählt die ganze Baugruppe; mit Strg oder Umschalt ergänzt ein Klick die Auswahl. Spätere Elemente überschreiben frühere.</p>

  {#if app.selection.length > 1}<SelectionPanel />{:else if app.selected}<Properties el={app.selected} />{/if}
{/if}

<style>
  .dims { display: grid; grid-template-columns: 1fr 110px; gap: 6px 10px; align-items: center; }
  .dims .span { grid-column: 1 / -1; }
  .toolbar { display: grid; grid-template-columns: 1fr 120px; gap: 8px; }
  .list { border: 1px solid var(--rule); max-height: 42vh; overflow-y: auto; background: var(--field); }
  .gh { display: flex; align-items: center; gap: 5px; padding: 4px 8px 4px calc(6px + var(--d) * 16px); background: var(--panel); border-top: 1px solid var(--rule); }
  .gh.gsel { background: var(--hi); }
  .tw { border: 0; padding: 2px 3px; min-width: 18px; font-size: 12px; color: var(--muted); }
  .gt { border: 0; padding: 3px 2px; flex: 1; text-align: left; font-size: 13px; letter-spacing: .07em; }
  .cnt { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .item { display: flex; align-items: center; gap: 6px; padding: 0 8px 0 calc(30px + var(--d) * 16px); }
  .item.sel { background: var(--hi); }
  .item.off .nm { color: var(--muted); text-decoration: line-through; }
  .it { border: 0; flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 5px 0; text-transform: none; letter-spacing: 0; font: 13.5px/1.3 var(--font-body); text-align: left; }
  .sw { width: 12px; height: 12px; flex: none; border: 1px solid rgba(0,0,0,.25); }
  .sw.round { border-radius: 50%; }
  .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kind { font-size: 11px; color: var(--source); border: 1px solid currentColor; padding: 0 4px; border-radius: 2px; }
</style>
