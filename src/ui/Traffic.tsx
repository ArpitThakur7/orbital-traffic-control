import { useMemo } from 'react';
import type { SpaceObject } from '../../shared/types.ts';
import { ALL, BAND_KM, BANDS, REGIMES, REGIME_KEYS, matches, type Facts, type Filters } from '../filters.ts';
import { TYPES, TYPE_KEYS } from '../theme.ts';
import { count, owner } from './format.ts';

const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

export function Traffic({ objects, facts, filters, onChange }: { objects: SpaceObject[]; facts: Facts[]; filters: Filters; onChange: (f: Filters) => void }) {
  // Each group counts what the other filters let through, so a number is what you get by clicking it.
  const n = useMemo(() => {
    const types: Record<string, number> = {}, regimes: Record<string, number> = {}, owners: Record<string, number> = {}, bands = Array.from({ length: BANDS }, () => ({}) as Record<string, number>);
    let shown = 0;
    objects.forEach((o, i) => {
      const x = facts[i], pass = (f: Partial<Filters>) => matches(o, x, { ...filters, ...f });
      if (pass({})) shown++;
      if (pass({ types: ALL.types })) types[o.type] = (types[o.type] ?? 0) + 1;
      if (pass({ regimes: ALL.regimes })) regimes[x.regime] = (regimes[x.regime] ?? 0) + 1;
      if (pass({ owner: null })) owners[o.owner] = (owners[o.owner] ?? 0) + 1;
      if (x.band >= 0 && pass({ band: null })) bands[x.band][o.type] = (bands[x.band][o.type] ?? 0) + 1;
    });
    const sum = bands.map((b) => Object.values(b).reduce((a, c) => a + c, 0));
    return { shown, types, regimes, bands, sum, top: Math.max(1, ...sum), owners: Object.entries(owners).sort((a, b) => b[1] - a[1]).slice(0, 6) };
  }, [objects, facts, filters]);
  const filtered = n.shown !== objects.length, most = Math.max(1, n.owners[0]?.[1] ?? 1);

  return (
    <aside className="traffic" aria-label="Traffic and filters">
      <div className="showing"><p role="status"><strong>{count(n.shown)}</strong> {filtered ? `of ${count(objects.length)} shown` : 'objects on the scope'}</p>{filtered && <button onClick={() => onChange(ALL)}>Show all</button>}</div>

      <section><h2>Type</h2><div className="checks">
        {TYPE_KEYS.filter((t) => objects.some((o) => o.type === t)).map((t) => (
          <label key={t}><input type="checkbox" checked={filters.types.includes(t)} onChange={() => onChange({ ...filters, types: toggle(filters.types, t) })} /><i style={{ background: TYPES[t].color }} />{TYPES[t].label}<span>{count(n.types[t] ?? 0)}</span></label>
        ))}
      </div></section>

      <section><h2>Orbit</h2><div className="checks">
        {REGIME_KEYS.map((r) => <label key={r}><input type="checkbox" checked={filters.regimes.includes(r)} onChange={() => onChange({ ...filters, regimes: toggle(filters.regimes, r) })} />{REGIMES[r]}<span>{count(n.regimes[r] ?? 0)}</span></label>)}
      </div></section>

      <section><h2>Low orbit by altitude</h2><div className="skyline">
        {n.bands.map((b, k) => ({ b, k })).reverse().map(({ b, k }) => {
          const label = `${count(k * BAND_KM)} to ${count((k + 1) * BAND_KM)} km: ${count(n.sum[k])} objects`, parts = TYPE_KEYS.filter((t) => b[t]).map((t) => `${count(b[t])} ${TYPES[t].label.toLowerCase()}`).join(', ');
          return (
            <button key={k} aria-pressed={filters.band === k} aria-label={parts ? `${label} (${parts})` : label} data-tip={parts ? `${label}\n${parts}` : label} onClick={() => onChange({ ...filters, band: filters.band === k ? null : k })}>
              <small>{k % 5 === 0 ? count(k * BAND_KM) : ''}</small>
              <span className="bar" style={{ width: `${(n.sum[k] / n.top) * 100}%` }}>{TYPE_KEYS.filter((t) => b[t]).map((t) => <i key={t} style={{ flexGrow: b[t], background: TYPES[t].color }} />)}</span>
            </button>
          );
        })}
      </div><p className="axis">Height in km. Longest bar: {count(n.top)}</p></section>

      <section><h2>Owner</h2><div className="owners">
        {n.owners.map(([code, c]) => (
          <button key={code} aria-pressed={filters.owner === code} onClick={() => onChange({ ...filters, owner: filters.owner === code ? null : code })}><span>{owner(code)}</span><span>{count(c)}</span><i style={{ width: `${(c / most) * 100}%` }} /></button>
        ))}
      </div></section>
      <p className="fine">Covers working satellites and three debris fields, about 6 in 10 of the objects with public orbits. Data from CelesTrak and the US Space Force catalog. Positions are estimates and not for operational use.</p>
    </aside>
  );
}
