import { useState } from 'react';
import { BAND, BANDS } from '../../shared/engine.ts';
import { count } from './format.ts';

const W = 340, L = 44, ROW = 5, H = BANDS * ROW + 22, ORDER = [2, 1, 0, 3];

/** How many objects are at each height, drawn the way up they are. */
export function Skyline({ heights, kinds }: { heights: Uint16Array; kinds: { label: string; color: string }[] }) {
  const [at, setAt] = useState<number | null>(null), total = (b: number) => ORDER.reduce((s, k) => s + heights[b * 4 + k], 0), all = Array.from({ length: BANDS }, (_, b) => total(b)), top = Math.max(10, ...all), X = (n: number) => (n / top) * (W - L - 6), Y = (b: number) => (BANDS - 1 - b) * ROW + 4, busy = all.indexOf(Math.max(...all));
  return (
    <div className="plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Objects at each height up to 2,000 km. The busiest is ${busy * BAND} to ${(busy + 1) * BAND} km, with ${count(all[busy])}.`} onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(), b = BANDS - 1 - Math.floor((((e.clientY - r.top) / r.height) * H - 4) / ROW); setAt(b >= 0 && b < BANDS ? b : null); }}>
        {[0, 500, 1000, 1500, 2000].map((v) => <g key={v}><line x1={L} x2={W - 6} y1={Y(v / BAND) + ROW} y2={Y(v / BAND) + ROW} /><text x={L - 5} y={Y(v / BAND) + ROW + 4} textAnchor="end">{v ? count(v) : '0 km'}</text></g>)}
        {all.map((_, b) => { let x = L; return ORDER.map((k) => { const w = X(heights[b * 4 + k]), at = x; x += w; return w > 0.2 ? <rect key={`${b}-${k}`} x={at} y={Y(b) + 0.5} width={w} height={ROW - 1} fill={kinds[k].color} /> : null; }); })}
        {at !== null && <rect className="band" x={L} y={Y(at)} width={W - L - 6} height={ROW} />}
        <text x={L} y={H - 2}>0</text><text x={W - 6} y={H - 2} textAnchor="end">{count(top)} objects</text>
      </svg>
      {at !== null && <p className="tip" style={{ right: '3%', top: at > BANDS / 2 ? 'auto' : 4, bottom: at > BANDS / 2 ? 24 : 'auto' }}><b>{at * BAND} to {(at + 1) * BAND} km</b>{ORDER.toReversed().map((k) => <span key={k}><i style={{ background: kinds[k].color }} />{kinds[k].label}: {count(heights[at * 4 + k])}</span>)}</p>}
    </div>
  );
}
