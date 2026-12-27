import { useEffect, useMemo, useRef } from 'react';
import { EARTH_KM } from '../../shared/orbit.ts';
import { crowd, type Grid } from '../../shared/people.ts';
import { LANDS } from './places.ts';

const W = 704, H = 352, RAD = Math.PI / 180, turn = (d: number) => ((d + 540) % 360) - 180;
const SHADES = ['#18222a', '#22323b', '#36505c', '#557480', '#84a0a9', '#bccdd1', '#eef4f4'].map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
/** People per sq km where the shade reaches each step of the key. */
export const KEY: [string, string][] = [['#22323b', 'nobody'], ['#557480', '10'], ['#84a0a9', '100'], ['#bccdd1', '1,000'], ['#eef4f4', '10,000 a sq km']];

export interface MapDot { lat: number; lon: number; kg?: number; on?: boolean }
/** Where people live, with what lands drawn on top. half: how far it shows north and south of the middle, in degrees. */
export function GroundMap({ grid, lat = 0, lon = 0, half = 90, dots = [], rings = [], top, onPick, label }: { grid: Grid; lat?: number; lon?: number; half?: number; dots?: MapDot[]; rings?: { lat: number; lon: number; km: number; color: string }[]; /** Shade the band between this latitude north and south. */ top?: number; onPick?: (lat: number, lon: number) => void; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), world = half >= 90, midLat = world ? 0 : Math.max(half - 90, Math.min(90 - half, lat)), midLon = world ? 0 : lon, wide = Math.min(180, (half * 2) / (world ? 1 : Math.max(0.15, Math.cos(midLat * RAD))));
  const base = useMemo(() => {
    const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!, img = g.createImageData(W, H), step = (2 * half) / H, n = step > 0.15 ? 3 : 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let sum = 0; for (let k = 0; k < n; k++) sum += crowd(grid, midLat + half - (y + (k + 0.5) / n) * step, turn(midLon - wide + ((x + (k + 0.5) / n) / W) * 2 * wide));
      const s = Math.min(5.999, sum > 0 ? Math.max(0, Math.log10(sum / n + 0.1) + 1) * 1.2 : 0), i = Math.floor(s), u = s - i, at = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) img.data[at + k] = SHADES[i][k] + (SHADES[i + 1][k] - SHADES[i][k]) * u; img.data[at + 3] = 255;
    }
    g.putImageData(img, 0, 0); return c;
  }, [grid, half, midLat, midLon, wide]);
  useEffect(() => {
    const g = canvas.current!.getContext('2d')!, X = (o: number) => ((turn(o - midLon) + wide) / (2 * wide)) * W, Y = (a: number) => ((midLat + half - a) / (2 * half)) * H;
    const trace = (points: number[][]) => { let was = NaN; g.beginPath(); for (const [o, a] of points) { const x = X(o); if (Math.abs(x - was) < W / 2) g.lineTo(x, Y(a)); else g.moveTo(x, Y(a)); was = x; } g.stroke(); };
    g.drawImage(base, 0, 0); g.lineWidth = 1; g.strokeStyle = 'rgb(171 186 192 / 0.55)'; for (const { rings: r } of LANDS) r.forEach(trace);
    if (top !== undefined) { g.fillStyle = 'rgb(20 27 32 / 0.72)'; g.fillRect(0, 0, W, Y(top)); g.fillRect(0, Y(-top), W, H); g.strokeStyle = '#e3ebec'; g.lineWidth = 2; for (const a of [top, -top]) { g.beginPath(); g.moveTo(0, Y(a)); g.lineTo(W, Y(a)); g.stroke(); } }
    g.lineWidth = 3; for (const r of rings) { const f = r.km / EARTH_KM, s0 = Math.sin(r.lat * RAD), c0 = Math.cos(r.lat * RAD); g.strokeStyle = r.color; trace(Array.from({ length: 121 }, (_, i) => { const h = i * 3 * RAD, s = s0 * Math.cos(f) + c0 * Math.sin(f) * Math.cos(h); return [r.lon + Math.atan2(Math.sin(h) * Math.sin(f) * c0, Math.cos(f) - s0 * s) / RAD, Math.asin(s) / RAD]; })); }
    for (const d of [...dots].sort((a, b) => +!!a.on - +!!b.on)) { g.beginPath(); g.arc(X(d.lon), Y(d.lat), d.on ? 11 : d.kg ? 5 + Math.min(6, Math.sqrt(d.kg) / 3) : 7, 0, 7); g.fillStyle = d.on ? '#ffffff' : '#f39a4a'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#172126'; g.stroke(); }
  }, [base, dots, rings, top, half, midLat, midLon, wide]);
  return <canvas ref={canvas} className="ground" width={W} height={H} role="img" aria-label={label} data-pick={!!onPick || undefined} onClick={(e) => { if (!onPick) return; const b = e.currentTarget.getBoundingClientRect(); onPick(+(midLat + half - ((e.clientY - b.top) / b.height) * 2 * half).toFixed(2), +turn(midLon - wide + ((e.clientX - b.left) / b.width) * 2 * wide).toFixed(2)); }} />;
}
export const PeopleKey = () => <p className="key">People: {KEY.map(([c, l]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</p>;
