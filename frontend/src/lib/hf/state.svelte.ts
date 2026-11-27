// Zustand der Hochton-Rechnung (geometrische Akustik). Läuft parallel zur Wellensimulation in einem eigenen Worker.
import type { Material, Project } from '../types';
import { fMaxOf } from '../sim/geometry';
import { buildHfInput } from './scene';
import { blendPow } from './blend';
import type { HfResult } from './trace.ts';
import HfWorker from './worker?worker';

export type HfTab = 'fr' | 'etc' | 'rt';

class HfState {
  result = $state.raw<(HfResult & { channel: string; seconds: number }) | null>(null);
  running = $state(false);
  progress = $state(0);
  status = $state('');
  tab = $state<HfTab>('fr');
  band = $state(-1);              // −1 = Mittel 500 Hz … 4 kHz
  showPaths = $state(true);
  paths = $state.raw<{ pts: number[]; order: number; n: number }[]>([]);   // für die 3D-Ansicht
  private worker: Worker | null = null;
  private cache = new Map<string, { pow: Float32Array; nP: number; freqs: Float32Array }>();

  run(p: Project, materials: Material[], channel: string) {
    this.cancel(true);
    const input = buildHfInput(p, materials, channel);
    if (!input.sources.length || !input.listeners.length) { this.result = null; this.status = ''; return; }
    const t0 = performance.now(), w = new HfWorker();
    this.worker = w; this.running = true; this.progress = 0;
    this.status = 'Hochton: Spiegelquellen und Strahlen …';
    w.onmessage = (ev: MessageEvent) => {
      const d = ev.data;
      if (d.type === 'p') { this.progress = d.v; this.status = 'Hochton: ' + d.what + ' …'; return; }
      w.terminate(); this.worker = null; this.running = false;
      if (d.type === 'err') { this.status = 'Hochton-Rechnung fehlgeschlagen: ' + d.msg; return; }
      const r = d.r as HfResult, secs = (performance.now() - t0) / 1000;
      this.cache.clear();
      this.result = { ...r, channel, seconds: secs };
      this.status = 'Hochton bis 20 kHz: ' + r.stats.paths.toLocaleString('de-DE') + ' Spiegelquellenpfade bis ' + r.stats.order + '. Ordnung, '
        + r.stats.rays.toLocaleString('de-DE') + ' Strahlen · ' + secs.toFixed(1).replace('.', ',') + ' s.'
        + (r.moved.length ? ' ' + [...new Set(r.moved)].join(', ') + ' aus Gehäuse oder Dämmung in den Raum versetzt.' : '');
    };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); this.worker = null; this.running = false; this.status = 'Die Hochton-Rechnung konnte nicht starten: ' + e.message; };
    w.postMessage(input);
  }
  cancel(silent = false) {
    if (!this.worker) return;
    this.worker.terminate(); this.worker = null; this.running = false;
    if (!silent) this.status = 'Hochton-Rechnung abgebrochen.';
  }
  reset() { this.cancel(true); this.result = null; this.status = ''; this.cache.clear(); }

  /** passendes Ergebnis zum Kanal der Wellensimulation */
  matching(channel: string | undefined) { return this.result && this.result.channel === channel ? this.result : null; }
  listener(channel: string | undefined, id: string) { return this.matching(channel)?.listeners.find((l) => l.id === id) ?? null; }

  /** Frequenzgang aus Welle und Strahlen für einen Hörplatz (oder null, wenn kein passendes Hochton-Ergebnis vorliegt) */
  blended(r: { pow: Float32Array; nP: number; freqs: Float32Array; dx: number; channel: string; key: number }, probeId: string, cell: number) {
    const hr = this.matching(r.channel), l = hr?.listeners.find((x) => x.id === probeId);
    if (!hr || !l) return null;
    const key = r.key + ':' + probeId;
    let v = this.cache.get(key);
    if (!v) { const fb = fMaxOf(r.dx); v = blendPow(r, cell, l.pow, hr.f0, 0.8 * fb, fb); this.cache.set(key, v); }
    return v;
  }
}

export const hf = new HfState();
