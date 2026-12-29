import { makeBubble } from '../../shared/bubble/bubble.ts';
import { buffers, frame } from '../../shared/bubble/frame.ts';
import { flat } from '../../shared/bubble/outside.ts';
import { size } from '../../shared/bubble/place.ts';
import type { Body } from '../../shared/sim.ts';

export type Order =
  | { add: Omit<Body, 'id'>[] }
  | { /** m/s2 */ gravity: number }
  | { /** Seconds in there for each of yours: 1 or less */ slow: number }
  | { stop: true };

/** Milliseconds from one step to the next, and how far from the middle (m) things are let go. */
const BEAT = 1000 / 60, EDGE = 2500;
let floor = flat(9.81), slow = 1, t = 0, due = performance.now(), added: Body[] = [], removed: number[] = [];

// Orders can come in before Rapier is ready, so the listener has to be there at once.
const ready = makeBubble().then((b) => {
  const tick = () => {
    b.step(floor, slow / 60); t += slow / 60;
    for (const x of b.bodies()) if (size(x.at) > EDGE) { b.take(x.id); removed.push(x.id); }
    const f = frame(b, t, added, removed); self.postMessage(f, { transfer: buffers(f) }); added = []; removed = [];
    // Late? Then the next step is due now, and the time that was lost stays lost.
    due = Math.max(due + BEAT, performance.now()); setTimeout(tick, due - performance.now());
  };
  setTimeout(tick, 0); return b;
});

// Thrown from a timer, an error reaches the page's onerror. A promise that fails does not.
ready.catch((e) => setTimeout(() => { throw e; }));

self.onmessage = async ({ data: o }: MessageEvent<Order>) => {
  const b = await ready;
  if ('add' in o) { const ids = new Set(o.add.map((x) => b.add(x))); added.push(...b.bodies().filter((x) => ids.has(x.id))); }
  if ('gravity' in o) floor = flat(o.gravity);
  if ('slow' in o) slow = Math.min(1, Math.max(0.001, o.slow));
  if ('stop' in o) self.close();
};
