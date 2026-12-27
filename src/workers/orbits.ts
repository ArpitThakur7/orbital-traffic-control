import { BulkPropagator, EciBaseCalculator, createSingleThreadRuntime } from 'satellite.js';
import { toRecord } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';

export interface Frame { t: number; pos: Float32Array<ArrayBuffer>; vel: Float32Array<ArrayBuffer> }
export type Ask = { objects: SpaceObject[] } | { times: number[] };

const build = async (objects: SpaceObject[]) => {
  const p = new BulkPropagator({ runtime: await createSingleThreadRuntime(), calculators: [new EciBaseCalculator()], satRecsCount: objects.length, datesCount: 1 });
  p.setSatRecs(objects.map((o) => toRecord(o)));
  return p;
};
let prop: Awaited<ReturnType<typeof build>>;

onmessage = async ({ data }: MessageEvent<Ask>) => {
  if ('objects' in data) { prop = await build(data.objects); postMessage('ready'); return; }
  const frames: Frame[] = data.times.map((t) => {
    prop.setDates([new Date(t)]);
    prop.run();
    const { position, velocity, error } = prop.getRawOutput().eci, pos = new Float32Array(position), vel = new Float32Array(velocity);
    // Marks objects whose orbit fails at this time. Everything downstream skips the exact centre of the Earth.
    for (let i = 0; i < error.length; i++) if (error[i] || !Number.isFinite(pos[i * 3])) pos.fill(0, i * 3, i * 3 + 3);
    return { t, pos, vel };
  });
  postMessage(frames, { transfer: frames.flatMap((f) => [f.pos.buffer, f.vel.buffer]) });
};
