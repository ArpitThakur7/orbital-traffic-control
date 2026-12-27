import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ConjunctionFile, EventRow } from '../../shared/encounter.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { clock } from '../clock.ts';
import { BAND_KM } from '../filters.ts';
import { encounterLink } from '../route.ts';
import { Bars } from '../ui/Bars.tsx';
import { chance, count, day, gap, until, utc } from '../ui/format.ts';
import { useTick } from '../ui/hooks.ts';

const SPANS = [['all', '7 days', Infinity], ['day', '24 hours', 86400e3], ['6h', '6 hours', 6 * 3600e3]] as const;
type Name = (id: number) => SpaceObject | undefined;

export function Threats({ file, nameOf, stale }: { file: ConjunctionFile; nameOf: Name; stale: boolean }) {
  useTick(30e3);
  const [span, setSpan] = useState<(typeof SPANS)[number][0]>('all'), [text, setText] = useState(''), [band, setBand] = useState<number | null>(null), [sort, setSort] = useState<'d' | 't' | 'v'>('d'), [shown, setShown] = useState(40);
  const now = clock.now(), minute = Math.floor(now / 60e3);
  const rows = useMemo(() => {
    const q = text.trim().toUpperCase(), max = SPANS.find((s) => s[0] === span)![2], k = { d: 3, t: 2, v: 4 }[sort], from = minute * 60e3;
    return file.events
      .filter((e) => e[2] > from && e[2] < from + max && (band === null || Math.floor(e[5] / BAND_KM) === band) && (!q || [e[0], e[1]].some((id) => String(id) === q || nameOf(id)?.name.toUpperCase().includes(q))))
      .sort((x, y) => (sort === 'v' ? y[k] - x[k] : x[k] - y[k]));
  }, [file, span, text, band, sort, minute, nameOf]);
  const T = file.totals, most = Math.max(...file.matrix.flat(), 1);

  return (
    <div className="page threats">
      <header>
        <h2 className="title">{count(T.under100m)} predicted misses under 100 m in the next 7 days</h2>
        <p>We checked every pair among {count(file.objects)} objects and found {count(T.listed)} approaches under 5 km. Another {count(T.sameFleet)} were between satellites of the same working fleet, whose operator steers them apart, so they are left out.</p>
        <p>These come from public orbits, which are off by a kilometre or more. Read a 10 m miss as "very close", not as 10 m. <a href="#accuracy">See how far predictions move</a></p>
        {stale && <p className="warn">⚠ These were screened with an older catalog than the globe is using.</p>}
      </header>

      <div className="controls">
        <div className="speeds" role="group" aria-label="Time span">{SPANS.map(([k, l]) => <button key={k} aria-pressed={span === k} onClick={() => setSpan(k)}>{l}</button>)}</div>
        <input type="search" aria-label="Filter by object name or catalog number" placeholder="Filter by name, like COSMOS" value={text} onChange={(e) => setText(e.target.value)} />
        <p role="status">{count(rows.length)} of the {count(file.events.length)} closest{band !== null && <>, at {band * BAND_KM} to {(band + 1) * BAND_KM} km <button className="link" onClick={() => setBand(null)}>Any height</button></>}</p>
      </div>

      <Scatter rows={rows} nameOf={nameOf} from={file.from} to={file.to} now={now} />

      <div className="pair">
        <section><h3>Where approaches happen</h3>
          <Bars picked={band} onPick={(k) => { const b = 15 - k; setBand(band === b ? null : b); }} bars={file.bands.slice(0, 16).map((value, k) => ({ label: `${count(k * BAND_KM)} km`, value, tip: `${count(k * BAND_KM)} to ${count((k + 1) * BAND_KM)} km: ${count(value)} approaches under 5 km` })).reverse()} />
        </section>
        <section><h3>Who meets whom</h3>
          <div className="scroll"><table className="matrix"><thead><tr><td />{file.groups.map((g) => <th key={g} scope="col"><span>{g}</span></th>)}</tr></thead>
            <tbody>{file.groups.map((g, i) => <tr key={g}><th scope="row">{g}</th>{file.matrix[i].map((n, j) => <td key={j} style={{ ['--heat' as string]: Math.sqrt(n / most) }} data-hot={Math.sqrt(n / most) > 0.62 || undefined} data-tip={`${g} and ${file.groups[j]}: ${count(n)}`}>{n >= 1000 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}k` : n || ''}</td>)}</tr>)}</tbody></table></div>
        </section>
      </div>

      <section><h3>Closest approaches</h3>
        {rows.length === 0 ? <p className="empty">Nothing matches. Try a longer time span or a different name.</p> : (
          <div className="scroll"><table className="events">
            <thead><tr><th>Objects</th><th aria-sort={sort === 'd' ? 'ascending' : undefined}><button onClick={() => setSort('d')}>Predicted miss</button></th><th aria-sort={sort === 't' ? 'ascending' : undefined}><button onClick={() => setSort('t')}>When (UTC)</button></th><th aria-sort={sort === 'v' ? 'descending' : undefined}><button onClick={() => setSort('v')}>Closing speed</button></th><th>Height</th><th>Collision chance</th></tr></thead>
            <tbody>{rows.slice(0, shown).map(([a, b, t, d, v, alt, p]) => (
              <tr key={`${a}-${b}-${t}`}><td><a href={encounterLink(a, b, t)}>{nameOf(a)?.name ?? a}<br />{nameOf(b)?.name ?? b}</a></td><td><strong>{gap(d)}</strong></td><td>{day(t)} {utc(t).slice(0, 5)}<br /><small>{until(t - now)}</small></td><td>{v.toFixed(1)} km/s</td><td>{count(Math.round(alt))} km</td><td>{chance(p)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
        {rows.length > shown && <button className="more" onClick={() => setShown(shown + 100)}>Show 100 more</button>}
        <p className="fine">"Collision chance" is the highest it could be for that miss distance, whatever the position error. The actual chance is almost always far lower.</p>
      </section>
    </div>
  );
}

const H = 300, L = 52, B = 26;

function Scatter({ rows, nameOf, from, to, now }: { rows: EventRow[]; nameOf: Name; from: number; to: number; now: number }) {
  const svg = useRef<SVGSVGElement>(null), [hot, setHot] = useState<EventRow | null>(null), [W, setW] = useState(1000); // drawn at its real width, so text stays readable on phones
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width))); o.observe(svg.current!); return () => o.disconnect(); }, []);
  const top = Math.max(0.1, ...rows.map((e) => e[3])), step = [0.05, 0.1, 0.2, 0.5, 1, 2].find((s) => top / s <= 5) ?? 5, max = Math.ceil(top / step) * step;
  const x = (t: number) => L + ((t - from) / (to - from)) * (W - L - 8), y = (d: number) => 8 + (1 - d / max) * (H - B - 8);
  const find = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    let best: EventRow | null = null, bd = 18 ** 2;
    for (const row of rows) { const d2 = (x(row[2]) - px) ** 2 + (y(row[3]) - py) ** 2; if (d2 < bd) { bd = d2; best = row; } }
    return best;
  };
  const days = Array.from({ length: 8 }, (_, k) => Math.ceil(from / 86400e3) * 86400e3 + k * 86400e3).filter((t) => t < to);
  return (
    <figure className="scatter">
      <figcaption><h3>Each dot is one of the closest 2,000 approaches</h3><p><i />Under 100 m <i className="calm" />100 m or more</p></figcaption>
      <div>
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Predicted miss distance over time for ${rows.length} approaches. The table below lists them.`} style={{ cursor: hot ? 'pointer' : 'default' }}
          onPointerMove={(e) => setHot(find(e))} onPointerLeave={() => setHot(null)} onClick={() => { if (hot) location.hash = encounterLink(hot[0], hot[1], hot[2]); }}>
          {Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step).map((d) => <g key={d}><line x1={L} x2={W} y1={y(d)} y2={y(d)} /><text x={L - 8} y={y(d) + 4} textAnchor="end">{gap(d)}</text></g>)}
          {days.filter((_, k) => W > 620 || k % 2 === 0).map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor="middle">{day(t)}</text>)}
          {now > from && now < to && <line className="now-line" x1={x(now)} x2={x(now)} y1={8} y2={H - B} />}
          {rows.map((e) => <circle key={`${e[0]}-${e[1]}-${e[2]}`} cx={x(e[2])} cy={y(e[3])} r={e[3] < 0.1 ? 4 : 2.6} className={e[3] < 0.1 ? 'near' : undefined} />)}
          {hot && <circle className="ring" cx={x(hot[2])} cy={y(hot[3])} r={9} />}
        </svg>
        {hot && <p className="tip" style={{ left: `${(x(hot[2]) / W) * 100}%`, top: `${(y(hot[3]) / H) * 100}%`, translate: x(hot[2]) > W * 0.7 ? 'calc(-100% - 14px) -50%' : '14px -50%' }}><strong>{gap(hot[3])}</strong> {nameOf(hot[0])?.name} and {nameOf(hot[1])?.name}<br />{day(hot[2])} {utc(hot[2]).slice(0, 5)} UTC</p>}
      </div>
    </figure>
  );
}
