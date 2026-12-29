import type { Body, Laws, Orb, V3 } from '../../shared/sim.ts';
import type { Row } from './row.ts';

const WARM = 40, TIMED = 40;

/** How many boxes in one touching pile fit in a step of 8 ms, and of 3 ms. Runs in a worker, as the sandbox does. */
export async function measure(): Promise<Row[]> {
  const w = new Worker(new URL('./boxes.ts', import.meta.url), { type: 'module' });
  try { return await new Promise<Row[]>((done, fail) => { w.onmessage = (e: MessageEvent<Row[] | string>) => (typeof e.data === 'string' ? fail(new Error(e.data)) : done(e.data)); w.onerror = (e) => fail(new Error(e.message || 'the worker did not start')); setTimeout(() => fail(new Error('took over 15 seconds')), 15000); w.postMessage(0); }); }
  catch (e) { return [{ what: 'Boxes in one touching pile', value: `failed: ${(e as Error).message}`, ok: false }]; } finally { w.terminate(); }
}

async function run(): Promise<Row[]> {
  // Loaded here, so the page itself doesn't have to load Rapier.
  const [{ makeBubble }, { buffers, frame }, { flat, ground }] = await Promise.all([import('../../shared/bubble/bubble.ts'), import('../../shared/bubble/frame.ts'), import('../../shared/bubble/outside.ts')]);
  const orb: Orb = { id: 'earth', gm: 3.986004418e14, radius: 6371000, at: [1.5e11, 0, 0], v: [0, 29780, 0], facing: [0, 0, 0, 1], spin: [0, 0, 7.2921159e-5], air: null, sea: null }, laws: Laws = { gravity: 1, fade: 2, air: 1 };
  /** Middle time in ms of a whole step: our forces, Rapier, and the frame for the screen. */
  async function time(n: number) {
    const b = await makeBubble(), side = Math.ceil(Math.cbrt(n)), tiles = flat(9.8).patches(), took: number[] = [];
    for (let i = 0; i < n; i++) { const at: V3 = [i % side, Math.floor(i / side) % side, Math.floor(i / side / side) + 0.5], box: Omit<Body, 'id'> = { stuff: 'steel', at, v: [0, 0, 0], facing: [0, 0, 0, 1], spin: [0, 0, 0], kg: 1000, kelvin: 290, shapes: [{ shape: { box: [1, 1, 1] }, at: [0, 0, 0], facing: [0, 0, 0, 1] }] }; b.add(box); }
    // Gravity that changes by 1% every step keeps every box awake.
    const pulls = [1, 1.01].map((gravity) => ground(orb, 0.8, 0, 0, tiles, { ...laws, gravity }));
    for (let k = 0; k < WARM + TIMED; k++) { const from = performance.now(); b.step(pulls[k % 2], 1 / 60); buffers(frame(b, k, [], [])); if (k >= WARM) took.push(performance.now() - from); }
    return { ms: took.sort((x, y) => x - y)[TIMED / 2], awake: b.awake() };
  }
  /** The biggest pile that fits, by trying for up to 5 seconds. */
  async function most(ms: number, guess: number) {
    let lo = 0, hi = Infinity, n = guess, at = 0, asleep = 0; const end = performance.now() + 5000;
    while (hi - lo > Math.max(10, lo * 0.04) && performance.now() < end) {
      let t = await time(n); if (t.ms > ms) { const again = await time(n); if (again.ms < t.ms) t = again; } // one slow moment must not decide
      asleep += n - t.awake; if (t.ms <= ms) { lo = n; at = t.ms; } else hi = n;
      const next = Math.round((n * ms) / t.ms); n = next > lo && next < hi ? next : hi === Infinity ? Math.round(lo * 1.1) : Math.round((lo + hi) / 2);
    }
    if (asleep) throw new Error(`${asleep} boxes fell asleep`); return { n: lo, value: `${lo} boxes (${at.toFixed(1)} ms)` };
  }
  await time(200); // so that the code is compiled
  const one = await most(8, 500), four = await most(3, Math.max(20, Math.round(one.n / 2.5)));
  return [{ what: 'Boxes in one touching pile, all awake, 8 ms a step (normal speed)', value: one.value, ok: one.n >= 500 }, { what: 'The same in 3 ms a step (4x time)', value: four.value }];
}

if (typeof document === 'undefined' && typeof self !== 'undefined') self.onmessage = () => run().then((rows) => self.postMessage(rows), (e) => self.postMessage(String(e)));
