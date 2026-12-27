import { hermite } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import type { Ask, Frame } from '../workers/orbits.ts';

/** Keeps two computed moments either side of the clock. Drawing and picking interpolate between them. */
export class Feed {
  a?: Frame; b?: Frame;
  version = 0;
  u = 0;
  private next?: Frame;
  private busy = true;
  private worker = new Worker(new URL('../workers/orbits.ts', import.meta.url), { type: 'module' });

  constructor(objects: SpaceObject[], onError: (message: string) => void) {
    this.worker.onerror = (e) => onError(e.message);
    this.worker.onmessage = ({ data }: MessageEvent<'ready' | Frame[]>) => {
      this.busy = false;
      if (data === 'ready') return;
      if (data.length === 2) { [this.a, this.b] = data; this.next = undefined; this.version++; }
      else if (data[0].t > this.b!.t) this.next = data[0];
    };
    this.ask({ objects });
  }

  private ask(m: Ask) { this.busy = true; this.worker.postMessage(m); }

  /** Seconds between the two moments. */
  get gap() { return this.a && this.b ? (this.b.t - this.a.t) / 1000 : 1; }

  update(t: number, warp: number) {
    const step = Math.min(240, Math.max(20, warp * 0.5)) * 1000;
    if (this.b && this.next && t > this.b.t && t <= this.next.t) { this.a = this.b; this.b = this.next; this.next = undefined; this.version++; }
    const inside = this.a && this.b && t >= this.a.t && t <= this.b.t;
    if (!this.busy) {
      if (!inside) this.ask({ times: [t, t + step] });
      else if (!this.next) this.ask({ times: [this.b!.t + step] });
    }
    this.u = this.a ? Math.min(1, Math.max(0, (t - this.a.t) / (this.gap * 1000))) : 0;
  }

  /** Writes object i's position (km) into out. False when it has none at this time. */
  position(i: number, out: Float64Array | number[]) {
    const { a, b } = this, k = i * 3;
    if (!a || !b || (!a.pos[k] && !a.pos[k + 1]) || (!b.pos[k] && !b.pos[k + 1])) return false;
    for (let c = 0; c < 3; c++) out[c] = hermite(a.pos, a.vel, b.pos, b.vel, k + c, this.u, this.gap);
    return true;
  }

  dispose() { this.worker.terminate(); }
}
