import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { SHELL, SHELLS, hitOdds, type Run } from '../../shared/chain.ts';
import { KINDS, STACK, YEARS, type Brief } from '../chain.ts';
import { count, odds } from './format.ts';

const W = 1000, H = 100, DAYS = YEARS * 365.25;
const upTo = (most: number) => { const p = 10 ** Math.floor(Math.log10(most)), k = most / p; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 3 ? 3 : k <= 5 ? 5 : 10) * p; };

/** The whole century as one chart, which is also the control you drag to move through it. Thin lines are other futures under the same rules. */
export function FutureChart({ run, others, marks, first, slider, cursor, title, onSeek, onVisit }: { run: Run; others: Brief[]; marks: number[]; first: number; slider: RefObject<HTMLInputElement | null>; cursor: RefObject<HTMLElement | null>; title: (crash: number) => string; onSeek: (day: number) => void; onVisit: (crash: number) => void }) {
  const [at, setAt] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), { counts, crashes } = run;
  const { layers, lines, top } = useMemo(() => {
    const total = Array.from(counts[0], (_, y) => counts.reduce((n, c) => n + c[y], 0)), top = Math.max(...total, ...others.map((o) => Math.max(...o.up))) * 1.05, X = (y: number) => ((y / YEARS) * W).toFixed(1), Y = (v: number) => (H * (1 - v / top)).toFixed(1), sums = total.map(() => 0);
    const layers = STACK.map((k) => { const under = sums.map((v, y) => `${X(y)} ${Y(v)}`).reverse(); counts[k].forEach((v, y) => { sums[y] += v; }); return { k, d: `M${sums.map((v, y) => `${X(y)} ${Y(v)}`).join('L')}L${under.join('L')}Z` }; });
    return { layers, top, lines: others.map((o) => `M${Array.from(o.up, (v, y) => `${X(y)} ${Y(v)}`).join('L')}`) };
  }, [counts, others]);
  const move = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); setAt(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * YEARS)); }, step = upTo(top / 2.6), levels = [step, 2 * step].filter((v) => v < top * 0.95);
  return (
    <div className="timeline">
      <div className="chart" ref={box} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {levels.map((v) => <line key={v} x1={0} x2={W} y1={H * (1 - v / top)} y2={H * (1 - v / top)} />)}
          {layers.map(({ k, d }) => <path key={k} d={d} fill={KINDS[k].color} />)}
          {lines.map((d, i) => <path key={i} className="other" d={d} />)}
        </svg>
        {levels.map((v) => <span key={v} className="level" style={{ top: `${(1 - v / top) * 100}%` }}>{count(v)} in low orbit</span>)}
        <i className="playhead" ref={cursor} />
        {at !== null && <i className="playhead" data-hover style={{ left: `${(at / YEARS) * 100}%` }} />}
        <input ref={slider} type="range" min={0} max={DAYS} step={1} defaultValue={0} aria-label="Move through time" onChange={(e) => onSeek(+e.target.value)} onPointerUp={(e) => e.currentTarget.blur()} />
        {at !== null && <p className="tip" style={at > YEARS / 2 ? { right: `${100 - (at / YEARS) * 100 + 1}%` } : { left: `${(at / YEARS) * 100 + 1}%` }}><b>{first + at}</b>{[...STACK].reverse().map((k) => <span key={k}><i style={{ background: KINDS[k].color }} />{KINDS[k].label}: {count(Math.round(counts[k][at]))}</span>)}<span>Crashes so far: {crashes.filter((c) => c.day <= at * 365.25).length}</span></p>}
      </div>
      <div className="marks">
        {marks.map((i) => <button key={i} style={{ left: `${(crashes[i].day / DAYS) * 100}%` }} onClick={() => onVisit(i)} aria-label={title(i)} data-name={title(i)} />)}
        {Array.from({ length: 11 }, (_, k) => k * 10).map((y) => <span key={y} style={{ left: `${y}%` }}>{first + y}</span>)}
      </div>
    </div>
  );
}

// One hue from the panel up to near white, on a log scale: under 1 in 20,000 is empty, 1 in 10 and worse is full.
const RAMP = [[29, 39, 45], [92, 58, 34], [168, 92, 40], [226, 150, 78], [255, 232, 200]], EMPTY = Math.log(1 / 20000), FULL = Math.log(1 / 10);
export const heatOf = (p: number) => { const x = Math.min(0.9999, Math.max(0, (Math.log(Math.max(p, 1e-9)) - EMPTY) / (FULL - EMPTY))) * (RAMP.length - 1), k = Math.floor(x), f = x - k; return RAMP[k].map((v, c) => Math.round(v + (RAMP[k + 1][c] - v) * f)) as [number, number, number]; };
const LOW = 8, HIGH = 64; // shells from 200 to 1,600 km

/** How dangerous each height becomes, year by year. */
export function HeatMap({ run, first, day, onSeek }: { run: Run; first: number; day: number; onSeek: (day: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), [at, setAt] = useState<{ y: number; s: number } | null>(null), rows = HIGH - LOW;
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!; c.width = YEARS + 1; c.height = rows; const im = g.createImageData(YEARS + 1, rows);
    for (let y = 0; y <= YEARS; y++) for (let s = 0; s < rows; s++) im.data.set([...heatOf(hitOdds(run.density[y * SHELLS + LOW + s], 5)), 255], ((rows - 1 - s) * (YEARS + 1) + y) * 4);
    g.putImageData(im, 0, 0);
  }, [run, rows]);
  const spot = (e: PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { y: Math.min(YEARS, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * (YEARS + 1)))), s: Math.min(rows - 1, Math.max(0, rows - 1 - Math.floor(((e.clientY - r.top) / r.height) * rows))) }; };
  const top = (km: number) => `${(1 - (km / SHELL - LOW) / rows) * 100}%`;
  return <>
    <div className="heat">
      <canvas ref={ref} role="img" aria-label="Danger by height and year. The table below gives the figures for places people use." onPointerMove={(e) => setAt(spot(e))} onPointerLeave={() => setAt(null)} onClick={(e) => { const r = ref.current!.getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * DAYS); }} />
      {[400, 800, 1200].map((v) => <span key={v} style={{ top: top(v) }}>{count(v)} km</span>)}
      <i className="playhead" style={{ left: `${(day / DAYS) * 100}%` }} />
      {at && <p className="tip" style={{ top: `${(1 - at.s / rows) * 100}%`, ...(at.y > YEARS / 2 ? { right: `${100 - at.y + 2}%` } : { left: `${at.y + 2}%` }) }}><b>{first + at.y}, {count((LOW + at.s) * SHELL)} km</b>{odds(hitOdds(run.density[at.y * SHELLS + LOW + at.s], 5))}</p>}
    </div>
    <p className="key ramp">{[5000, 1000, 100, 10].map((n) => <span key={n}><i style={{ background: `rgb(${heatOf(1 / n)})` }} />1 in {count(n)}</span>)}</p>
  </>;
}
