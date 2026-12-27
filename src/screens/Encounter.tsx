import { useEffect, useMemo, useRef, useState } from 'react';
import { type SatRec } from 'satellite.js';
import { LIMIT_KM, closest, dot, maxProbability, radius, state, unit, type AccuracyFile } from '../../shared/encounter.ts';
import { stateAt } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { EncounterScene, HALF, toSeconds } from '../scene/encounter.ts';
import { TYPES, calm } from '../theme.ts';
import { age, chance, count, day, gap, latLon, until, utc } from '../ui/format.ts';
import { useTick } from '../ui/hooks.ts';

const PLAY_MS = 15e3;

export function Encounter({ pair, recs, t, accuracy, catalogAt }: { pair: [SpaceObject, SpaceObject]; recs: [SatRec, SatRec]; t: number; accuracy: AccuracyFile | null; catalogAt: string }) {
  // Worked out again here from the same orbits, so the picture and the published number can't drift apart.
  const e = useMemo(() => { const c = closest(recs[0], recs[1], t - 30e3, t + 30e3); return c && c.d < LIMIT_KM * 2 ? c : null; }, [recs, t]);
  const box = useRef<HTMLDivElement>(null), slider = useRef<HTMLInputElement>(null), read = useRef<HTMLElement>(null), clock = useRef<HTMLElement>(null), at = useRef({ s: -1, playing: true }), [playing, setPlaying] = useState(true), [error, setError] = useState('');
  useTick(1000);

  const play = (on: boolean) => { if (on && at.current.s >= 1) at.current.s = -1; at.current.playing = on; setPlaying(on); };
  useEffect(() => {
    if (!e) return;
    setError('');
    at.current = calm() ? { s: 0, playing: false } : { s: -1, playing: true };
    setPlaying(at.current.playing);
    let last = performance.now(), shown = '';
    const frameTime = () => {
      const now = performance.now(), a = at.current, dt = Math.min(100, now - last);
      last = now;
      if (a.playing) { a.s = Math.min(1, a.s + (dt / PLAY_MS) * 2); if (a.s >= 1) { a.playing = false; setPlaying(false); } }
      if (slider.current) slider.current.value = String(a.s);
      const sec = toSeconds(a.s), text = Math.abs(sec) < 0.005 ? 'at the closest moment' : `${Math.abs(sec) < 1 ? Math.abs(sec).toFixed(2) : Math.abs(sec).toFixed(1)} s ${sec < 0 ? 'before' : 'after'} closest`;
      if (clock.current && text !== shown) clock.current.textContent = shown = text;
      return sec;
    };
    try {
      const scene = new EncounterScene(box.current!, pair, recs, e.t, e.d, frameTime, (km) => { if (read.current) read.current.textContent = gap(km); });
      return () => scene.dispose();
    } catch (x) { box.current!.replaceChildren(); setError(/orbit data/.test((x as Error).message) ? 'One of these orbits ends too close to this moment to draw it.' : 'This browser could not start 3D graphics. The figures are still correct.'); }
  }, [e, pair, recs]);

  if (!e) return <div className="page"><h2 className="title">This close approach is no longer predicted</h2><p>With the current orbits, {pair[0].name} and {pair[1].name} don't pass near each other at that time. Predictions change each time an orbit is measured again.</p><p><a href="#threats">See the current close approaches</a></p></div>;

  const p = state(recs[0], e.t)!, q = state(recs[1], e.t)!, angle = Math.round((Math.acos(Math.max(-1, Math.min(1, dot(unit(p.slice(3)), unit(q.slice(3)))))) * 180) / Math.PI), over = stateAt(recs[0], e.t)!;
  const ahead = Math.max(0, Math.floor((e.t - Date.parse(catalogAt)) / 86400e3)), drift = accuracy?.drift.filter((d) => d.day <= ahead).at(-1);
  const measured = (o: SpaceObject) => { const d = e.t - Date.parse(o.epoch + 'Z'); return d >= 0 ? `${age(d)} before` : `${age(-d)} after`; };
  return (
    <div className="encounter">
      <div className="stage" ref={box} role="img" aria-label={`${pair[1].name} passing ${pair[0].name} at ${gap(e.d)}.`} />
      {error && <p className="scope-error" role="alert">{error}</p>}
      <section className="facts" aria-label="Details">
        <p className="live"><strong ref={read}>{gap(e.d)}</strong><span>apart, <span ref={clock} /></span></p>
        <dl>
          <div><dt>Predicted miss</dt><dd><b>{gap(e.d)}</b></dd></div>
          {drift && <div><dt>Give or take</dt><dd>about {drift.median < 10 ? drift.median.toFixed(1) : Math.round(drift.median)} km</dd></div>}
          <div><dt>When</dt><dd>{day(e.t)}, {utc(e.t)} UTC<br />{until(e.t - Date.now())}</dd></div>
          <div><dt>Closing speed</dt><dd>{e.v.toFixed(2)} km/s</dd></div>
          <div><dt>Crossing</dt><dd>{angle}°{angle > 150 ? ', nearly head-on' : angle < 30 ? ', almost side by side' : ''}</dd></div>
          <div><dt>Where</dt><dd>{count(Math.round(over.alt))} km over {latLon(over.lat, over.lon)}</dd></div>
          <div><dt>Collision chance</dt><dd>{chance(maxProbability(p, q, radius(pair[0].name) + radius(pair[1].name)))}</dd></div>
        </dl>
        <h3>Orbits measured</h3>
        <dl>{pair.map((o) => <div key={o.id}><dt><i style={{ background: TYPES[o.type].color }} />{o.name}</dt><dd>{measured(o)}</dd></div>)}</dl>
        <p className="fine">{drift ? `"Give or take" is how far predictions this far ahead typically moved when orbits were measured again. ` : ''}The collision chance is a ceiling. Shapes are not to scale.</p>
      </section>
      <div className="playback">
        <button onClick={() => play(!playing)}>{playing ? 'Pause' : at.current.s >= 1 ? 'Replay' : 'Play'}</button>
        <div className="track">
          <input ref={slider} type="range" min={-1} max={1} step={0.001} defaultValue={-1} aria-label="Move through the encounter" onChange={(x) => { at.current.s = +x.target.value; if (at.current.playing) play(false); }} />
          <div className="ticks" aria-hidden="true"><span>{HALF} s before</span><span>Closest</span><span>{HALF} s after</span></div>
        </div>
        <button onClick={() => { play(false); at.current.s = 0; }}>Closest moment</button>
      </div>
    </div>
  );
}
