import { useEffect, useRef, useState } from 'react';
import { heightAt, relief, type Recipe } from '../../shared/ground/shape.ts';
import type { Orb, Turn, V3 } from '../../shared/sim.ts';
import { add, cross, size, turn } from '../../shared/bubble/place.ts';
import { hold, type Look } from '../scene/film.ts';
import { Stage } from '../scene/stage.ts';
import { GroundView, crew } from '../scene/world/ground.ts';

type World = Recipe & Pick<Orb, 'id' | 'gm' | 'air' | 'sea'> & { name: string; tint: V3; exposure: number };
const WORLDS: World[] = [
  { name: 'Desert with air', id: 'earth', seed: 11, radius: 6378137, kind: 'hills', gm: 3.986004418e14, air: { pascal: 101325, kelvin: 288, gas: 0.029 }, sea: { level: 6370000, kgm3: 1025 }, tint: [0.42, 0.32, 0.21], exposure: 0.3 },
  { name: 'Moon-like, no air', id: 'moon', seed: 7, radius: 1737400, kind: 'airless', gm: 4.9028e12, air: null, sea: null, tint: [0.13, 0.125, 0.12], exposure: 0.55 },
];
const WAY: V3 = [0.48, 0.6, 0.64], far = (h: number) => (h < 1000 ? `${Math.round(h)} m` : `${(h / 1000).toFixed(h < 1e4 ? 1 : 0)} km`);

/** M0: stand anywhere between 2 m and 2,000 km above two invented worlds. The ship comes in M1. */
export default function Fly() {
  const box = useRef<HTMLDivElement>(null), [which, setWhich] = useState(0), [high, setHigh] = useState(12), [hour, setHour] = useState(8.5), [ready, setReady] = useState(false), [error, setError] = useState(''), [again, setAgain] = useState(0), now = useRef({ high, hour }), h = 2 * 10 ** (high / 16.67);
  now.current = { high: h, hour };
  useEffect(() => {
    setReady(false); setError('');
    let stage: Stage; try { stage = new Stage(box.current!); } catch { setError('This browser could not start 3D graphics, which this screen needs. Turn on hardware acceleration, then reload the page.'); return; }
    const w = WORLDS[which], workers = crew(), view = new GroundView(stage.solid, w, workers, Math.min(innerWidth, innerHeight) < 700 ? 1.2 : 2, (m) => stage.air.light(m)), look: Look = { az: 0.6, el: 0.02, zoom: 1, toAz: 0.6, toEl: 0.02, toZoom: 1 }, off = new AbortController();
    for (const x of workers) x.onerror = () => setError('The ground could not be made. Reload the page to try again.');
    stage.onLost = () => setAgain((n) => n + 1);
    const [low] = relief(w), land = w.radius + heightAt(w, ...WAY), east = cross([0, 0, 1], WAY), E = add([0, 0, 0], east, 1 / size(east)), N = cross(WAY, E); let up = now.current.high, there = false;
    hold(box.current!, stage.renderer.domElement, look, off.signal); stage.exposure = w.exposure; stage.sun.way = [1, 0, 0];
    stage.onFrame = (dt) => {
      const k = 1 - Math.exp(-dt * 6), { high, hour } = now.current; look.az += (look.toAz - look.az) * k; look.el += (look.toEl - look.el) * k; up *= (high / up) ** k;
      // The Sun stays where it is and the world turns under it, as it really does.
      const a = ((hour - 12) / 24) * 2 * Math.PI - Math.atan2(WAY[1], WAY[0]), facing: Turn = [0, 0, Math.sin(a / 2), Math.cos(a / 2)], eye = WAY.map((c) => c * (land + up)) as V3, el = look.el - Math.acos(w.radius / Math.max(w.radius, land + up)), // from high up the horizon lies lower
        at = turn(facing, eye), centre: V3 = [-at[0], -at[1], -at[2]];
      const c = Math.cos(el), way = turn(facing, add(add(add([0, 0, 0], N, c * Math.cos(look.az)), E, c * Math.sin(look.az)), WAY, Math.sin(el)));
      stage.camera.up.set(...turn(facing, WAY)); stage.camera.lookAt(...way); stage.planet = { id: w.id, gm: w.gm, radius: w.radius, at: centre, air: w.air, sea: w.sea, tint: w.tint, low };
      const close = up < 2000; view.update(eye, facing, centre, close ? [eye] : []); if (!there && (close ? view.ready(eye) : view.started)) setReady((there = true));
    };
    stage.start().catch(() => setError('The pictures of the sky did not load. Check your connection, then reload the page.'));
    return () => { off.abort(); view.dispose(); for (const x of workers) x.terminate(); stage.dispose(); };
  }, [which, again]);
  return (
    <div className="lab engine">
      <div className="stage" ref={box} role="img" aria-label={`${WORLDS[which].name}, seen from ${far(h)} up. Invented ground.`} />
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption"><strong>{far(h)} up</strong><span>{ready ? 'Invented ground. The ship comes next.' : 'Making the ground'}</span></div>
      <div className="playback">
        <div className="speeds" role="group" aria-label="World">{WORLDS.map((w, i) => <button key={w.name} aria-pressed={which === i} onClick={() => setWhich(i)}>{w.name}</button>)}</div>
        <label className="pace">Height <input type="range" min={0} max={100} step={0.5} value={high} aria-valuetext={far(h)} onChange={(e) => setHigh(+e.target.value)} /></label>
        <label className="pace">Time of day <input type="range" min={0} max={24} step={0.05} value={hour} aria-valuetext={`${Math.floor(hour)}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`} onChange={(e) => setHour(+e.target.value)} /></label>
      </div>
    </div>
  );
}
