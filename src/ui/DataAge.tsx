import { age } from './format.ts';
import { useTick } from './hooks.ts';

export function DataAge({ fetchedAt }: { fetchedAt: string }) {
  useTick(30e3);
  const old = Date.now() - Date.parse(fetchedAt), stale = old > 86400e3;
  return <p className="age" data-stale={stale || undefined}>{stale ? `⚠ Orbits are ${age(old)} old, so positions may be off` : `Orbits updated ${age(old)} ago`}</p>;
}
