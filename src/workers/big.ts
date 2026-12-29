import { drift, kick, meet, planet, rest, use, type Cloud } from '../../shared/big/crash.ts';
import { forces } from '../../shared/big/forces.ts';
import { kelvin } from '../../shared/big/matter.ts';
import type { Answer, Ask } from './big-part.ts';

/** Two planets thrown at each other. kg, core (share that is iron); speed (m/s) and offset (0 to 1) when they touch; apart: distance at the start, in touches; n: particles; settle: steps to find their balance first; until: seconds after the start; workers: how many share the work. */
export interface Order { a: { kg: number; core: number }; b: { kg: number; core: number }; speed: number; offset: number; apart: number; n: number; settle: number; until: number; workers: number }
/** iron comes once, before the first moment. at: metres, three numbers for each particle. */
export type Told = { iron: Uint8Array; reach: number } | { t: number; at: Float32Array; kelvin: Float32Array };

/** Steps a cloud with the work shared out. This worker does the first share itself. */
function crew(c: Cloud, helpers: Worker[]) {
  const f = forces(c.n, c.kg, c.reach), parts = helpers.length + 1, busy = new Float64Array(parts); let cuts = Array.from({ length: parts + 1 }, (_, k) => (c.n * k) / parts);
  const ask = (h: Worker, what: Ask) => h.postMessage(what);
  for (const h of helpers) ask(h, { n: c.n, kg: c.kg, reach: c.reach });
  const all = () => Promise.all(helpers.map((h) => new Promise<Answer>((ok) => (h.onmessage = (e) => ok(e.data)))));
  const add = (sum: Float64Array, more: Float64Array) => { for (let i = 0; i < sum.length; i++) sum[i] += more[i]; };
  /** Moves the cuts so that everyone would have been busy equally long: cores differ, and so does the work. So two runs add up in a different order, and their debris differs in detail. */
  const even = () => {
    for (let k = 0; k < parts; k++) busy[k] = Math.max(0.1, busy[k]); // some browsers round times down to whole milliseconds
    const total = busy.reduce((a, b) => a + b), next = [0]; let k = 0, before = 0;
    for (let p = 1; p < parts; p++) { const goal = (total * p) / parts; while (before + busy[k] < goal) before += busy[k++]; next.push(cuts[k] + ((goal - before) / busy[k]) * (cuts[k + 1] - cuts[k])); }
    cuts = [...next, c.n].map((x, k) => (x + cuts[k]) / 2);
  };
  return async () => {
    const h = c.dt / 2; drift(c); let wait = all(), t = performance.now();
    helpers.forEach((w, k) => ask(w, { at: c.at, v: c.vNext, from: cuts[k + 1], to: cuts[k + 2] }));
    f.sort(c.at, c.vNext); f.crowd(cuts[0], cuts[1]); let mine = performance.now() - t;
    for (const x of await wait) if ('rho' in x) add(f.rho, x.rho);
    f.state(c.uNext, c.iron, c.calm); wait = all(); for (const w of helpers) ask(w, { is: f.is });
    t = performance.now(); f.out.fill(0); f.pull(cuts[0], cuts[1]); let fastest = f.press(); mine += performance.now() - t; busy[0] = mine;
    (await wait).forEach((x, k) => { if ('out' in x) { add(f.out, x.out); fastest = Math.max(fastest, x.fastest); busy[k + 1] = x.ms; } });
    if (parts > 1) even();
    use(c, f, fastest); kick(c, h);
  };
}

async function run(o: Order) {
  // Some browsers don't let a worker start workers. Then it does everything itself.
  const helpers = Array.from({ length: typeof Worker === 'undefined' ? 0 : o.workers - 1 }, () => new Worker(new URL('./big-part.ts', import.meta.url), { type: 'module' })), all = o.a.kg + o.b.kg, nb = Math.round((o.n * o.b.kg) / all), one = all / o.n;
  for (const h of helpers) h.onerror = (e) => { throw new Error(e.message || 'a helper did not start'); };
  if (Math.min(nb, o.n - nb) < 20) throw new Error('One planet is too small for this many particles');
  const still = async (kg: number, core: number, n: number) => { const c = planet(kg, core, n), step = crew(c, helpers); c.vNext.set(c.v); c.uNext.set(c.u); await step(); for (let k = 0; k < o.settle; k++) { await step(); rest(c); } c.v.fill(0); return c; };
  const a = await still(one * (o.n - nb), o.a.core, o.n - nb), b = await still(one * nb, o.b.core, nb), c = meet(a, b, o.speed, o.offset, o.apart), step = crew(c, helpers);
  self.postMessage({ iron: c.iron, reach: c.reach } satisfies Told); c.vNext.set(c.v); c.uNext.set(c.u);
  while (c.t < o.until) {
    await step(); // the first one takes no time: its length is still zero
    const at = Float32Array.from(c.at), hot = new Float32Array(c.n); for (let i = 0; i < c.n; i++) hot[i] = kelvin(c.iron[i], c.rho[i], c.u[i]);
    self.postMessage({ t: c.t, at, kelvin: hot } satisfies Told, { transfer: [at.buffer, hot.buffer] });
  }
}

// Thrown from a timer, an error reaches the page's onerror. A promise that fails does not.
self.onmessage = ({ data }: MessageEvent<Order>) => { run(data).catch((e) => setTimeout(() => { throw e; })); };
