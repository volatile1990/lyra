<script lang="ts">
  import { app } from '../lib/app.svelte';
  import type { MaterialKind } from '../lib/types';
  import { POROUS_DEFAULTS, porousSpeed } from '../lib/sim/geometry';
  import AlphaTable from './AlphaTable.svelte';

  let confirmReset = $state(false);
  const stateText = $derived({ saved: 'Bibliothek gespeichert', saving: 'Speichert …', dirty: 'Ungespeichert', error: 'Nicht gespeichert' }[app.matState]);

  function set(i: number, patch: Record<string, unknown>) { app.setMaterials((m) => { Object.assign(m[i], patch); }); }
  function add() {
    let n = 1; while (app.materials.some((m) => m.id === 'eigen-' + n)) n++;
    app.setMaterials((m) => { m.push({ id: 'eigen-' + n, name: 'Eigenes Material ' + n, kind: 'porous', sigma: 8000, color: '#c98fb5', note: '' }); });
  }
  function del(i: number) { app.setMaterials((m) => { m.splice(i, 1); }); }
</script>

<section class="intro">
  <p class="note">Die Bibliothek gilt für alle Projekte. Poröse Stoffe rechnet Lyra mit dem längenbezogenen Strömungswiderstand; die Dicke ergibt sich aus der Abmessung des Elements. Richtwerte: lockere Glaswolle 3–5, Absorberplatten 5–10, dichte Steinwolle 15–30, Polster 10–20 kPa·s/m². Porosität und Tortuosität bestimmen, wie langsam der Schall in der Dämmung läuft; für Faserdämmung passen 95–99 % und 1,0–1,1. Lochplatten wirken über Lochanteil, Lochdurchmesser und Plattenstärke als Masse vor dem Hohlraum.</p>
  <p class="note">Oberhalb der Rastergrenze rechnet Lyra mit Spiegelquellen und Strahlen. Dafür zeigt jedes Material den Absorptionsgrad α je Oktave bei statistischem Schalleinfall (poröse Stoffe nach Miki, Dicke der Elemente dieses Projekts, auf schallhartem Grund), Lochplatten den Durchlassgrad. Im Raum zählt die tatsächliche Schichtfolge hinter der getroffenen Fläche, also auch Luftspalte.</p>
  <div class="btns">
    <button class="small primary" onclick={add}>Material hinzufügen</button>
    {#if confirmReset}
      <button class="small danger" onclick={() => { app.resetMaterials(); confirmReset = false; }}>Ja, zurücksetzen</button>
      <button class="small ghost" onclick={() => (confirmReset = false)}>Abbrechen</button>
    {:else}
      <button class="small ghost" onclick={() => (confirmReset = true)}>Standardbibliothek wiederherstellen</button>
    {/if}
  </div>
  <p class="note" role="status">{stateText}</p>
</section>

{#each app.materials as m, i (m.id)}
  {@const used = app.usage(m.id)}
  <div class="mat">
    <div class="line">
      <input type="color" value={m.color} aria-label={'Farbe von ' + m.name} onchange={(e) => set(i, { color: (e.target as HTMLInputElement).value })} />
      <input type="text" value={m.name} aria-label="Name" onchange={(e) => set(i, { name: (e.target as HTMLInputElement).value })} />
    </div>
    <div class="line">
      <select aria-label="Art" value={m.kind} onchange={(e) => { const k = (e.target as HTMLSelectElement).value as MaterialKind; set(i, { kind: k, sigma: k === 'porous' ? m.sigma || 5000 : undefined, porosity: k === 'porous' ? m.porosity : undefined, tortuosity: k === 'porous' ? m.tortuosity : undefined, open: k === 'perforated' ? m.open || 0.2 : undefined, hole: k === 'perforated' ? m.hole || 0.01 : undefined }); }}>
        <option value="porous">porös</option><option value="perforated">Lochplatte</option><option value="rigid">schallhart</option><option value="air">Luft</option>
      </select>
      {#if m.kind === 'porous'}
        <label class="sig"><input type="number" min="0.1" max="1000" step="0.5" value={(m.sigma || 0) / 1000} aria-label="Strömungswiderstand in kPa·s/m²"
          onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v > 0) set(i, { sigma: Math.round(v * 1000) }); }} /> kPa·s/m²</label>
        <label class="sig"><input type="number" min="30" max="100" step="1" value={Math.round((m.porosity ?? POROUS_DEFAULTS.porosity) * 100)} aria-label="Porosität in Prozent"
          onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v >= 30 && v <= 100) set(i, { porosity: v / 100 }); }} /> % Poren</label>
        <label class="sig"><input type="number" min="1" max="4" step="0.01" value={m.tortuosity ?? POROUS_DEFAULTS.tortuosity} aria-label="Tortuosität"
          onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v >= 1 && v <= 4) set(i, { tortuosity: v }); }} /> Tortuosität</label>
        <span class="note">Schall im Material bei tiefen Frequenzen etwa {Math.round(porousSpeed(m))} m/s</span>
      {/if}
      {#if m.kind === 'perforated'}
        <label class="sig"><input type="number" min="1" max="100" step="1" value={Math.round((m.open || 0) * 100)} aria-label="Lochanteil in Prozent"
          onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v > 0 && v <= 100) set(i, { open: v / 100 }); }} /> % offen</label>
        <label class="sig"><input type="number" min="1" max="200" step="1" value={Math.round((m.hole || 0) * 1000)} aria-label="Lochdurchmesser in mm"
          onchange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (v > 0) set(i, { hole: v / 1000 }); }} /> mm</label>
      {/if}
    </div>
    <AlphaTable {m} />
    <input type="text" class="nt" value={m.note || ''} placeholder="Notiz" aria-label="Notiz" onchange={(e) => set(i, { note: (e.target as HTMLInputElement).value })} />
    <div class="foot">
      <span class="note">ID {m.id} · {used ? 'in ' + used + ' Elementen dieses Projekts' : 'in diesem Projekt nicht verwendet'}</span>
      <button class="small ghost" disabled={used > 0} title={used ? 'Wird noch verwendet' : ''} onclick={() => del(i)}>Entfernen</button>
    </div>
  </div>
{/each}

<style>
  .intro { display: flex; flex-direction: column; gap: 8px; }
  .danger { border-color: var(--danger); color: var(--danger); }
  .mat { border: 1px solid var(--rule); padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--field); }
  .line { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .line input[type=color] { width: 34px; height: 30px; padding: 1px; border: 1px solid var(--rule); background: none; flex: none; }
  .line select { width: 130px; flex: none; }
  .sig { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); white-space: nowrap; }
  .sig input { width: 80px; }
  .nt { font-size: 12.5px; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
</style>
