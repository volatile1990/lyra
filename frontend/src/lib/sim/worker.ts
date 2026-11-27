/// <reference lib="webworker" />
import { createSim, type SimInput } from './core';

self.onmessage = (e: MessageEvent<SimInput>) => {
  try {
    const s = createSim(e.data);
    let last = 0;
    while (!s.chunk(40)) {
      const t = Date.now();
      if (t - last > 120) { (self as unknown as Worker).postMessage({ type: 'p', v: s.progress }); last = t; }
    }
    const r = s.result();
    (self as unknown as Worker).postMessage({ type: 'done', r },
      [r.re.buffer, r.im.buffer, r.frames.buffer, r.mask.buffer, r.freqs.buffer, r.ref.buffer, r.vre.buffer, r.vim.buffer, r.vframes.buffer, r.vpos.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ type: 'err', msg: String((err as Error)?.message || err) });
  }
};
