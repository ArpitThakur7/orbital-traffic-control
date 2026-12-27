import { useEffect, useMemo, useRef, useState } from 'react';
import { gstime, type SatRec } from 'satellite.js';
import { passes, skyBasis, skyPoint, sunKm, type Observer } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { clock } from '../clock.ts';
import type { Feed } from '../scene/feed.ts';
import { TYPES, TYPE_KEYS } from '../theme.ts';
import { compass, count, day, utc } from '../ui/format.ts';
import { useStored, useTick } from '../ui/hooks.ts';

interface Props { objects: SpaceObject[]; records: SatRec[]; feed: Feed; mask: Uint8Array; selected: number; strips: number[]; onPick: (i: number) => void }

export function Overhead(p: Props) {
  const [at, setAt] = useStored<Observer | null>('observer', null), [note, setNote] = useState(''), [draft, setDraft] = useState({ lat: at?.lat.toString() ?? '', lon: at?.lon.toString() ?? '' });
  const place = (lat: number, lon: number) => { setAt({ lat, lon }); setDraft({ lat: lat.toFixed(2), lon: lon.toFixed(2) }); setNote(''); };
  const locate = () => {
    setNote('Finding your location');
    navigator.geolocation.getCurrentPosition((g) => place(g.coords.latitude, g.coords.longitude), () => setNote('Your browser did not share a location. Type one in instead.'), { timeout: 15e3 });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = parseFloat(draft.lat), lon = parseFloat(draft.lon);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) place(lat, lon); else setNote('Latitude goes from -90 to 90, and longitude from -180 to 180.');
  };
  return (
    <div className="overhead">
      <form onSubmit={submit}>
        <label>Latitude<input inputMode="text" value={draft.lat} placeholder="28.61" onChange={(e) => setDraft({ ...draft, lat: e.target.value })} /></label>
        <label>Longitude<input inputMode="text" value={draft.lon} placeholder="77.21" onChange={(e) => setDraft({ ...draft, lon: e.target.value })} /></label>
        <button>Show this sky</button><button type="button" onClick={locate}>Use my location</button>
        <p role="status">{note || 'Your location stays in this browser.'}</p>
      </form>
      {at ? <><Dome {...p} at={at} /><Passes {...p} at={at} /></> : <p className="empty">Set a location to see everything above your horizon right now, and when your tracked objects next fly over.</p>}
    </div>
  );
}

function Dome({ objects, feed, mask, selected, strips, onPick, at }: Props & { at: Observer }) {
  const canvas = useRef<HTMLCanvasElement>(null), up = useRef<HTMLParagraphElement>(null), dots = useRef<{ i: number; x: number; y: number }[]>([]), live = useRef({ mask, selected, strips });
  live.current = { mask, selected, strips };
  useEffect(() => {
    let raf = 0, frames = 0;
    const g = canvas.current!.getContext('2d')!, out = [0, 0, 0];
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const t = clock.now(), el = canvas.current!, px = Math.min(devicePixelRatio, 2), S = el.clientWidth, R = S / 2 - 22, c = S / 2;
      feed.update(t, clock.warp);
      if (el.width !== Math.round(S * px)) el.width = el.height = Math.round(S * px);
      g.setTransform(px, 0, 0, px, 0, 0); g.clearRect(0, 0, S, S);
      const basis = skyBasis(at, gstime(new Date(t))), sun = sunKm(t), s = skyPoint([sun.x, sun.y, sun.z], basis);
      // East is on the left, as when you look up holding a chart over your head.
      const spot = (q: { az: number; el: number }) => { const r = (1 - q.el / 90) * R, a = (q.az * Math.PI) / 180; return [c - r * Math.sin(a), c - r * Math.cos(a)] as const; };
      g.fillStyle = s.el > 0 ? '#3c4f5a' : s.el > -12 ? '#2c3a43' : '#1b262c'; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
      g.strokeStyle = '#51636c'; g.lineWidth = 1;
      for (const k of [1, 2 / 3, 1 / 3]) { g.beginPath(); g.arc(c, c, R * k, 0, 7); g.stroke(); }
      g.beginPath(); g.moveTo(c - R, c); g.lineTo(c + R, c); g.moveTo(c, c - R); g.lineTo(c, c + R); g.stroke();
      g.font = '700 13px B612'; g.fillStyle = '#e3ebec'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [l, x, y] of [['N', c, c - R - 11], ['S', c, c + R + 11], ['E', c - R - 11, c], ['W', c + R + 11, c]] as const) g.fillText(l, x, y);
      if (s.el > 0) { const [x, y] = spot(s); g.fillStyle = '#f2ead0'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.font = '12px B612'; g.fillText('Sun', x, y + 17); }
      dots.current = [];
      for (let i = 0; i < objects.length; i++) {
        if (!live.current.mask[i] || !feed.position(i, out)) continue;
        const q = skyPoint(out, basis);
        if (q.el < 0) continue;
        const [x, y] = spot(q);
        dots.current.push({ i, x, y });
      }
      for (const k of TYPE_KEYS) { g.fillStyle = TYPES[k].color; g.beginPath(); for (const d of dots.current) if (objects[d.i].type === k) { g.moveTo(d.x + 2, d.y); g.arc(d.x, d.y, 2, 0, 7); } g.fill(); }
      g.font = '12px B612';
      for (const d of dots.current) if (live.current.strips.includes(d.i)) {
        g.strokeStyle = g.fillStyle = '#e3ebec'; g.lineWidth = d.i === live.current.selected ? 2.5 : 1.25; g.beginPath(); g.arc(d.x, d.y, 7, 0, 7); g.stroke();
        g.textAlign = d.x > c ? 'right' : 'left'; g.fillText(objects[d.i].name, d.x + (d.x > c ? -11 : 11), d.y); g.textAlign = 'center';
      }
      if (frames++ % 30 === 0 && up.current && feed.a) up.current.textContent = `${count(dots.current.length)} objects above your horizon`;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [objects, feed, at]);
  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { offsetX: x, offsetY: y } = e.nativeEvent, near = dots.current.map((d) => ({ ...d, r: Math.hypot(d.x - x, d.y - y) })).filter((d) => d.r < 14).sort((a, b) => a.r - b.r)[0];
    if (near) onPick(near.i);
  };
  return <figure className="dome"><canvas ref={canvas} onPointerUp={pick} role="img" aria-label="Sky chart of the objects above your horizon. The table lists passes for your tracked objects." /><figcaption><p ref={up} className="up" /><p>The centre is straight up and the edge is the horizon. East is on the left, as when you hold the chart over your head.</p></figcaption></figure>;
}

function Passes({ objects, records, strips, at, selected, onPick }: Props & { at: Observer }) {
  useTick(1000);
  const from = Math.floor(clock.now() / 600e3) * 600e3;
  const list = useMemo(() => strips.slice(0, 20).flatMap((i) => passes(records[i], at, from).map((x) => ({ ...x, i }))).sort((a, b) => a.rise - b.rise), [strips, records, at, from]);
  return (
    <section className="passes" aria-label="Passes in the next 24 hours">
      <h2>Next 24 hours, from your strip bay</h2>
      {list.length === 0 ? <p className="empty">{strips.length ? 'None of your tracked objects climbs above 10° here in the next 24 hours.' : 'Track an object to see when it flies over.'}</p> : (
        <table>
          <thead><tr><th>Object</th><th>Rises (UTC)</th><th>From, to</th><th>Highest</th><th>By eye</th></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={`${x.i}-${x.rise}`} data-on={x.i === selected || undefined}>
              <td><button onClick={() => onPick(x.i)}>{objects[x.i].name}</button></td>
              {x.set - x.rise > 86000e3 ? <td colSpan={2}>Always up</td> : <><td>{utc(x.rise).slice(0, 5)} <small>{day(x.rise)}</small></td><td>{compass(x.riseAz)} to {compass(x.setAz)}</td></>}
              <td>{x.maxEl.toFixed(0)}°</td><td>{x.visible ? 'Sunlit, dark sky' : 'No'}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="fine">Counts passes above 10°. "Sunlit, dark sky" means it could be seen if it is bright enough and the sky is clear.</p>
    </section>
  );
}
