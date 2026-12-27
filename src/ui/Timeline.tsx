import { useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { EVENTS, dateOf, dayOf, type History, type monthly } from '../../shared/history.ts';
import { TYPES, TYPE_KEYS } from '../theme.ts';
import { count } from './format.ts';

export const month = (day: number) => dateOf(day).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const yearOf = (day: number) => dateOf(day).getUTCFullYear();
const W = 1000, H = 84, B = 26; // the crowd in orbit above, launches a year below

/** The whole of space history as one chart, which is also the control you drag to move through it. */
export function Timeline({ history, months, slider, cursor, onSeek, onVisit }: { history: History; months: ReturnType<typeof monthly>; slider: RefObject<HTMLInputElement | null>; cursor: RefObject<HTMLElement | null>; onSeek: (day: number) => void; onVisit: (e: (typeof EVENTS)[number]) => void }) {
  const [at, setAt] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), { today, launches } = history, pct = (d: number) => (d / today) * 100;
  const { layers, top, most } = useMemo(() => {
    const sums = months.days.map(() => 0), top = Math.max(...months.days.map((_, i) => months.counts.reduce((n, c) => n + c[i], 0))) * 1.04, X = (i: number) => ((months.days[i] / today) * W).toFixed(1), Y = (v: number) => (H * (1 - v / top)).toFixed(1);
    const layers = months.counts.map((c) => { const under = sums.map((v, i) => `${X(i)} ${Y(v)}`).reverse(); c.forEach((v, i) => { sums[i] += v; }); return `M${sums.map((v, i) => `${X(i)} ${Y(v)}`).join('L')}L${under.join('L')}Z`; });
    return { layers, top, most: Math.max(...launches) };
  }, [months, today, launches]);
  const move = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); setAt(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * today)); };
  const seen = at === null ? null : months.daily.map((c) => c[at]), y = at === null ? 0 : yearOf(at), levels = [10000, 20000, 30000].filter((v) => v < top);
  return (
    <div className="timeline">
      <div className="chart" ref={box} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H + B}`} preserveAspectRatio="none" aria-hidden="true">
          {levels.map((v) => <line key={v} x1={0} x2={W} y1={H * (1 - v / top)} y2={H * (1 - v / top)} />)}
          {layers.map((d, k) => <path key={k} d={d} fill={TYPES[TYPE_KEYS[k]].color} />)}
          {launches.map((n, k) => { const a = Math.max(0, dayOf(`${1957 + k}-01-01`)), b = Math.min(today, dayOf(`${1958 + k}-01-01`)); return <rect key={k} x={(a / today) * W + 1} width={Math.max(1, ((b - a) / today) * W - 2)} y={H + B - (n / most) * (B - 5)} height={(n / most) * (B - 5)} />; })}
        </svg>
        {levels.map((v) => <span key={v} className="level" style={{ top: `${((H * (1 - v / top)) / (H + B)) * 100}%` }}>{count(v)}</span>)}
        <span className="level" style={{ top: `${(H / (H + B)) * 100}%` }}>Launches a year</span>
        <i className="playhead" ref={cursor} />
        {at !== null && <i className="playhead" data-hover style={{ left: `${pct(at)}%` }} />}
        <input ref={slider} type="range" min={0} max={today} step={1} defaultValue={0} aria-label="Move through time" onChange={(e) => onSeek(+e.target.value)} onPointerUp={(e) => e.currentTarget.blur()} />
        {seen && <p className="tip" style={at! > today / 2 ? { right: `${100 - pct(at!) + 1}%` } : { left: `${pct(at!) + 1}%` }}><b>{month(at!)}</b><span>{count(seen.reduce((a, b) => a + b))} in orbit</span>{seen.map((n, k) => <span key={k}><i style={{ background: TYPES[TYPE_KEYS[k]].color }} />{TYPES[TYPE_KEYS[k]].label}: {count(n)}</span>)}<span>Launches in {y}: {launches[y - 1957]}</span></p>}
      </div>
      <div className="marks">
        {EVENTS.map((e) => <button key={e.title} style={{ left: `${pct(e.day)}%` }} onClick={() => onVisit(e)} aria-label={`${e.title}, ${month(e.day)}`} data-name={`${e.title}, ${yearOf(e.day)}`} />)}
        {[1960, 1970, 1980, 1990, 2000, 2010, 2020].map((v) => <span key={v} style={{ left: `${pct(dayOf(`${v}-01-01`))}%` }}>{v}</span>)}
      </div>
    </div>
  );
}
