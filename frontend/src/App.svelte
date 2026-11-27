<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from './lib/app.svelte';
  import TopBar from './components/TopBar.svelte';
  import RoomPanel from './components/RoomPanel.svelte';
  import MaterialsPanel from './components/MaterialsPanel.svelte';
  import MeasurementsPanel from './components/MeasurementsPanel.svelte';
  import SimPanel from './components/SimPanel.svelte';
  import Stage from './components/Stage.svelte';

  let tab = $state<'raum' | 'material' | 'messung'>('raum');
  onMount(() => { app.init(); });

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); app.redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && app.selectedId) { e.preventDefault(); app.remove(app.selectedId); }
    else if (e.key === 'Escape' && !typing) app.selectedId = null;
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="shell">
  <TopBar />
  {#if app.project}
    <aside class="left" aria-label="Raum bearbeiten">
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'raum'} onclick={() => (tab = 'raum')}>Raum</button>
        <button role="tab" aria-selected={tab === 'material'} onclick={() => (tab = 'material')}>Materialien</button>
        <button role="tab" aria-selected={tab === 'messung'} onclick={() => (tab = 'messung')}>Messungen</button>
      </div>
      <div class="scroll">
        {#if tab === 'raum'}<RoomPanel />{:else if tab === 'material'}<MaterialsPanel />{:else}<MeasurementsPanel />{/if}
      </div>
    </aside>
    <main class="stage"><Stage /></main>
    <aside class="right" aria-label="Berechnung und Darstellung"><div class="scroll"><SimPanel /></div></aside>
  {:else}
    <main class="empty"><p>{app.message || 'Lyra lädt …'}</p></main>
  {/if}
</div>

<style>
  .shell { height: 100%; display: grid; grid-template-columns: 350px minmax(0, 1fr) 330px; grid-template-rows: auto minmax(0, 1fr); }
  .shell > :global(header) { grid-column: 1 / -1; }
  .left, .right { background: var(--panel); min-height: 0; display: flex; flex-direction: column; }
  .left { border-right: 1px solid var(--rule); }
  .right { border-left: 1px solid var(--rule); }
  .scroll { overflow-y: auto; padding: 14px 16px 18px; display: flex; flex-direction: column; gap: 14px; min-height: 0; flex: 1; }
  .scroll > :global(*) { flex-shrink: 0; }
  .tabs { display: grid; grid-template-columns: repeat(3, 1fr); border-bottom: 1px solid var(--rule); }
  .tabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 12px 4px 9px; font-size: 14px; color: var(--muted); }
  .tabs button[aria-selected="true"] { color: var(--ink); border-bottom-color: var(--accent); }
  .stage { position: relative; min-width: 0; min-height: 0; background: var(--stage); }
  .empty { grid-column: 1 / -1; display: grid; place-items: center; color: var(--muted); }
  @media (max-width: 1100px) {
    .shell { grid-template-columns: 320px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; }
    .right { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--rule); max-height: 42vh; }
  }
  @media (max-width: 760px) {
    .shell { display: flex; flex-direction: column; height: auto; min-height: 100%; }
    :global(body) { overflow: auto; }
    .stage { height: 58vh; order: 1; }
    .left { order: 2; border-right: 0; }
    .right { order: 3; max-height: none; }
    .scroll { overflow: visible; }
  }
</style>
