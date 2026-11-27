<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { BAND_LABEL, materialBands } from '../lib/hf/absorption';
  import type { Material } from '../lib/types';

  let { m }: { m: Material } = $props();
  const cm = (d: number) => String(Math.round(d * 1000) / 10).replace('.', ',') + ' cm';
  // Dicken aus den Elementen dieses Projekts (kleinste Abmessung), sonst Beispielwerte
  const thick = $derived.by(() => {
    if (m.kind === 'rigid') return [0];
    const ds = new Set<number>();
    for (const e of app.project?.elements || []) if (e.kind !== 'listener' && e.material === m.id) ds.add(Math.round(Math.min(...e.size) * 1000) / 1000);
    const list = [...ds].sort((a, b) => a - b);
    return list.length ? list.slice(0, 4) : m.kind === 'perforated' ? [0.02] : [0.05, 0.1];
  });
  const rows = $derived(m.kind === 'air' ? [] : thick.map((d) => ({ d, ...materialBands(m, d) })));
  const fmt = (v: number) => (v >= 0.995 ? '1' : v.toFixed(2).replace('.', ','));
</script>

{#if m.kind === 'air'}
  <p class="note">Für das Strahlenmodell durchlässig.</p>
{:else}
  <table class="al" aria-label={'Kennwerte je Oktave von ' + m.name}>
    <thead><tr><th scope="col">{rows[0]?.kind === 'tau' ? 'Durchlass' : 'α'}</th>{#each BAND_LABEL as b (b)}<th scope="col">{b}</th>{/each}</tr></thead>
    <tbody>{#each rows as r (r.d)}<tr><th scope="row">{m.kind === 'rigid' ? 'alle' : cm(r.d)}</th>{#each r.v as v, i (i)}<td>{fmt(v)}</td>{/each}</tr>{/each}</tbody>
  </table>
  {#if m.kind === 'perforated' && rows[0]?.fc}<p class="note">Massegesetz: durchlässig bis etwa {Math.round(rows[0].fc / 10) * 10} Hz, darüber zunehmend reflektierend.</p>{/if}
{/if}

<style>
  .al { width: 100%; border-collapse: collapse; font-size: 11.5px; font-variant-numeric: tabular-nums; }
  .al th, .al td { padding: 2px 2px; text-align: right; border-bottom: 1px solid var(--rule); }
  .al th[scope="row"], .al thead th:first-child { text-align: left; color: var(--muted); font-weight: 400; white-space: nowrap; }
  .al thead th { color: var(--muted); font-weight: 600; }
</style>
