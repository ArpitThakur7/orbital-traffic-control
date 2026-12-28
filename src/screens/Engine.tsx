import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MODELS, NEW, type Forces, type Happening, type Laws } from '../../shared/engine.ts';
import type { LeoFile } from '../../shared/leo.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { KINDS as LOOKS } from '../chain.ts';
import { Live, SPEEDS } from '../live.ts';
import { LiveView } from '../scene/live.ts';
import { calm } from '../theme.ts';
import { useLeo } from '../ui/data.ts';
import { count, day, gap, span, two, utc, weight } from '../ui/format.ts';
import { narrow, onNarrow } from '../ui/hooks.ts';
import { Lines } from '../ui/LabCharts.tsx';
import { Search } from '../ui/Search.tsx';
import { Skyline } from '../ui/Skyline.tsx';
import type { Frame, Watch } from '../workers/engine.ts';

export const KINDS = ['Satellites', 'Rocket stages', 'Old debris', 'New debris'].map((label, i) => ({ label, color: LOOKS[i].color }));
const GRAVITY = [0, 0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3], AIR = [0, 1, 10, 100, 1000, 10000, 100000], BIG = [1, 3, 10, 30, 100, 300, 1000], REAL: Laws = { gravity: 1, air: 1, big: 1 };
const WAYS: [string, number[]][] = [['Forward', [1, 0, 0]], ['Up', [0, 1, 0]], ['Left', [0, 0, 1]], ['Backward', [-1, 0, 0]], ['Down', [0, -1, 0]], ['Right', [0, 0, -1]]];
type Tab = 'try' | 'one' | 'add' | 'read';
interface Sample { s: number; fresh: number; crashes: number }

export default function Engine({ objects }: { objects: SpaceObject[] }) {
  const leo = useLeo(), [round, setRound] = useState(0);
  if (!leo) return <p className="page empty" role="status">Loading everything in orbit</p>;
  return <Sandbox key={round} objects={objects} leo={leo === 'missing' ? null : leo} onRestart={() => setRound(round + 1)} />;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
function tell(h: Happening) {
  if (h.kind === 'blast') return `${h.a} blows up`;
  if (h.kind === 'burn') return `${h.a} burns up in the air`;
  if (h.kind === 'away') return `${h.a} leaves the Earth for good`;
  return `${cap(h.a)} and ${h.b} crash`;
}
const more = (h: Happening) => (h.kind === 'crash' ? `${h.kms.toFixed(1)} km/s, ${count(h.pieces)} pieces${h.chained ? ', caused by new debris' : ''}` : h.kind === 'blast' ? `${count(h.pieces)} pieces` : '');

function Sandbox({ objects, leo, onRestart }: { objects: SpaceObject[]; leo: LeoFile | null; onRestart: () => void }) {
  const box = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null), live = useRef<Live | null>(null), view = useRef<LiveView | null>(null), stacked = useSyncExternalStore(onNarrow, () => narrow.matches);
  const [now, setNow] = useState<Frame | null>(null), [clock, setClock] = useState({ t: 0, rate: 0, power: 0 }), [log, setLog] = useState<{ id: number; h: Happening }[]>([]), [past, setPast] = useState<Sample[]>([]), [watch, setWatch] = useState<Watch | null>(null), [ready, setReady] = useState(false), [error, setError] = useState('');
  const [warp, setWarp] = useState(60), [paused, setPaused] = useState(calm), [open, setOpen] = useState(true), [tab, setTab] = useState<Tab>('try'), [laws, setLaws] = useState(REAL), [chosen, setChosen] = useState(-1), [staying, setStaying] = useState(false), [lost, setLost] = useState<Happening | null>(null), [way, setWay] = useState(0), [strength, setStrength] = useState(100), [filled, setFilled] = useState(false);
  const planning = tab === 'one' && (open || stacked);

  const choose = (i: number, stay: boolean) => { const v = view.current; if (!v) return; setChosen(i); setLost(null); setWatch(null); v.chosen = i; v.ways(null, null); v.stay(stay ? i : -1); setStaying(stay && i >= 0); if (i >= 0) { setTab('one'); setOpen(true); } };
  /** The chosen object is gone. The camera goes on with its biggest piece, or stays where it went. */
  const lose = (h: Happening) => { const v = view.current; if (chosen < 0 || !h.who.includes(chosen)) return; choose(-1, false); setLost(h); if (staying && v) { if (h.piece >= 0) v.stay(h.piece); else v.goTo(h.at); } };
  const pickRef = useRef(choose), loseRef = useRef(lose); pickRef.current = choose; loseRef.current = lose;
  useEffect(() => {
    let dead = false, shown = 0, seen = 0, id = 0, samples: Sample[] = [], news: { id: number; h: Happening }[] = [], last: Frame | null = null;
    const l = (live.current = new Live(objects, leo, (f) => {
      last = f; const s = (f.t - l.start) / 1000; let changed = false;
      for (const h of f.happened) { view.current?.boom(h); news.unshift({ id: id++, h }); changed = true; loseRef.current(h); }
      if (changed) { news = news.slice(0, 200); setLog(news); }
      if (f.watch) { setWatch(f.watch); view.current?.ways(f.watch.path, f.watch.planned); }
      if (f.added >= 0) pickRef.current(f.added, true);
      if (!samples.length || s > samples.at(-1)!.s) { samples.push({ s, fresh: f.counts[NEW], crashes: f.crashes }); if (samples.length > 400) samples = samples.filter((_, i) => i % 2 === 0 || i === samples.length - 1); }
      if (f.still) { setNow(f); setPast([...samples]); }
    }, () => !dead && setError('The engine stopped. Press "Start again" to restart it.')));
    l.paused = calm();
    const beat = () => { const t = performance.now(); if (t - shown < 200) return; shown = t; setClock({ t: l.t, rate: l.rate, power: l.power }); if (last && l.version !== seen) { seen = l.version; setNow(last); setPast([...samples]); } };
    try { const v = (view.current = new LiveView(box.current!, l, beat, (i) => pickRef.current(i, false))); v.start().then(() => !dead && setReady(true), () => !dead && setError('The pictures of the Earth did not load. Check your connection, then reload the page.')); }
    catch { box.current!.replaceChildren(); setReady(true); setError('This browser could not start 3D graphics, which this screen needs. Turn on hardware acceleration, then reload the page.'); }
    return () => { dead = true; view.current?.dispose(); view.current = null; l.dispose(); live.current = null; };
  }, [objects, leo]);
  useEffect(() => { const v = view.current, p = panel.current; if (v && p) { v.covered = open && !stacked ? p.offsetWidth : 0; v.below = stacked ? 0 : 58; } }, [open, stacked, ready]);
  const dv = WAYS[way][1].map((x) => x * strength);
  useEffect(() => { live.current?.order({ watch: chosen, plan: planning && chosen >= 0 ? dv : [0, 0, 0] }); }, [chosen, planning, way, strength]);

  const speed = (w: number) => { setWarp(w); live.current?.setWarp(w); }, slow = () => { if (warp > 60) speed(60); if (paused) play(true); };
  const play = (on: boolean) => { if (live.current) live.current.paused = !on; setPaused(!on); };
  const rule = (x: Partial<Laws>) => { setLaws((l) => ({ ...l, ...x })); live.current?.order({ laws: x }); };
  // Only looked up while someone may be searching.
  const picks = useMemo(() => { const l = live.current; return tab === 'one' && l ? l.names.flatMap((name, i) => (l.type[i] === NEW || !name ? [] : [{ i, o: { id: l.ids[i], name, intl: '', type: (['PAY', 'R/B', 'DEB'] as const)[l.type[i]] } as SpaceObject }])) : []; }, [tab, chosen, filled]), list = useMemo(() => picks.map((p) => p.o), [picks]);
  const latest = log[0], s = live.current && clock.t ? (clock.t - live.current.start) / 1000 : 0, recent = latest && live.current && (clock.t - latest.h.t) / 1000 < Math.max(30, clock.rate * 6);
  return (
    <div className="lab engine" data-open={open || undefined}>
      <div className="stage" ref={box} role="img" aria-label="Everything in orbit, moved live by the engine. Use the search under Object to choose something without a mouse." />
      <div className="curtain" data-up={(ready && !!now) || undefined} role="status">{!error && !(ready && now) && <p>{now ? 'Loading the Earth' : 'Putting every object in its place'}</p>}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption"><strong>{clock.t ? utc(clock.t) : ''}</strong><span>{clock.t ? `${day(clock.t)}, ${s < 60 ? 'just started' : `${span(s)} after you started`}` : ''}</span><p role="status">{recent && latest ? <b>{tell(latest.h)}</b> : ''}</p></div>
      {now && <dl className="census">
        <div><dt>In orbit</dt><dd>{count(now.counts.reduce((a, b) => a + b))}</dd></div>
        {KINDS.map((kind, i) => <div key={i}><dt><i style={{ background: kind.color }} />{kind.label}</dt><dd>{count(now.counts[i])}</dd></div>)}
        <div className="tally"><dt>Crashes</dt><dd>{count(now.crashes)}</dd></div><div><dt>Burned up</dt><dd>{count(now.burned)}</dd></div>
      </dl>}
      <aside className="figures" ref={panel} aria-label="Controls" inert={!open && !stacked}>
        <div className="speeds" role="group" aria-label="Which controls">{([['try', 'Experiments'], ['one', 'Object'], ['add', 'Add'], ['read', 'Readings']] as const).map(([v, l]) => <button key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>{l}</button>)}</div>
        {tab === 'try' && <Experiments {...{ laws, rule, filled, canFill: !!leo }} onFill={() => { setFilled(true); live.current?.order({ rest: true }); }} onSmash={() => { live.current?.order({ smash: 100 }); slow(); }} />}
        {tab === 'one' && (chosen < 0
          ? <>{lost && <section role="status"><h2>{tell(lost)}</h2><p>{more(lost) || `${count(Math.round(Math.max(0, Math.hypot(...lost.at) - EARTH_KM)))} km up`}</p></section>}<section><h2>Choose something{lost ? ' else' : ''}</h2><p>Click any dot, or search for it.</p><Search objects={list} id="live-hits" label="Find an object by name or catalog number" hint="Try HST or STARLINK" onPick={(k) => choose(picks[k].i, true)} /></section></>
          : watch && watch.i === chosen ? <One {...{ watch, staying, way, setWay, strength, setStrength }} onStay={() => { view.current?.stay(staying ? -1 : chosen); setStaying(!staying); }} onLeave={() => choose(-1, false)} onPush={() => live.current?.order({ push: chosen, dv })} onBlast={() => { live.current?.order({ blast: chosen }); slow(); }} onThrow={() => { live.current?.order({ throwAt: chosen }); slow(); }} /> : <p role="status">Reading its forces</p>)}
        {tab === 'add' && <Add left={now?.left ?? 0} onAdd={(a) => { live.current?.order({ add: { ...a, az: view.current?.facing ?? 0 } }); if (paused) play(true); }} />}
        {tab === 'read' && now && <Readings {...{ now, past, log, power: clock.power }} onSee={(h) => { const l = live.current; if (l && h.piece >= 0 && l.type[h.piece] === NEW) choose(h.piece, true); else view.current?.goTo(h.at); }} />}
      </aside>
      <div className="playback">
        <button onClick={() => play(paused)} disabled={!now}>{paused ? 'Play' : 'Pause'}</button>
        <div className="speeds" role="group" aria-label="Speed">{SPEEDS.map(([w, l]) => <button key={l} aria-pressed={warp === w} onClick={() => speed(w)}>{l}</button>)}</div>
        <span className="pace">{paused ? 'Paused' : clock.rate < 1.5 ? 'Running in real time' : `Running ${+(clock.rate / 60).toPrecision(2)} min every second`}</span>
        <button onClick={onRestart}>Start again</button>
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide controls' : 'Show controls'}</button>
      </div>
    </div>
  );
}

const times = (x: number, none: string) => (x === 0 ? none : x === 1 ? 'as it is' : `${count(x)} times`);
function Experiments({ laws, rule, filled, canFill, onFill, onSmash }: { laws: Laws; rule: (x: Partial<Laws>) => void; filled: boolean; canFill: boolean; onFill: () => void; onSmash: () => void }) {
  const slide = (label: string, key: keyof Laws, steps: number[], none: string) => <label>{label}<output>{times(laws[key], none)}</output><input type="range" min={0} max={steps.length - 1} value={steps.indexOf(laws[key])} aria-valuetext={times(laws[key], none)} onChange={(e) => rule({ [key]: steps[+e.target.value] })} /></label>;
  return <>
    <section><h2>Try this</h2><div className="presets futures">
      <button onClick={() => rule({ big: 1000 })}><b>Start a chain reaction</b><span>Makes everything 1,000 times wider, so things hit each other within minutes instead of years.</span></button>
      <button onClick={() => rule({ gravity: laws.gravity ? 0 : 1 })}><b>{laws.gravity ? 'Switch gravity off' : 'Switch gravity back on'}</b><span>{laws.gravity ? 'Everything flies off in a straight line. Switch it back on and see what returns.' : 'Whatever is still slow enough falls back into an orbit, or into the air.'}</span></button>
      <button onClick={() => rule({ air: 100000 })}><b>Let the air reach space</b><span>Thickens the air 100,000 times. Low satellites come down within days.</span></button>
      <button onClick={onSmash}><b>Blow up 100 satellites</b><span>Picked at random in low orbit. Watch the clouds stretch into rings.</span></button>
      {canFill && <button onClick={onFill} disabled={filled}><b>{filled ? 'Dead rockets and debris added' : 'Add the dead rockets and debris'}</b><span>Thousands of real objects our live feed leaves out. Their heights and tilts are real, their places along the orbit are made up.</span></button>}
    </div></section>
    <section><h2>Laws of nature</h2>
      {slide("Earth's gravity", 'gravity', GRAVITY, 'none')}{slide('Thickness of the air', 'air', AIR, 'none')}{slide('Width of every object', 'big', BIG, '')}
      <button className="link" onClick={() => rule(REAL)} disabled={Object.entries(REAL).every(([k, v]) => laws[k as keyof Laws] === v)}>Back to the real ones</button>
    </section>
    <details><summary>How this works, and what is real</summary><ul className="limits">
      <li>Satellites start where the public catalog puts them right now. From there our own engine moves each one by the forces on it, at least once for every minute that passes.</li>
      <li>The forces are the Earth's gravity with its bulge, air drag, the Moon, the Sun, and the push of sunlight. After a day, half of all objects are within about 3 km of the standard orbit model.</li>
      <li>Crashes are not scripted. Several times a minute the engine checks everything against its neighbours, and whatever touches breaks up by NASA's model.</li>
      <li>Nobody steers. Real satellites dodge and hold their height, so don't read this as a forecast. Real positions are only known to about a kilometre.</li>
      <li>Masses and widths are published figures or estimates. Pieces under 10 cm are left out, and so are space stations with people aboard.</li>
      <li>There is room for 60,000 objects. As it fills up, only the bigger pieces of each crash are kept.</li>
    </ul></details>
  </>;
}

const FORCES: [keyof Forces, string][] = [['gravity', "Earth's gravity"], ['bulge', "Earth's bulge"], ['air', 'Air'], ['moon', 'Moon'], ['sun', 'Sun'], ['light', 'Sunlight']];
/** A force beside gravity on the ground, in words. */
const against = (a: number) => { const g = a / 9.80665; return g < 1e-12 ? 'none' : g >= 0.01 ? `${g < 10 ? +g.toPrecision(2) : two(g)} g` : `1/${g < 1e-9 ? `${two(1e-9 / g)} billion` : g < 1e-6 ? `${two(1e-6 / g)} million` : two(1 / g)} g`; };
const heights = (path: ArrayLike<number>) => { let lo = Infinity, hi = 0; for (let i = 0; i < path.length; i += 3) { const r = Math.hypot(path[i], path[i + 1], path[i + 2]) - EARTH_KM; lo = Math.min(lo, r); hi = Math.max(hi, r); } return [lo, hi]; };
const kmsUp = (lo: number, hi: number) => (!Number.isFinite(hi) || !Number.isFinite(lo) ? 'no longer an orbit' : lo < 100 ? `comes down, from ${count(Math.round(hi))} km` : `${count(Math.round(lo))} to ${count(Math.round(hi))} km`);

function One({ watch: w, staying, way, setWay, strength, setStrength, onStay, onLeave, onPush, onBlast, onThrow }: { watch: Watch; staying: boolean; way: number; setWay: (n: number) => void; strength: number; setStrength: (n: number) => void; onStay: () => void; onLeave: () => void; onPush: () => void; onBlast: () => void; onThrow: () => void }) {
  const [lo, hi] = w.planned ? heights(w.planned) : [0, 0];
  return <>
    <section><h2>{cap(w.name)}</h2><p>{KINDS[w.type].label.replace(/s$/, '')}, {weight(w.kg)}, about {gap(w.size / 1000).replace('0 m', 'under 1 m')} wide</p>
      <dl className="gauges"><div><dt>Height now</dt><dd>{count(Math.round(w.km))} km</dd></div><div><dt>Speed</dt><dd>{w.kms.toFixed(2)} km/s</dd></div><div><dt>Lowest to highest</dt><dd>{kmsUp(w.low, w.high)}</dd></div><div><dt>Once round</dt><dd>{Number.isFinite(w.minutes) ? span(w.minutes * 60) : 'never'}</dd></div></dl>
      <div className="go"><button onClick={onStay}>{staying ? 'Stop following' : 'Follow it'}</button><button onClick={onLeave}>Let go</button></div></section>
    <section><h2>Forces on it now</h2><p className="fine">1 g is gravity on the ground. Each step along a bar is 10 times stronger.</p>
      <ul className="forces">{FORCES.map(([k, label]) => <li key={k}><span>{label}</span><i><b style={{ width: `${Math.min(100, Math.max(0, ((Math.log10(Math.max(1e-13, w.forces[k] / 9.80665)) + 12) / 12) * 100))}%` }} /></i><span>{against(w.forces[k])}</span></li>)}</ul></section>
    <section><h2>Push it</h2><div className="ways" role="group" aria-label="Direction">{WAYS.map(([l], i) => <button key={l} aria-pressed={way === i} onClick={() => setWay(i)}>{l}</button>)}</div>
      <label>How hard<output>{count(strength)} m/s</output><input type="range" min={0} max={36} value={Math.round((Math.log10(strength) - 1) * 12)} aria-valuetext={`${strength} metres a second`} onChange={(e) => setStrength(+(10 ** (1 + +e.target.value / 12)).toPrecision(2))} /></label>
      <p className="fine">{w.planned ? (lo < 105 ? 'The dashed line shows its new path. It would hit the air and burn up.' : hi > 3e5 ? 'The dashed line shows its new path. It would leave the Earth.' : `The dashed line shows its new path, ${kmsUp(lo, hi)} up.`) : 'Working out the new path'}</p>
      <div className="go"><button className="run" onClick={onPush}>Push</button></div></section>
    <section><h2>Break it</h2><div className="presets futures"><button onClick={onBlast}><b>Blow it up</b><span>Like a fuel tank or battery bursting.</span></button><button onClick={onThrow}><b>Throw a rocket stage at it</b><span>Nine tonnes at 9 km/s. It arrives 10 minutes from now, in the engine's time.</span></button></div></section>
  </>;
}

function Add({ left, onAdd }: { left: number; onAdd: (a: { model: number; count: number; km: number; tilt: number }) => void }) {
  const [a, set] = useState({ model: 1, count: 1, km: 550, tilt: 53 }), put = (x: Partial<typeof a>) => set({ ...a, ...x }), HOW = [1, 10, 50, 200, 1000];
  return <form onSubmit={(e) => { e.preventDefault(); onAdd(a); }}>
    <section><h2>What to add</h2><div className="ways" role="group" aria-label="What to add">{MODELS.map((m, i) => <button type="button" key={m.name} aria-pressed={a.model === i} onClick={() => put({ model: i })}>{m.name}<span>{weight(m.kg)}</span></button>)}</div></section>
    <section><h2>Where</h2>
      <label>How many<output>{count(a.count)}</output><input type="range" min={0} max={HOW.length - 1} value={HOW.indexOf(a.count)} aria-valuetext={String(a.count)} onChange={(e) => put({ count: HOW[+e.target.value] })} /></label>
      <label>Height<output>{count(a.km)} km</output><input type="range" min={0} max={100} value={Math.round((Math.log(a.km / 150) / Math.log(36000 / 150)) * 100)} aria-valuetext={`${a.km} km`} onChange={(e) => put({ km: Math.round((150 * (36000 / 150) ** (+e.target.value / 100)) / 10) * 10 })} /></label>
      <label>Tilt against the equator<output>{a.tilt}°</output><input type="range" min={0} max={180} value={a.tilt} onChange={(e) => put({ tilt: +e.target.value })} /></label>
      <p className="fine">Above 90° it goes round the wrong way, into the traffic. More than one are spread around the whole orbit.</p>
      {a.count > left && <p className="fine" role="alert">There is only room for {count(left)} more.</p>}
      <div className="go"><button className="run">Add {a.count === 1 ? 'it' : 'them'}</button></div></section>
  </form>;
}

function Readings({ now, past, log, power, onSee }: { now: Frame; past: Sample[]; log: { id: number; h: Happening }[]; power: number; onSee: (h: Happening) => void }) {
  const end = Math.max(60, past.at(-1)?.s ?? 0), top = Math.max(10, ...past.map((p) => p.fresh)), nice = [1, 2, 5, 10].map((k) => k * 10 ** Math.floor(Math.log10(top))).find((v) => v >= top)!;
  return <>
    <section><h2>Where everything is</h2><p className="fine">Objects at each height, live.</p><Skyline heights={now.heights} kinds={KINDS} /></section>
    <section><h2>New debris in orbit</h2><Lines lines={[{ name: 'New debris', color: KINDS[NEW].color, points: past.map((p) => [p.s, p.fresh]) }]} x={[0, end]} y={nice} label={`New debris in orbit since the start. Now ${count(now.counts[NEW])}.`} ticks={[[0, 'start'], [end, span(end)]]} yTicks={[0, nice / 2, nice]} when={(v) => span(v)} /></section>
    <section><h2>The engine</h2><dl className="gauges"><div><dt>Moves worked out a second</dt><dd>{power ? `${(power / 1e6).toFixed(1)} million` : 'none yet'}</dd></div><div><dt>Passes closer than 1 km</dt><dd>{count(now.passes)}</dd></div><div><dt>Nearest miss so far</dt><dd>{now.closest ? gap(now.closest.km) : 'none yet'}</dd></div></dl>{now.closest && <p className="fine">{cap(now.closest.a)} and {now.closest.b}</p>}</section>
    <section><h2>What happened</h2>{log.length ? <ol className="crashes">{log.slice(0, 60).map(({ id, h }) => <li key={id} data-past><button onClick={() => onSee(h)}><b>{tell(h)}</b><span>{[utc(h.t), more(h)].filter(Boolean).join(', ')}</span></button></li>)}</ol> : <p>Nothing yet. At their real width, things in orbit rarely touch.</p>}</section>
  </>;
}
