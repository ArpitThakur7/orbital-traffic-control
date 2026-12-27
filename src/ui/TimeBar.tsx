import { LIMIT, clock } from '../clock.ts';
import { day, utc } from './format.ts';
import { useTick } from './hooks.ts';

const SPEEDS = [[0, 'Pause'], [1, 'Real time'], [60, '1 min/s'], [600, '10 min/s'], [3600, '1 h/s']] as const;

export function TimeBar() {
  useTick(200);
  const t = clock.now(), real = Date.now(), off = Math.round((t - real) / 60e3), h = Math.floor(Math.abs(off) / 60);
  const from = off === 0 ? 'now' : `${h ? `${h} h ` : ''}${Math.abs(off) % 60} min ${off < 0 ? 'ago' : 'ahead'}`;
  return (
    <section className="time" aria-label="Time">
      <p className="clock"><time dateTime={new Date(t).toISOString()}>{utc(t)}</time><span>{day(t)}, UTC</span></p>
      <div className="track">
        <input type="range" aria-label="Move through time, from 3 days ago to 3 days ahead" aria-valuetext={from} min={-LIMIT / 60e3} max={LIMIT / 60e3} step={1} value={off} onChange={(e) => clock.set(Date.now() + +e.target.value * 60e3)} />
        <div className="ticks" aria-hidden="true">{['3 days ago', '2', '1', 'Now', '1', '2', '3 days ahead'].map((l, i) => <span key={i}>{l}</span>)}</div>
      </div>
      <div className="speeds" role="group" aria-label="Speed">
        {SPEEDS.map(([w, label]) => <button key={w} aria-pressed={clock.warp === w} onClick={() => clock.setWarp(w)}>{label}</button>)}
      </div>
      <button className="now" disabled={clock.live} onClick={() => clock.goLive()}>{clock.live ? 'Live' : 'Back to live'}</button>
    </section>
  );
}
