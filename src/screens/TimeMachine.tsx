import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { EVENTS, NEVER, NO_ORBIT, dayOf, monthly, type History } from '../../shared/history.ts';
import { FAST } from '../scene/outside.ts';
import { Replay } from '../scene/replay.ts';
import { TYPES, TYPE_KEYS, calm } from '../theme.ts';
import { useHistory } from '../ui/data.ts';
import { count } from '../ui/format.ts';
import { Timeline, month, yearOf } from '../ui/Timeline.tsx';

export default function TimeMachine({ route }: { route: string }) {
  const history = useHistory();
  if (!history) return <p className="page empty" role="status">Loading every launch since 1957</p>;
  if (history === 'missing') return <p className="page empty">The history file is not published yet. If you run this site yourself, run "npm run data".</p>;
  return <Player history={history} from={route} />;
}

/** Which event the caption tells: the last one passed, for as long as the film stays with it. */
const told = (r: Replay, day: number) => { const e = EVENTS.findLastIndex((e) => e.day <= day + 0.5); return e >= 0 && r.pace.timeAt(day) - r.pace.timeAt(EVENTS[e].day) < 5.5 ? e : -1; };

const small = matchMedia('(max-width: 1080px)'), onSmall = (f: () => void) => { small.addEventListener('change', f); return () => small.removeEventListener('change', f); };

function Player({ history, from }: { history: History; from: string }) {
  const narrow = useSyncExternalStore(onSmall, () => small.matches); // there, the figures sit under the film
  const months = useMemo(() => monthly(history), [history]), { today, launches } = history;
  const [day, setDay] = useState(0), [event, setEvent] = useState(0), [playing, setPlaying] = useState(false), [ready, setReady] = useState(false), [error, setError] = useState(''), [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), replay = useRef<Replay | null>(null), slider = useRef<HTMLInputElement>(null), cursor = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null);

  useEffect(() => {
    let dead = false, shown = 0;
    const upOn = (d: number) => months.daily.reduce((n, c) => n + c[Math.min(today, Math.floor(d))], 0);
    const onBeat = (d: number) => {
      if (cursor.current) cursor.current.style.left = `${(d / today) * 100}%`;
      if (slider.current) { slider.current.value = String(Math.floor(d)); slider.current.setAttribute('aria-valuetext', month(d)); }
      const now = performance.now(); if (now - shown < 100) return; shown = now;
      setDay(Math.min(today, Math.floor(d + 1e-6))); setEvent(told(replay.current!, d)); setPlaying(!!replay.current?.playing);
    };
    try {
      const r = (replay.current = new Replay(box.current!, history, upOn, onBeat)), start = /^\d{4}(-\d\d-\d\d)?$/.test(from) ? dayOf(from.length === 4 ? `${from}-01-01` : from) : calm() ? today : NaN;
      if (start >= 0) r.seek(Math.min(today, start));
      r.start().then(() => { if (!dead) setReady(true); }, () => { if (!dead) setError('The pictures of the Earth did not load. Check your connection, then reload the page.'); });
      return () => { dead = true; r.dispose(); replay.current = null; };
    } catch { box.current!.replaceChildren(); setDay(today); setEvent(-1); setReady(true); setError('This browser could not start 3D graphics. The timeline still works.'); }
  }, [history, months, today, from]);
  useEffect(() => { const r = replay.current, p = panel.current; if (r && p) { r.covered = open && !narrow ? p.offsetWidth : 0; r.below = narrow ? 0 : 172; } }, [open, ready, narrow]);

  const seek = (d: number) => { if (replay.current) replay.current.seek(d); else { setDay(d); if (cursor.current) cursor.current.style.left = `${(d / today) * 100}%`; } setPlaying(false); };
  /** Runs an event from just before it. With reduced motion, shows its result instead. */
  const visit = (e: (typeof EVENTS)[number]) => { const r = replay.current; if (!r || calm()) return seek(e.day + (e.launch ? 120 : 1)); r.seek(e.day); r.play(true); setPlaying(true); };
  const play = () => { const r = replay.current; if (r) { r.play(!r.playing); setPlaying(r.playing); } };
  const up = months.daily.map((c) => c[day]), year = yearOf(day), next = EVENTS.find((e) => e.day > day), prior = EVENTS.findLast((e) => e.day < day - 200);
  const upNow = (which: Uint16Array, value: number) => count(which.filter((v, i) => v === value && history.gone[i] === NEVER).length);
  return (
    <div className="lab history" data-open={open || undefined}>
      <div className="stage" ref={box} role="img" aria-label="The Earth, with everything tracked in orbit around it from 1957 to today." />
      <div className="curtain" data-up={ready || undefined} role="status">{!ready && !error && 'Loading the Earth'}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption">
        <strong>{month(day)}</strong>
        <p aria-live="polite">{event >= 0 && <><b>{EVENTS[event].title}</b>{EVENTS[event].text((l) => count(history.pieces[l][0]))}</>}</p>
      </div>
      <dl className="census">
        <div><dt>In orbit</dt><dd>{count(up[0] + up[1] + up[2])}</dd></div>
        {up.map((n, k) => <div key={k}><dt><i style={{ background: TYPES[TYPE_KEYS[k]].color }} />{TYPES[TYPE_KEYS[k]].label}</dt><dd>{count(n)}</dd></div>)}
      </dl>
      <aside className="figures" ref={panel} aria-label="Figures" inert={!open && !narrow}>
        <h2>Every year</h2>
        <div className="years"><table>
          <thead><tr><th scope="col">1 Jan</th><th scope="col">Satellites</th><th scope="col">Rocket bodies</th><th scope="col">Debris</th><th scope="col">Launches that year</th></tr></thead>
          <tbody>{launches.map((_, k) => 1957 + launches.length - 1 - k).map((y) => { const d = dayOf(`${y}-01-01`); return <tr key={y} aria-current={y === year || undefined}><th scope="row"><button onClick={() => seek(Math.max(0, d))}>{y}</button></th>{months.daily.map((c, i) => <td key={i}>{d < 0 ? 0 : count(c[d])}</td>)}<td>{launches[y - 1957]}</td></tr>; })}</tbody>
        </table></div>
        <details open><summary>What is real here</summary><ul className="limits">
          <li>Launch dates, re-entry dates and counts come from SATCAT, the public satellite catalog, through CelesTrak.</li>
          <li>The catalog dates debris by its parent's launch. We date each piece by its catalog number instead, because numbers are given out in order. Many pieces were only numbered months after they broke off.</li>
          <li>Heights and tilts are each object's last recorded ones. For objects that have fallen, height comes from how long they had left. Where each one sits along its orbit, and which way the orbit faces, is made up.</li>
          <li>Objects circle about {FAST} times faster than life, whatever the date says.</li>
          <li>{upNow(history.tilt, NO_ORBIT)} objects up there now have no published orbit. They are counted but not drawn. Anything around the Moon, the Sun or another planet is left out.</li>
          <li>Debris includes {upNow(history.type, 3)} objects of unknown type.</li>
          <li>The Earth looks the same in every year. Its pictures are recent.</li>
        </ul></details>
      </aside>
      <div className="playback">
        <div className="buttons">
          <button onClick={play} disabled={!ready || !replay.current}>{playing ? 'Pause' : day >= today ? 'Replay' : 'Play'}</button>
          <button onClick={() => prior && visit(prior)} disabled={!prior}>Previous event</button>
          <button onClick={() => (next ? visit(next) : seek(today))} disabled={day >= today}>{next ? 'Next event' : 'Today'}</button>
        </div>
        <Timeline {...{ history, months, slider, cursor }} onSeek={seek} onVisit={visit} />
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide figures' : 'Show figures'}</button>
      </div>
    </div>
  );
}
