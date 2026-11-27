<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { parseRewText } from '../lib/rew';

  const listeners = $derived(app.project?.elements.filter((e) => e.kind === 'listener') || []);
  let ch = $state('');
  let lis = $state('');
  let name = $state('');
  let err = $state('');
  let ok = $state('');
  $effect(() => { if (!ch && app.channels[0]) ch = app.project?.sim.channel || app.channels[0].id; if (!lis && listeners[0]) lis = listeners[0].id; });

  async function onFile(ev: Event) {
    const input = ev.target as HTMLInputElement; const f = input.files?.[0]; if (!f) return;
    err = ''; ok = '';
    try {
      const { points, note } = parseRewText(await f.text());
      const lname = listeners.find((l) => l.id === lis)?.name || '';
      app.addMeasurement({ name: name.trim() || f.name.replace(/\.txt$/i, ''), channel: ch, listener: lis, date: new Date(f.lastModified).toLocaleDateString('de-DE'), note, points });
      ok = 'Importiert: ' + points.length + ' Punkte für ' + ch + ' am ' + lname + '.'; name = '';
    } catch (e) { err = (e as Error).message; }
    input.value = '';
  }
  const lname = (id: string) => listeners.find((l) => l.id === id)?.name || 'gelöschter Hörplatz';
</script>

<section class="imp">
  <p class="sub">REW-Messung importieren</p>
  <p class="note">In REW: File → Export → Export measurement as text. Die Kurve erscheint im Frequenzgang, sobald dieser Kanal am gewählten Hörplatz gerechnet ist.</p>
  <label class="lbl" for="mCh">Kanal</label>
  <select id="mCh" bind:value={ch}>{#each app.channels as c (c.id)}<option value={c.id}>{c.id} · {c.names[0]}{c.count > 1 ? ' + ' + (c.count - 1) : ''}</option>{/each}</select>
  <label class="lbl" for="mLis">Hörplatz</label>
  <select id="mLis" bind:value={lis}>{#each listeners as l (l.id)}<option value={l.id}>{l.name}</option>{/each}</select>
  <label class="lbl" for="mName">Bezeichnung (optional)</label>
  <input id="mName" type="text" bind:value={name} placeholder="z. B. C am rechten Platz, ohne Einmessung" />
  <label class="file"><input id="mFile" type="file" accept=".txt,.csv,text/plain" onchange={onFile} /> <span>Textdatei wählen</span></label>
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  {#if ok}<p class="note" role="status">{ok}</p>{/if}
</section>

<p class="sub">Messungen im Projekt ({app.project?.measurements.length || 0})</p>
{#each app.project?.measurements || [] as m (m.id)}
  <div class="m">
    <div><strong>{m.name}</strong><span class="note">{m.channel} · {lname(m.listener)}{m.date ? ' · ' + m.date : ''} · {m.points.length} Punkte</span></div>
    <button class="small ghost" onclick={() => app.removeMeasurement(m.id)}>Entfernen</button>
  </div>
{:else}
  <p class="note">Noch keine Messungen.</p>
{/each}

<style>
  .imp { display: flex; flex-direction: column; gap: 6px; }
  .file { display: inline-flex; align-items: center; gap: 8px; border: 1.5px solid var(--ink); padding: 8px 10px; font: 600 14px/1 var(--font-display); text-transform: uppercase; letter-spacing: .06em; width: max-content; margin-top: 4px; }
  .file input { width: 1px; height: 1px; opacity: 0; position: absolute; }
  .file:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .err { color: var(--danger); margin: 0; font-size: 13px; }
  .m { display: flex; justify-content: space-between; gap: 8px; align-items: center; border-bottom: 1px solid var(--rule); padding: 6px 0; }
  .m div { display: flex; flex-direction: column; min-width: 0; }
  .m strong { font-weight: 600; font-size: 13px; }
</style>
