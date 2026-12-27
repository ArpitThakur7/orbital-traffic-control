import gsap from 'gsap';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { SatRec } from 'satellite.js';
import { stateAt } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { clock } from '../clock.ts';
import { REGIMES, type Facts } from '../filters.ts';
import { TYPES, calm } from '../theme.ts';
import { age, km, latLon, owner } from './format.ts';
import { useTick } from './hooks.ts';

// Orbit size is measured from the equator and live height from the ground below, so they can differ by up to 20 km.
const rough = (n: number) => Math.round(n / 10) * 10;

interface Props { top: ReactNode; objects: SpaceObject[]; records: SatRec[]; facts: Facts[]; strips: number[]; selected: number; onSelect: (i: number) => void; onRemove: (i: number) => void }

export function StripBay({ strips, top, ...p }: Props) {
  useTick(500);
  return (
    <aside className="bay" aria-label="Tracked objects">
      {top}
      <h2>Strip bay</h2>
      {strips.length === 0 && <p className="empty">Nothing tracked yet. Click any dot, or search for an object, to add its strip here.</p>}
      <ul>{strips.map((i) => <Strip key={p.objects[i].id} o={p.objects[i]} rec={p.records[i]} x={p.facts[i]} on={i === p.selected} onSelect={() => p.onSelect(i)} onRemove={() => p.onRemove(i)} />)}</ul>
    </aside>
  );
}

function Strip({ o, rec, x, on, onSelect, onRemove }: { o: SpaceObject; rec: SatRec; x: Facts; on: boolean; onSelect: () => void; onRemove: () => void }) {
  const li = useRef<HTMLLIElement>(null), s = stateAt(rec, clock.now());
  useLayoutEffect(() => { if (!calm()) { const tw = gsap.from(li.current, { x: 28, opacity: 0, duration: 0.24, ease: 'power3.out', clearProps: 'all' }); return () => { tw.revert(); }; } }, []);
  return (
    <li ref={li} className="strip" data-on={on || undefined} style={{ ['--holder' as string]: TYPES[o.type].color }}>
      <button className="face" aria-pressed={on} onClick={onSelect}>
        <span className="call">{o.name}</span><span className="num">{o.id}</span>
        {s ? <><span className="cell"><b>{km(s.alt)}</b>height</span><span className="cell"><b>{s.speed.toFixed(2)} km/s</b>speed</span><span className="cell wide"><b>{latLon(s.lat, s.lon)}</b>above</span></> : <span className="cell lost">No position at this time. Its orbit data doesn't reach this far.</span>}
      </button>
      {on && (
        <dl>
          <div><dt>Type</dt><dd>{TYPES[o.type].one}</dd></div>
          <div><dt>Orbit</dt><dd>{REGIMES[x.regime]}</dd></div>
          <div><dt>Height range</dt><dd>about {rough(x.perigee)} to {km(rough(x.apogee))}</dd></div>
          <div><dt>Tilt</dt><dd>{o.inc.toFixed(1)}°</dd></div>
          <div><dt>One lap</dt><dd>{(1440 / o.meanMotion).toFixed(0)} min</dd></div>
          <div><dt>Owner</dt><dd>{owner(o.owner)}</dd></div>
          <div><dt>Launched</dt><dd>{o.launch || 'Not listed'}</dd></div>
          <div><dt>Orbit measured</dt><dd>{age(Date.now() - Date.parse(o.epoch + 'Z'))} ago</dd></div>
        </dl>
      )}
      <button className="drop" aria-label={`Remove ${o.name} from the strip bay`} onClick={onRemove}>×</button>
    </li>
  );
}
