import type { Order, Told } from '../workers/big.ts';
import type { Row } from './row.ts';

/** A Mars-sized body hitting a young Earth at 45 degrees, from the moment they touch. */
const crash = (n: number, workers: number): Order => ({ a: { kg: 5.42e24, core: 0.3 }, b: { kg: 6.7e23, core: 0.3 }, speed: 9300, offset: 0.71, apart: 1, n, settle: 5, until: Infinity, workers });
const WARM = 25, STEPS = 40, PASS = 3000, GOAL = 30;

/** Steps a second in the busy part of the crash, from about 10 minutes after they touch. NaN: no answer before the time was up. */
const rate = (n: number, workers: number, until: number) => new Promise<number>((done) => {
  const w = new Worker(new URL('../workers/big.ts', import.meta.url), { type: 'module' }); let k = 0, from = 0;
  const end = (r: number) => { clearTimeout(late); w.terminate(); done(r); }, now = () => performance.now(), so = () => ((k - WARM) * 1000) / (now() - from);
  const late = setTimeout(() => end(k > WARM + 5 ? so() : NaN), Math.max(0, until - now()));
  w.onerror = () => end(NaN); w.onmessageerror = () => end(NaN);
  w.onmessage = ({ data }: MessageEvent<Told>) => { if (!('t' in data)) return; if (++k === WARM) from = now(); if (k === WARM + STEPS) end(so()); };
  w.postMessage(crash(n, workers));
});

export async function measure(): Promise<Row[]> {
  const rows: Row[] = [], until = performance.now() + 14000, many = Math.max(1, Math.min(6, navigator.hardwareConcurrency - 2)), say = (n: number, workers: number, r: number) => rows.push({ what: `Planet crash, ${n.toLocaleString('en')} particles, ${workers} worker${workers > 1 ? 's' : ''}`, value: r ? `${r.toFixed(0)} steps a second` : 'no answer in time' });
  try {
    // Each size takes about this much longer than the last one, so it is only tried when it fits.
    const tried: [n: number, r: number][] = []; let took = 0;
    for (const n of [5000, 10000, 20000]) { const t = performance.now(); if (t + took * 2.2 > until) break; const r = await rate(n, many, until); took = performance.now() - t; say(n, many, r); if (r) tried.push([n, r]); else break; }
    if (!(tried[0]?.[1] >= GOAL)) for (const n of [PASS, 1500]) { const r = await rate(n, many, until); say(n, many, r); if (r) tried.unshift([n, r]); if (r >= GOAL) break; }
    // The cost grows as a power of the number of particles: a straight line through the logarithms. One slow moment then can't decide the answer.
    const x = tried.map(([n]) => Math.log(n)), y = tried.map(([, r]) => Math.log(r)), mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length, mx = mean(x), my = mean(y);
    const slope = tried.length > 1 ? Math.min(-0.5, x.reduce((s, v, k) => s + (v - mx) * (y[k] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0)) : -1, most = tried.length ? Math.round(Math.exp(mx + (Math.log(GOAL) - my) / slope) / 100) * 100 : 0;
    rows.unshift({ what: `Planet crash: particles at ${GOAL} steps a second`, value: most ? `about ${most.toLocaleString('en')} (pass: ${PASS.toLocaleString('en')})` : 'could not be measured', ok: most >= PASS });
    if (performance.now() + took < until) say(5000, 1, await rate(5000, 1, until));
  } catch (e) { rows.push({ what: 'Planet crash', value: `failed: ${(e as Error).message}`, ok: false }); }
  return rows;
}
