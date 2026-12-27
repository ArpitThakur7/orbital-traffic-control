import type { Crash, Plan, Run } from '../shared/chain.ts';
import type { Leo } from '../shared/leo.ts';
import { TYPES } from './theme.ts';

/** In the order the engine counts them. Checked for colour-blind separation in the order STACK draws them. */
export const KINDS = [{ label: 'Working satellites', color: TYPES.PAY.color }, { label: 'Dead satellites and rocket stages', color: TYPES['R/B'].color }, { label: 'Old debris', color: TYPES.DEB.color }, { label: 'New debris', color: '#e8743b' }] as const;
export const STACK = [2, 1, 0, 3] as const;

export const YEARS = 100, OTHERS = 12;
const base: Plan = { years: YEARS, launches: true, dodge: 0.99, tidy: 0.9, remove: 0, strikes: 0, silent: false, first: 0 };
export const PRESETS: { name: string; about: string; plan: Plan }[] = [
  { name: 'Nobody bothers', about: 'Fleets stay the size they are now, but nobody steers clear and nobody brings old satellites down.', plan: { ...base, dodge: 0, tidy: 0 } },
  { name: 'Every satellite goes silent', about: 'Say, after a huge solar storm. Nobody can steer, and nothing new is launched.', plan: { ...base, launches: false, dodge: 0, tidy: 0, silent: true } },
  { name: 'Everyone does their part', about: 'Fleets stay the size they are now, steer clear 99% of the time, and 90% come down when they retire.', plan: base },
  { name: 'War in orbit', about: 'Thirty satellites, picked at random, are shot down in the first month.', plan: { ...base, strikes: 30 } },
  { name: 'We stop launching today', about: 'Satellites live out their lives and come down. Is that enough?', plan: { ...base, launches: false } },
  { name: 'We clean up', about: 'Ten of the riskiest dead objects are removed every year.', plan: { ...base, tidy: 0.95, remove: 10 } },
];
const same = (a: Plan, b: Plan) => JSON.stringify(a) === JSON.stringify(b);
export const presetOf = (p: Plan) => PRESETS.find((x) => same(x.plan, p));

export const chainLink = (p: Plan, seed = 1) => `#chain/${[+p.launches, Math.round(p.dodge * 100), Math.round(p.tidy * 100), p.remove, p.strikes, +p.silent, p.first, seed].join('/')}`;
/** Reads a shared link. Anything out of range is pulled back in. */
export function readPlan(route: string): { plan: Plan; seed: number } {
  const v = route.split('/').map(Number); if (v.length !== 8 || !v.every(Number.isFinite)) return { plan: PRESETS[0].plan, seed: 1 };
  const [launches, dodge, tidy, remove, strikes, silent, first, seed] = v, within = (x: number, hi: number) => Math.min(hi, Math.max(0, Math.round(x)));
  return { plan: { years: YEARS, launches: !!launches, dodge: within(dodge, 100) / 100, tidy: within(tidy, 100) / 100, remove: within(remove, 50), strikes: within(strikes, 100), silent: !!silent, first: within(first, 1e9) }, seed: Math.max(1, within(seed, 1e6)) };
}

/** Did debris from an earlier crash in this run take part? That is what makes it a chain. */
export const fed = (run: Pick<Run, 'record'>, c: Crash) => run.record.type[c.a] === 3 || (c.b >= 0 && run.record.type[c.b] === 3);

/** What every other future is boiled down to. */
export interface Brief { seed: number; /** Everything up, by year. */ up: Float32Array; crashes: number; fed: number }
export const brief = (run: Run, seed: number): Brief => ({ seed, up: Float32Array.from(run.counts[0], (_, y) => run.counts.reduce((n, c) => n + c[y], 0)), crashes: run.crashes.length, fed: run.crashes.filter((c) => fed(run, c)).length });

/** The crashes the film slows down for: the ones that made most debris, well apart, and always the first thing that happens. */
export function chapters(run: Pick<Run, 'crashes'>, most = 9, apart = 900): number[] {
  const out = run.crashes.length ? [0] : [];
  for (const i of run.crashes.map((_, i) => i).sort((a, b) => run.crashes[b].pieces - run.crashes[a].pieces)) { if (out.length >= most) break; if (out.every((j) => Math.abs(run.crashes[j].day - run.crashes[i].day) > apart)) out.push(i); }
  return out.sort((a, b) => a - b);
}

export function nameOf(run: Pick<Run, 'record' | 'crashes'>, leo: Leo, i: number, yearOf: (day: number) => number) {
  const { type, who, crash, born } = run.record; if (type[i] === 3) return `a piece from the ${yearOf(run.crashes[crash[i]].day)} crash`;
  if (who[i] < 0) return 'an unknown object';
  const name = leo.names[leo.name[who[i]]].replace(/ DEB$/, ' debris').replace(/ R\/B$/, ' rocket stage'); return born[i] > 0 ? `a replacement for ${name}` : name;
}
