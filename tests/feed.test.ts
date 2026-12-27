import { expect, test, vi } from 'vitest';
import type { Frame } from '../src/workers/orbits.ts';

let worker: { sent: { times?: number[] }[]; onmessage: (e: { data: unknown }) => void };
vi.stubGlobal('Worker', class { sent: unknown[] = []; onmessage = null; constructor() { worker = this as never; } postMessage(m: unknown) { this.sent.push(m); } terminate() {} });
const { Feed } = await import('../src/scene/feed.ts');

/** Object 0 sits at x = its time in seconds; object 1 has no valid orbit. */
const frame = (t: number): Frame => ({ t, pos: new Float32Array([t / 1000, 7000, 0, 0, 0, 0]), vel: new Float32Array([1, 0, 0, 0, 0, 0]) });
const reply = () => worker.onmessage({ data: worker.sent.at(-1)!.times!.map(frame) });
const start = () => { const f = new Feed([], () => {}); worker.onmessage({ data: 'ready' }); f.update(0, 1); reply(); return f; };

test('interpolates, and skips an object with no valid orbit', () => {
  const f = start(), out = [0, 0, 0];
  f.update(5000, 1);
  expect(f.position(0, out)).toBe(true);
  expect(out[0]).toBeCloseTo(5, 3);
  expect(f.position(1, out)).toBe(false);
});

test('a jump while the worker is busy ends at the new time, not the old one', () => {
  const f = start(), out = [0, 0, 0], jump = 86400e3;
  f.update(1000, 1); // asks for the next frame, so the worker is now busy
  f.update(jump, 1); reply(); // the old request answers after the jump
  f.update(jump, 1); reply();
  f.update(jump, 1);
  f.position(0, out);
  expect(out[0]).toBeCloseTo(86400, 0);
});

test('works after jumping backwards', () => {
  const f = start(), out = [0, 0, 0];
  f.update(1000, 1); reply(); f.update(-50e3, 1); reply(); f.update(-50e3, 1);
  f.position(0, out);
  expect(out[0]).toBeCloseTo(-50, 3);
});
