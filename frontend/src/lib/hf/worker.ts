/// <reference lib="webworker" />
import { runHf, type HfInput } from './trace.ts';

self.onmessage = (e: MessageEvent<HfInput>) => {
  try {
    let last = 0;
    const r = runHf(e.data, (v, what) => {
      const t = Date.now();
      if (t - last > 150) { (self as unknown as Worker).postMessage({ type: 'p', v, what }); last = t; }
    });
    (self as unknown as Worker).postMessage({ type: 'done', r });
  } catch (err) {
    (self as unknown as Worker).postMessage({ type: 'err', msg: String((err as Error)?.message || err) });
  }
};
