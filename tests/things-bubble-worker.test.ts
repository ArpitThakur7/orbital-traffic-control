import { expect, test, vi } from 'vitest';
import type { Body, Frame, V3 } from '../shared/sim.ts';
import type { Order } from '../src/workers/sandbox.ts';

const box = (at: V3): Omit<Body, 'id'> => ({ stuff: 'wood', at, v: [0, 0, 0], facing: [0, 0, 0, 1], spin: [0, 0, 0], kg: 500, kelvin: 290, shapes: [{ shape: { box: [1, 1, 1] }, at: [0, 0, 0], facing: [0, 0, 0, 1] }] });

test('the sandbox runs 60 steps a second on its own clock, takes orders, and slows down instead of piling up work', async () => {
  // A clock of our own. Sending a frame takes as long as we say, which stands for the whole step.
  let now = 0, cost = 4, timers: { at: number; go: () => void }[] = [], closed = false; const frames: Frame[] = [], sent: ArrayBuffer[] = [], performance = { now: () => now };
  const self = { performance /* Rapier looks for it here */, onmessage: null as unknown as (e: { data: Order }) => Promise<void>, close: () => { closed = true; }, postMessage: (f: Frame, o: { transfer: ArrayBuffer[] }) => { frames.push(f); sent.push(...o.transfer); now += cost; } };
  vi.stubGlobal('self', self); vi.stubGlobal('performance', performance); vi.stubGlobal('setTimeout', (go: () => void, ms: number) => { timers.push({ at: now + Math.max(0, ms), go }); return timers.length; });
  await import('../src/workers/sandbox.ts'); const order = (data: Order) => self.onmessage({ data });
  const run = (ms: number) => { const end = now + ms, from = frames.length; while (!closed && timers[0] && timers[0].at <= end) { const [t] = timers.splice(0, 1); now = Math.max(now, t.at); t.go(); } now = Math.max(now, end); return frames.slice(from); };

  await order({ add: [box([0, 0, 50.5]), box([5, 0, 0.5])] });
  let got = run(1000); expect(got.length).toBeGreaterThan(58); expect(got.length).toBeLessThan(62); expect(got[0].added.map((b) => b.id)).toEqual([1, 2]); expect(got[1].added).toEqual([]);
  let f = got.at(-1)!; expect(Array.from(f.ids)).toEqual([1, 2]); expect(f.spots.length).toBe(14); expect(f.spots[2]).toBeCloseTo(50.5 - (9.81 * f.t * f.t) / 2, 3); expect(f.spots[9]).toBeCloseTo(0.5, 2); expect(f.kelvin[1]).toBe(290); expect(sent).toContain(f.spots.buffer); expect(f.joints).toBe(null);
  // Slow motion: as many steps, each a tenth as long.
  const t = f.t; await order({ slow: 0.1 }); got = run(1000); expect(got.length).toBeGreaterThan(58); expect(got.at(-1)!.t - t).toBeCloseTo(got.length / 600, 6); await order({ slow: 1 });
  // Without gravity it goes on as fast as it was.
  await order({ gravity: 0 }); got = run(500); const [a, b] = [got[1], got.at(-1)!], fall = (b.spots[2] - a.spots[2]) / (b.t - a.t); expect(fall).toBeCloseTo((got[3].spots[2] - got[2].spots[2]) * 60, 2); expect(fall).toBeLessThan(-9);
  // Steps that take 50 ms: 20 a second, and time in there runs at a third. Afterwards no rush to catch up.
  cost = 50; got = run(1000); expect(got.length).toBeLessThan(22); expect(got.at(-1)!.t - got[0].t).toBeLessThan(0.36); cost = 4; got = run(1000); expect(got.length).toBeLessThan(63); expect(got.length).toBeGreaterThan(56);
  // What flies off is let go.
  await order({ add: [{ ...box([0, 0, 900]), v: [0, 0, 380] }] }); got = run(6000); expect(got.flatMap((x) => x.added.map((b) => b.id))).toEqual([3]); expect(got.flatMap((x) => x.removed)).toEqual([3]); expect(Array.from(got.at(-1)!.ids)).not.toContain(3);
  await order({ stop: true }); expect(closed).toBe(true); vi.unstubAllGlobals();
});
