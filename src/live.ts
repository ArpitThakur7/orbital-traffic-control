import type { LeoFile } from '../shared/leo.ts';
import { hermite } from '../shared/orbit.ts';
import type { SpaceObject } from '../shared/types.ts';
import type { Frame, Order } from './workers/engine.ts';

/** Seconds of space per second of yours. The last one means as fast as this computer can go. */
export const SPEEDS: [number, string][] = [[1, 'Real time'], [60, '1 min/s'], [600, '10 min/s'], [Infinity, 'Flat out']];
const FLAT = 300;

/** Runs the engine in the background, a moment ahead of what is on screen, and never faster than it can work things out. */
export class Live {
  warp = 60; paused = false; t = 0; start = 0;
  /** The two moments the screen is between. */
  a: Frame | null = null; b: Frame | null = null; version = 0; crowd = 0;
  /** Speed actually reached, and object moves worked out per second of computing. */
  rate = 0; power = 0;
  names: string[] = []; ids: number[] = []; type = new Uint8Array(0); born = new Float32Array(0);
  private worker = new Worker(new URL('./workers/engine.ts', import.meta.url), { type: 'module' }); private ahead: Frame[] = []; private waiting = 0; private cost = 0; private dead = false;

  constructor(objects: SpaceObject[], leo: LeoFile | null, private onFrame: (f: Frame) => void, onError: () => void) {
    this.worker.onerror = onError;
    this.worker.onmessage = (e: MessageEvent<Frame>) => {
      const f = e.data; if (this.dead) return; this.waiting--;
      if (f.took) { this.cost = this.cost ? this.cost + (f.took / this.gap - this.cost) * 0.2 : f.took / this.gap; this.power += (f.moves / (f.took / 1000) - this.power) * (this.power ? 0.1 : 1); }
      if (!f.still) { this.ahead.push(f); return; }
      if (!this.start) { this.start = f.t; this.waiting = 0; }
      // Paused: show this moment as it is.
      for (const g of this.ahead) this.take(g); this.ahead = []; this.take(f); this.a = f; this.t = f.t; this.version++;
    };
    this.waiting = 1; this.worker.postMessage({ make: { objects, leo, at: Date.now() } } satisfies Order);
  }

  private get gap() { return this.warp === Infinity ? FLAT : Math.max(0.5, this.warp * 0.1); }
  private take(f: Frame) {
    for (const [i, name, id] of f.names) { this.names[i] = name; this.ids[i] = id; }
    if (f.crowd) { this.type = f.crowd.type; this.born = f.crowd.born; this.crowd++; }
    this.a = this.b ?? f; this.b = f; this.version++; this.onFrame(f);
  }

  order(o: Order) { this.worker.postMessage(o); if (this.paused && this.start) { this.waiting++; this.worker.postMessage({ go: 0 } satisfies Order); } }
  setWarp(w: number) { this.warp = w; this.cost = 0; }

  /** Moves on by this many seconds of yours. */
  beat(dt: number) {
    if (!this.start || !this.a || !this.b) return;
    if (this.paused) { this.rate = 0; return; }
    if (this.waiting + this.ahead.length < 2) { this.waiting++; this.worker.postMessage({ go: this.gap } satisfies Order); }
    // Hold back a little when the engine can't keep up, so motion stays even instead of stopping and starting.
    const want = Math.min(this.warp, this.cost ? 900 / this.cost : FLAT * 3), before = this.t; this.t += want * dt * 1000;
    while (this.t >= this.b.t) { const f = this.ahead.shift(); if (!f) { this.t = this.b.t; break; } this.take(f); }
    this.rate += ((this.t - before) / 1000 / Math.max(dt, 1e-3) - this.rate) * Math.min(1, dt * 1.5);
  }

  /** How far the screen is between the two moments, 0 to 1, and how many seconds apart they are. */
  get step() { const h = this.a && this.b ? (this.b.t - this.a.t) / 1000 : 0; return { h, u: h ? Math.min(1, Math.max(0, (this.t - this.a!.t) / 1000 / h)) : 0 }; }
  /** Where an object is on screen now (km), or false when it is gone. */
  place(i: number, out: number[]) {
    const { a, b } = this; if (!a || !b || i < 0 || i >= a.n || i >= b.n) return false; const k = i * 3, { h, u } = this.step;
    if (!a.pos[k] && !a.pos[k + 1] && !a.pos[k + 2]) return false; if (!b.pos[k] && !b.pos[k + 1] && !b.pos[k + 2]) return false;
    for (let c = 0; c < 3; c++) out[c] = hermite(a.pos, a.vel, b.pos, b.vel, k + c, u, h);
    return true;
  }
  dispose() { this.dead = true; this.worker.terminate(); }
}
