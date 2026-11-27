<script lang="ts">
  import { app } from '../lib/app.svelte';

  let creating = $state(false);
  let newName = $state('');
  let newTpl = $state('leer');
  let confirmDelete = $state(false);
  let busy = $state(false);

  const saveText = $derived({ saved: 'Gespeichert', saving: 'Speichert …', dirty: 'Ungespeichert', error: 'Nicht gespeichert' }[app.saveState]);

  async function create(copy: boolean) {
    busy = true;
    try {
      if (copy && app.project) await app.create(app.project.name + ' Variante', 'leer', app.project.id);
      else await app.create(newName.trim() || 'Neuer Raum', newTpl);
      creating = false; newName = '';
    } catch (e) { app.message = (e as Error).message; }
    busy = false;
  }
  async function del() { busy = true; try { await app.removeProject(); } catch (e) { app.message = (e as Error).message; } confirmDelete = false; busy = false; }
  function rename(e: Event) { const v = (e.target as HTMLInputElement).value.trim(); if (v && app.project && v !== app.project.name) app.edit((p) => { p.name = v; }); }
</script>

<header class="top">
  <div class="brand" aria-label="Lyra">
    <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 25c0-10 3.5-16 9-16s9 6 9 16" /><path class="b" d="M11.5 25c0-6.5 1.8-10.5 4.5-10.5s4.5 4 4.5 10.5" /><circle cx="16" cy="25" r="1.9" /></svg>
    <span>Lyra</span>
  </div>
  {#if app.project}
    <div class="proj">
      <label class="lbl" for="projSel">Projekt</label>
      <select id="projSel" value={app.project.id} onchange={(e) => app.open((e.target as HTMLSelectElement).value)}>
        {#each app.projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
      <input id="projName" class="name" type="text" value={app.project.name} aria-label="Projektname" onchange={rename} />
    </div>
    <div class="acts">
      <button class="icon" onclick={() => app.undo()} disabled={!app.canUndo} title="Rückgängig (Strg+Z)" aria-label="Rückgängig">↶</button>
      <button class="icon" onclick={() => app.redo()} disabled={!app.canRedo} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">↷</button>
      <span class="save" class:err={app.saveState === 'error'} role="status">{saveText}</span>
      <button class="small ghost" onclick={() => (creating = !creating)} aria-expanded={creating}>Neues Projekt</button>
      <button class="small ghost" onclick={() => create(true)} disabled={busy}>Als Variante kopieren</button>
      {#if confirmDelete}
        <span class="confirm">Projekt in den Papierkorb legen? <button class="small danger" onclick={del} disabled={busy}>Ja, löschen</button> <button class="small ghost" onclick={() => (confirmDelete = false)}>Abbrechen</button></span>
      {:else}
        <button class="small ghost" onclick={() => (confirmDelete = true)} disabled={app.projects.length < 2}>Löschen</button>
      {/if}
    </div>
  {/if}
  {#if creating}
    <form class="new" onsubmit={(e) => { e.preventDefault(); create(false); }}>
      <label for="newName" class="lbl">Name</label><input id="newName" type="text" bind:value={newName} placeholder="z. B. Wohnzimmer" />
      <label for="newTpl" class="lbl">Vorlage</label>
      <select id="newTpl" bind:value={newTpl}>{#each app.templates as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</select>
      <button class="primary small" type="submit" disabled={busy}>Anlegen</button>
    </form>
  {/if}
  {#if app.message}<p class="msg" role="alert">{app.message}</p>{/if}
</header>

<style>
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding: 9px 16px; background: var(--panel); border-bottom: 1px solid var(--rule); }
  .brand { display: flex; align-items: center; gap: 8px; font: 600 26px/1 var(--font-display); letter-spacing: .02em; }
  .brand svg { width: 30px; height: 30px; fill: none; stroke: var(--accent); stroke-width: 2.4; stroke-linecap: round; }
  .brand svg .b { stroke: var(--source); stroke-width: 2.2; }
  .brand svg circle { fill: var(--ink); stroke: none; }
  .proj { display: flex; align-items: center; gap: 8px; flex: 1 1 380px; min-width: 0; }
  .proj select { max-width: 220px; }
  .proj .name { font: 600 17px/1.1 var(--font-display); letter-spacing: .02em; border-color: transparent; background: transparent; }
  .proj .name:hover, .proj .name:focus { border-color: var(--rule); background: var(--field); }
  .acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .save { font-size: 12.5px; color: var(--muted); min-width: 92px; }
  .save.err { color: var(--danger); }
  .confirm { font-size: 13px; display: inline-flex; gap: 6px; align-items: center; }
  .danger { border-color: var(--danger); color: var(--danger); }
  .new { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .new input { width: 220px; }
  .new select { width: 200px; }
  .msg { flex-basis: 100%; margin: 0; color: var(--danger); font-size: 13px; }
</style>
