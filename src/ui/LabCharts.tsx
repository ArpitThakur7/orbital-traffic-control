import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { count } from './format.ts';

/** The two parents, in the film's own colours. Checked for colour-blind separation on the panel. */
export const PARENTS = ['#cf8130', '#4b98d8'] as const;

export interface Line { name: string; color: string; dashed?: boolean; points: [x: number, y: number][] }

/** Lines over time, with a crosshair that reads out every line. */
export function Lines({ lines, x, y, height = 130, now, label, ticks, yTicks, unit = count, when = (v: number) => (x[0] > 1000 ? String(Math.round(v)) : `Year ${Math.round(v)}`) }: { lines: Line[]; x: [number, number]; y: number; height?: number; now?: number; label: string; ticks: [number, string][]; yTicks: number[]; unit?: (n: number) => string; /** What to call a moment on the x axis. */ when?: (x: number) => string }) {
  const [at, setAt] = useState<number | null>(null), W = 340, L = 38, R = 8, T = 8, B = 20;
  const X = (v: number) => L + ((v - x[0]) / (x[1] - x[0])) * (W - L - R), Y = (v: number) => T + (1 - v / y) * (height - T - B);
  const near = (l: Line, v: number) => l.points.reduce((p, q) => (Math.abs(q[0] - v) < Math.abs(p[0] - v) ? q : p));
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), v = x[0] + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (x[1] - x[0]); setAt(Math.min(x[1], Math.max(x[0], v))); };
  const seen = at === null ? null : near(lines[0], at)[0];
  return (
    <div className="plot">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {yTicks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} /><text x={L - 5} y={Y(v) + 4} textAnchor="end">{unit(v)}</text></g>)}
        {ticks.map(([v, t]) => <text key={v} x={X(v)} y={height - 5} textAnchor={X(v) > W - 30 ? 'end' : X(v) < L + 12 ? 'start' : 'middle'}>{t}</text>)}
        {now !== undefined && now >= x[0] && now <= x[1] && <line className="cursor" x1={X(now)} x2={X(now)} y1={T} y2={height - B} />}
        {lines.map((l) => <path key={l.name} d={l.points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('')} stroke={l.color} strokeDasharray={l.dashed ? '4 3' : undefined} />)}
        {seen !== null && <><line className="cursor" x1={X(seen)} x2={X(seen)} y1={T} y2={height - B} />{lines.map((l) => { const p = near(l, seen); return <circle key={l.name} cx={X(p[0])} cy={Y(p[1])} r={4} fill={l.color} />; })}</>}
      </svg>
      {seen !== null && <p className="tip" style={X(seen) > W / 2 ? { right: `${100 - (X(seen) / W) * 100 + 3}%` } : { left: `${(X(seen) / W) * 100 + 3}%` }}><b>{when(seen)}</b>{lines.map((l) => <span key={l.name}><i style={{ background: l.color }} />{l.name}: {unit(near(l, seen)[1])}</span>)}</p>}
    </div>
  );
}

export interface Dots { /** minutes per orbit, highest km, lowest km, parent 0 or 1 */ rows: Float32Array; n: number }

/** John Gabbard's diagram: each piece is two dots, one for its highest point and one for its lowest, placed by how long it takes to go round. */
export function Gabbard({ dots, x, y, height = 170, label }: { dots: Dots; x: [number, number]; y: number; height?: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, draw = () => {
      const w = c.clientWidth, r = Math.min(2, devicePixelRatio), g = c.getContext('2d')!, L = 38, R = 8, T = 8, B = 20, X = (v: number) => L + ((v - x[0]) / (x[1] - x[0])) * (w - L - R), Y = (v: number) => T + (1 - v / y) * (height - T - B);
      if (!w) return;
      c.width = w * r; c.height = height * r; g.scale(r, r);
      g.font = '11px B612, sans-serif'; g.fillStyle = '#abbac0'; g.strokeStyle = '#42535c'; g.textAlign = 'right';
      for (let v = 0; v <= y; v += 500) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke(); g.fillText(count(v), L - 5, Y(v) + 4); }
      g.textAlign = 'center'; const step = x[1] - x[0] > 30 ? 10 : 5; for (let v = Math.ceil(x[0] / step) * step; v < x[1] - 2; v += step) g.fillText(v + step >= x[1] - 2 ? `${v} min` : String(v), X(v), height - 5);
      g.globalAlpha = 0.75;
      for (let k = 0; k < dots.n; k++) { // take turns from both ends, so neither parent covers the other
        const i = k % 2 ? dots.n - 1 - (k >> 1) : k >> 1, [p, hi, lo, from] = dots.rows.subarray(i * 4, i * 4 + 4); if (p < x[0] || p > x[1]) continue;
        g.fillStyle = PARENTS[from]; if (hi < y) g.fillRect(X(p) - 0.9, Y(hi) - 0.9, 1.8, 1.8); if (lo > 0) g.fillRect(X(p) - 0.9, Y(lo) - 0.9, 1.8, 1.8);
      }
    };
    draw();
    const o = new ResizeObserver(draw); o.observe(c);
    return () => o.disconnect();
  }, [dots, x, y, height]);
  return <canvas ref={ref} className="gabbard" style={{ height }} role="img" aria-label={label} />;
}
