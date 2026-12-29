import type { Recipe } from '../../shared/ground/shape.ts';
import { makeTile, type Tile } from '../../shared/ground/tiles.ts';

/** Tiles to make, nearest first. A new list replaces the last one. view: comes back with every tile, so answers for a planet you have left are easy to throw away. */
export interface Ask { view: number; recipe: Recipe; keys: number[] }
/** One finished tile, without the two lists that all tiles share. ms: how long it took. */
export interface Made { view: number; tile: Omit<Tile, 'index' | 'skirt'>; ms: number }

/** One tile at a time. After each one it waits for breathe(), so a new list gets in and what nobody wants any more is never made. */
export function maker(send: (made: Made, buffers: ArrayBuffer[]) => void, breathe: () => Promise<unknown>) {
  let ask: Ask, busy = false;
  return async (next: Ask) => {
    ask = next; if (busy) return; busy = true;
    try {
      while (ask.keys.length) {
        const t = performance.now(), { index: _i, skirt: _s, ...tile } = makeTile(ask.recipe, ask.keys.shift()!);
        send({ view: ask.view, tile, ms: performance.now() - t }, [tile.points, tile.normals, tile.colours, tile.old, tile.oldNormals, tile.oldColours].map((a) => a.buffer)); await breathe();
      }
    } finally { busy = false; }
  };
}

if (typeof self !== 'undefined' && 'postMessage' in self && typeof document === 'undefined') {
  const { port1, port2 } = new MessageChannel(), work = maker((made, transfer) => self.postMessage(made, { transfer }), () => new Promise((r) => { port1.onmessage = r; port2.postMessage(0); })); // setTimeout would waste 4 ms each time
  self.onmessage = (e: MessageEvent<Ask>) => work(e.data);
}
