import { chain, type Plan } from '../../shared/chain.ts';
import { readLeo, type LeoFile } from '../../shared/leo.ts';
import { brief } from '../chain.ts';

/** full: send back everything the film needs. Otherwise only the totals. */
export interface Order { file: LeoFile; plan: Plan; seeds: number[]; full: boolean }

self.onmessage = ({ data: { file, plan, seeds, full } }: MessageEvent<Order>) => {
  const leo = readLeo(file);
  for (const seed of seeds) {
    const run = chain(leo, plan, seed, full ? (year, up, crashes) => self.postMessage({ year, up, crashes }) : undefined);
    if (full) self.postMessage({ run }, { transfer: Object.values(run.record).flatMap((x) => (typeof x === 'number' ? [] : [x.buffer as ArrayBuffer])) });
    else self.postMessage({ brief: brief(run, seed) });
  }
};
