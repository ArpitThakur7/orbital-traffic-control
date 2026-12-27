import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { SHATTER, crash2009, energy, pieceCount } from '../../shared/breakup.ts';
import { DAY, MU, YEAR } from '../../shared/decay.ts';
import { HARMFUL, MATERIALS, aimed, guess, toLatLon } from '../../shared/entry.ts';
import { EARTH_KM, altitudes } from '../../shared/orbit.ts';
import { band } from '../../shared/people.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { link as fallLink } from '../impact.ts';
import { REAL, atRisk, canCrash, link, makeCrash, massOf, meetings, readSetup, type Crash, type Setup } from '../lab.ts';
import { markOf } from '../scene/cloud.ts';
import { FIRST, Film, LAST, type Beat } from '../scene/film.ts';
import { calm } from '../theme.ts';
import { Bars } from '../ui/Bars.tsx';
import { useConjunctions, useDebris2009 } from '../ui/data.ts';
import { about, count, odds, span, two, weight } from '../ui/format.ts';
import { narrow, onNarrow } from '../ui/hooks.ts';
import { Gabbard, Lines, PARENTS, type Dots } from '../ui/LabCharts.tsx';
import { usePeople } from '../ui/places.ts';
import { Rows } from '../ui/Rows.tsx';
import { Search } from '../ui/Search.tsx';
import { TIMES, YEARS, leftover, type Ground, type Sim } from '../workers/breakup.ts';

const LAP = 6000, STOPS: [number, string][] = [[0, 'Impact'], [1, '1 s'], [60, '1 min'], [LAP, '1 lap'], [DAY, '1 day'], [30 * DAY, '1 month'], [YEAR, '1 year'], [YEARS * YEAR, `${YEARS} years`]];
const FIGURES = 12.4; // where the first run brings the figures in: the cloud has just cleared the wreck

function story({ a, b, kms, real, overlap }: Crash, sim: Sim, s: number, t: number) {
  if (s < -5) return real ? 'Iridium 33, a working phone satellite, 789 km above Siberia. 10 February 2009.' : `${a.name}, on the orbit it is flying today.`;
  if (s < 0 && !b.kg) return 'Fuel left in the tanks, or a failing battery, can burst a satellite years after it stops working.';
  if (s < 0) return real ? `Cosmos 2251, out of service, comes in at ${kms.toFixed(1)} km/s.` : `${b.name}, ${b.kg < 1 ? `${Math.round(b.kg * 1000)} g` : `${count(Math.round(b.kg))} kg`}, comes in at ${kms.toFixed(1)} km/s.`;
  if (s < 5.6 && !b.kg) return 'It bursts from the inside. The pieces leave more slowly than they would after a crash.';
  if (s < 5.6 && sim.whole && overlap < 1) return 'Only the parts in each other\'s way are destroyed. The rest of each one flies on.';
  if (s < 5.6) return sim.whole ? 'A shock wave crosses the metal at about 5 km/s. Nothing stays whole.' : 'The hit is too weak to break the whole satellite. It tears a hole and throws out pieces.';
  if (s < 12.4) return `${count(sim.n)} pieces over ${Math.round(sim.smallest * 100)} cm, still moving with the satellite they came from.`;
  if (t < 3 * LAP) return 'Pieces kicked forward climb and fall behind. Pieces kicked back drop and race ahead.';
  if (t < 20 * DAY) return 'Within a day, each cloud has closed into a ring.';
  if (t < 1.2 * YEAR) return 'The Earth is wider at the equator, which twists every orbit at its own rate. The rings fan out.';
  if (t < 25 * YEAR) return 'A shell. Thin air drags the lightest and lowest pieces down first.';
  return `${YEARS} years on, whatever is left was thrown the highest.`;
}

const sorted = (sim: Sim, from: 0 | 1 | null, over = 0.1) => Float64Array.from([...sim.end].filter((_, i) => sim.size[i] >= over && (from === null || sim.from[i] === from))).sort();
const upAt = (ends: Float64Array, t: number) => { let lo = 0, hi = ends.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ends[m] > t) hi = m; else lo = m + 1; } return ends.length - lo; };

/** Where every piece over 10 cm stands on the Gabbard diagram at one moment. */
function dotsAt(sim: Sim, t: number): Dots {
  const K = TIMES.length, rows = new Float32Array(sim.n * 4); let k = 0, n = 0;
  while (k < K - 2 && TIMES[k + 1] <= t) k++;
  const u = Math.min(1, Math.max(0, (t - TIMES[k]) / (TIMES[k + 1] - TIMES[k])));
  for (let i = 0; i < sim.n; i++) {
    if (sim.size[i] < 0.1 || sim.end[i] <= t) continue;
    const j = i * K + k, a = sim.a[j] + (sim.a[j + 1] - sim.a[j]) * u, e = sim.e[j] + (sim.e[j + 1] - sim.e[j]) * u;
    rows.set([(2 * Math.PI * Math.sqrt(a ** 3 / MU)) / 60, a * (1 + e) - EARTH_KM, a * (1 - e) - EARTH_KM, sim.from[i]], n++ * 4);
  }
  return { rows, n };
}
const Key = ({ crash, more }: { crash: Crash; more?: string }) => <p className="key">{[crash.a, crash.b].map((x, i) => x.kg > 0 && <span key={i}><i style={{ background: PARENTS[i] }} />{x.name}</span>)}{more}</p>;

export default function Lab({ route, objects, find }: { route: string; objects: SpaceObject[]; find: (id: number) => SpaceObject | undefined }) {
  const setup = useMemo(() => readSetup(route.split('/'), find), [route, find]), crash = useMemo(() => makeCrash(setup, find), [setup, find]);
  const [sim, setSim] = useState<Sim | null>(null), [ground, setGround] = useState<Ground | null>(null), [ready, setReady] = useState(false), [error, setError] = useState(''), [playing, setPlaying] = useState(false), [beat, setBeat] = useState({ s: FIRST, t: 0 }), [open, setOpen] = useState(false), [tab, setTab] = useState<'after' | 'real' | 'pieces' | 'new'>('after'), [picked, setPicked] = useState(-1), [one, setOne] = useState<Beat['one']>(null);
  const stacked = useSyncExternalStore(onNarrow, () => narrow.matches); // on small screens the figures sit under the film
  const box = useRef<HTMLDivElement>(null), film = useRef<Film | null>(null), slider = useRef<HTMLInputElement>(null), clock = useRef<HTMLElement>(null), pace = useRef<HTMLElement>(null), left = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null);

  useEffect(() => {
    setSim(null); setGround(null); setReady(false); setError(''); setPicked(-1);
    if (!crash) return;
    const w = new Worker(new URL('../workers/breakup.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ sim: Sim } | { ground: Ground }>) => { if ('sim' in e.data) setSim(e.data.sim); else { setGround(e.data.ground); w.terminate(); } };
    w.onerror = () => setError('The breakup could not be worked out. Try different numbers, or reload the page.');
    w.postMessage(crash);
    return () => w.terminate();
  }, [crash]);

  useEffect(() => {
    if (!sim || !crash) return;
    let shown = 0, was = FIRST, dead = false; const event = crash.b.kg ? 'impact' : 'the explosion';
    const ends = sorted(sim, null), onBeat = (b: Beat) => {
      if (slider.current && document.activeElement !== slider.current) slider.current.value = String(b.s);
      const now = performance.now();
      if (was < FIGURES && b.s >= FIGURES && b.rate > 0) setOpen(true);
      was = b.s;
      if (now - shown < 120) return;
      shown = now;
      if (clock.current) clock.current.textContent = b.s < 0 ? `${span(b.t)} before ${event}` : b.s < 0.05 ? (crash.b.kg ? 'Impact' : 'Explosion') : `${span(b.t)} after ${event}`;
      if (pace.current) pace.current.textContent = !b.rate ? '' : b.rate < 0.7 ? `Slowed ${count(+(1 / b.rate).toPrecision(2))} times` : b.rate < 1.5 ? 'Real time' : `${span(b.rate)} every second`;
      if (left.current) left.current.textContent = count(b.t < 0 ? 0 : upAt(ends, b.t));
      setPlaying(!!film.current?.playing); setBeat({ s: b.s, t: b.t }); setOne(b.one);
    };
    try {
      const f = (film.current = new Film(box.current!, crash, sim, onBeat, setPicked)), still = calm();
      setOpen(still);
      f.start().then(() => { if (dead) return; if (still) f.seek(markOf(3 * DAY)); setReady(true); }, () => { if (!dead) setError('The pictures of the Earth did not load. Check your connection, then reload the page.'); });
      return () => { dead = true; f.dispose(); film.current = null; };
    } catch { box.current!.replaceChildren(); setOpen(true); setReady(true); setError('This browser could not start 3D graphics. The figures still work.'); }
  }, [sim, crash]);
  useEffect(() => { // keep the Earth centred in whatever the panel leaves free
    const f = film.current, p = panel.current; if (!f || !p) return;
    f.covered = open && getComputedStyle(p).position === 'absolute' ? p.offsetWidth : 0;
  }, [open, sim, ready]);

  useEffect(() => { film.current?.open(picked); if (picked >= 0) { setTab('pieces'); setOpen(true); } }, [picked]);

  const seek = useCallback((s: number) => film.current?.seek(s), []), play = () => { const f = film.current; if (!f) return; f.play(!f.playing); setPlaying(f.playing); };
  if (!crash) return <p className="page empty">That satellite's orbit can't be worked out right now. <a href="#lab/2009">Watch the 2009 collision</a></p>;
  const tabs = ([['after', 'Aftermath'], ['pieces', 'Pieces'], ['real', 'Real debris'], ['new', 'New crash']] as const).filter(([k]) => k !== 'real' || crash.real), showing = tab === 'real' && !crash.real ? 'after' : tab;
  return (
    <div className="lab" data-open={open || undefined} data-cinema={(!open && playing) || undefined}>
      <div className="stage" ref={box} role="img" aria-label={`Film of ${crash.b.kg ? `${crash.b.name} hitting ${crash.a.name}` : `${crash.a.name} exploding`}, and where the pieces go over ${YEARS} years.`} />
      <div className="curtain" data-up={ready || undefined} role="status">{!ready && !error && (sim ? 'Loading the Earth' : 'Working out where every piece goes')}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption">
        <strong ref={clock} /><span ref={pace} />
        <p aria-live="polite">{sim && ready && (picked >= 0 ? `One piece of ${[crash.a, crash.b][sim.from[picked]].name}, seen from beside it. Its size comes from the model, its shape is a guess.` : story(crash, sim, beat.s, beat.t))}</p>
      </div>
      <aside className="figures" ref={panel} aria-label="Figures" inert={!open && !stacked}>
        <div className="speeds" role="group" aria-label="Which figures">{tabs.map(([k, l]) => <button key={k} aria-pressed={showing === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        {sim && showing === 'after' && <Aftermath {...{ sim, ground, crash, objects }} t={beat.t} left={left} />}
        {sim && showing === 'pieces' && <Pieces {...{ sim, ground, crash, setup, picked, setPicked, one }} />}
        {sim && showing === 'real' && <Reality {...{ sim, crash, objects }} />}
        {showing === 'new' && <NewCrash key={route} {...{ setup, objects, find }} />}
      </aside>
      <div className="playback">
        <button onClick={play} disabled={!ready}>{playing ? 'Pause' : beat.s >= LAST - 0.01 ? 'Replay' : 'Play'}</button>
        <div className="track">
          <input ref={slider} type="range" min={FIRST} max={LAST} step={0.001} defaultValue={FIRST} aria-label="Move through time" onChange={(e) => { seek(+e.target.value); setPlaying(false); }} onPointerUp={(e) => e.currentTarget.blur()} />
          <div className="stops">{STOPS.map(([t, l]) => <button key={l} style={{ left: `${((markOf(t) - FIRST) / (LAST - FIRST)) * 100}%` }} onClick={() => { seek(t === 0 ? 1.2 : markOf(t)); setPlaying(false); }}>{t === 0 && !crash.b.kg ? 'Explosion' : l}</button>)}</div>
        </div>
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide figures' : 'Show figures'}</button>
      </div>
    </div>
  );
}

function Aftermath({ sim, ground, crash, objects, t, left }: { sim: Sim; ground: Ground | null; crash: Crash; objects: SpaceObject[]; t: number; left: RefObject<HTMLElement | null> }) {
  const file = useConjunctions(), risk = useMemo(() => atRisk(sim, objects), [sim, objects]);
  const lines = useMemo(() => ([0, 1] as const).map((k) => { const ends = sorted(sim, k); return { name: [crash.a, crash.b][k].name, color: PARENTS[k], points: Array.from({ length: YEARS + 1 }, (_, y) => [y, upAt(ends, Math.max(1, y * YEAR))] as [number, number]) }; }).filter((l) => l.points[0][1] > 0), [sim, crash]);
  const most = nice(Math.max(...lines.map((l) => l.points[0][1]), 1)), frame = useMemo(() => frameOf(sim), [sim]), step = Math.floor(Math.max(0, t) < DAY ? 0 : markOf(t) * 6), dots = useMemo(() => dotsAt(sim, Math.max(0, t)), [sim, step]);
  const total = risk.reduce((n, r) => n + r.passes, 0), today = file && file !== 'missing' ? file.totals.listed : 0;
  return <>
    <p className="big"><strong ref={left}>{count(t < 0 ? 0 : dots.n)}</strong> pieces over 10 cm in orbit</p>
    <p className="fine">Radar can follow these. The formula also gives about {count(+sim.over1.toPrecision(2))} pieces over 1 cm, which it mostly can't.{!sim.whole && ' The satellite itself stays in one piece.'} Click any dot in the film to open that piece.</p>
    {sim.whole && crash.overlap < 1 && <p className="fine">NASA's formula only covers full hits. Here we break the {Math.round(crash.overlap * 100)}% of each object that is in the other's way, and leave the rest whole. Treat it as a rough guess.</p>}
    <section><h3>Pieces left over time</h3><Key crash={crash} />
      <Lines lines={lines} x={[0, YEARS]} y={most} now={t / YEAR} yTicks={[0, most / 2, most]} ticks={[[0, 'Crash'], [10, '10'], [20, '20'], [30, '30'], [50, '50 years']]} label={`Pieces over 10 cm still in orbit. ${lines.map((l) => `${l.name}: ${l.points[0][1]} at first, ${l.points[10][1]} after 10 years, ${l.points[YEARS][1]} after ${YEARS}`).join('. ')}.`} />
    </section>
    <section><h3>How high the pieces fly</h3>
      <Gabbard dots={dots} {...frame} label={`Highest and lowest point of ${dots.n} pieces against the time each takes to circle the Earth.`} />
      <p className="fine">Each piece is two dots: its highest and lowest point, in km. The X shape is the mark of a breakup. Its left arm falls in first.</p>
    </section>
    <section><h3>Satellites that would fly through it</h3>
      {total > 0.5 ? <><p className="big"><strong>{count(+total.toPrecision(2))}</strong> more passes under 5 km a week</p>
        {today > 0 && <p className="fine">Today's traffic has about {count(+today.toPrecision(2))} a week.</p>}
        <Bars unit={(n) => count(+n.toPrecision(2))} bars={risk.slice(0, 7).map((r) => ({ label: title(r.fleet), value: r.passes, tip: `${title(r.fleet)}: ${count(r.satellites)} working ${r.satellites === 1 ? 'satellite' : 'satellites'}, about ${count(+r.passes.toPrecision(2))} passes a week` }))} />
        <p className="fine">Working satellites flying today, against pieces over 10 cm one year after the crash. An estimate from how crowded each height is, not a prediction for any one satellite.</p></>
        : <p className="fine">A year after the crash, too few pieces are left to matter to working satellites.</p>}
    </section>
    <Falling {...{ sim, ground }} />
    <Method />
  </>;
}

const title = (s: string) => (s.length <= 3 || s.includes(' ') ? s : s[0] + s.slice(1).toLowerCase());
const nice = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 4, 5, 8, 10].map((k) => k * p).find((v) => v >= n)!; };
/** A Gabbard frame that holds nearly every piece and doesn't move while time runs. */
function frameOf(sim: Sim) { const d = dotsAt(sim, 1), p: number[] = [], h: number[] = []; for (let i = 0; i < d.n; i++) { p.push(d.rows[i * 4]); h.push(d.rows[i * 4 + 1]); } p.sort((a, b) => a - b); h.sort((a, b) => a - b); const q = (v: number[], f: number) => v[Math.floor(f * (v.length - 1))] ?? 0; return { x: [Math.min(87, Math.floor(q(p, 0.01))), Math.max(100, Math.ceil(q(p, 0.98)))] as [number, number], y: Math.min(4000, Math.max(1000, Math.ceil(q(h, 0.97) / 500) * 500)) }; }

function Reality({ sim, crash, objects }: { sim: Sim; crash: Crash; objects: SpaceObject[] }) {
  const file = useDebris2009(), now = Date.now(), since = (now - crash2009) / 1000, frame = useMemo(() => frameOf(sim), [sim]);
  const model = useMemo(() => dotsAt(sim, since), [sim]);
  const real = useMemo(() => { const list = objects.filter((o) => /^(IRIDIUM 33|COSMOS 2251) DEB/.test(o.name)), rows = new Float32Array(list.length * 4); list.forEach((o, i) => { const h = altitudes(o.meanMotion, o.ecc); rows.set([1440 / o.meanMotion, h.apogee, h.perigee, o.name.startsWith('IRI') ? 0 : 1], i * 4); }); return { rows, n: list.length }; }, [objects]);
  if (!file) return <p className="fine" role="status">Loading</p>;
  if (file === 'missing') return <p className="fine">The record of real debris is not published yet. If you run this site yourself, run "npm run data".</p>;
  const sides = [{ k: 0 as const, name: 'Iridium 33', f: file.iridium }, { k: 1 as const, name: 'Cosmos 2251', f: file.cosmos }].map((s) => {
    const ends = sorted(sim, s.k), at = (y: number) => (upAt(ends, Math.max(1, (Date.UTC(y, 0, 1) - crash2009) / 1000)) / ends.length) * 100;
    return { ...s, made: ends.length, real: s.f.left.map((n, i) => [2010 + i, (n / s.f.total) * 100] as [number, number]), model: s.f.left.map((_, i) => [2010 + i, at(2010 + i)] as [number, number]) };
  }), last = 2009 + file.iridium.left.length, pct = (n: number) => `${Math.round(n)}%`;
  return <>
    <p>The model knows only the two masses and their orbits. Here it is against what radar has catalogued since.</p>
    <table><thead><tr><th>Pieces</th><th>Model, over 10 cm</th><th>Catalogued</th></tr></thead>
      <tbody>{sides.map((s) => <tr key={s.name}><td><i className="dot" style={{ background: PARENTS[s.k] }} />{s.name}</td><td>{count(s.made)}</td><td>{count(s.f.total)}</td></tr>)}</tbody></table>
    {sides.map((s) => <section key={s.name}><h3>{s.name}: share still in orbit</h3><p className="key"><span><i style={{ background: PARENTS[s.k] }} />Model</span><span><i style={{ background: '#e3ebec' }} />Real</span></p>
      <Lines height={112} lines={[{ name: 'Model', color: PARENTS[s.k], points: s.model }, { name: 'Real', color: '#e3ebec', dashed: true, points: s.real }]} x={[2010, last]} y={100} yTicks={[0, 50, 100]} unit={pct} ticks={[[2010, '2010'], [2014, '2014'], [2018, '2018'], [2022, '2022'], [last, String(last)]]} label={`Share of ${s.name} pieces still in orbit at the start of ${last}: model ${pct(s.model.at(-1)![1])}, real ${pct(s.real.at(-1)![1])}.`} /></section>)}
    <section><h3>Where the pieces are now</h3><Key crash={crash} />
      <h4>Model: {count(model.n)} pieces</h4><Gabbard dots={model} {...frame} height={140} label={`Model: ${model.n} pieces left today, by highest and lowest point.`} />
      <h4>Real: {count(real.n)} catalogued pieces</h4><Gabbard dots={real} {...frame} height={140} label={`Real catalog: ${real.n} pieces left today, by highest and lowest point.`} /></section>
    <section><h3>Where the model is wrong, and why</h3><ul className="limits">
      <li>It makes about half the pieces that were catalogued. The formula was fitted to lab tests of older satellites, and radar also catalogues some pieces under 10 cm.</li>
      <li>In the first year it loses pieces faster than the record shows. The lightest ones fell before radar had catalogued them, so the record never counted them.</li>
      <li>Later, real Iridium pieces fall faster than ours. They seem to be lighter for their size than the formula expects. Since about 2022, both real clouds have thinned faster than ours.</li>
      <li>The angle and the exact point of contact are not public, so no single piece here matches a real one.</li>
    </ul></section>
    <Method />
  </>;
}

const Method = () => <details><summary>How this works, and what is real</summary><ul className="limits">
  <li>The number, size, mass and speed of the pieces come from NASA's Standard Breakup Model. Pieces then drift and sink under the Earth's bulge and thin air that swells with the solar cycle.</li>
  <li>Sparks, dust and the shape of the shards are drawn for the eye. So is the Sun's place: the real 2009 crash happened in the Earth's shadow.</li>
  <li>After the first laps, the film slows the pieces' motion so you can follow them. Which orbits they are on, and which have fallen, always matches the clock.</li>
  <li>Dots are far larger than real pieces, which would be invisible from here. An opened piece has its true size, but its shape and material are a guess from how heavy it is for its size.</li>
  <li>Explosions use NASA's formula for rocket stages of 600 to 1,000 kg. For lighter objects we scale it down, which is our own estimate.</li>
  <li>Earth by day and night, clouds and the Milky Way: NASA. Clouds are from 20 March 2026. Stars: Yale Bright Star Catalogue. Orbits: CelesTrak.</li>
</ul></details>;

/** What of the cloud comes down within the simulated years, and what of that lands. */
function Falling({ sim, ground }: { sim: Sim; ground: Ground | null }) {
  const grid = usePeople(), sum = useMemo(() => {
    if (!ground) return null; let falls = 0, lands = 0, kg = 0, harms = 0, tilt = 0; // widest band any landing piece can reach
    for (let i = 0; i < sim.n; i++) { if (sim.end[i] > YEARS * YEAR) continue; falls++; if (!ground.lands[i]) continue; lands++; kg += ground.lands[i]; harms += ground.harms[i]; const d = (sim.inc[i] * 180) / Math.PI; tilt = Math.max(tilt, Math.min(d, 180 - d)); }
    return { falls, lands, kg, harms, tilt };
  }, [sim, ground]), under = useMemo(() => (grid && grid !== 'missing' && sum?.lands ? band(grid, sum.tilt) : null), [grid, sum]);
  if (!sum) return <section><h3>What falls to Earth</h3><p className="fine" role="status">Flying each piece down through the air</p></section>;
  return <section><h3>What falls to Earth</h3>
    <p className="big"><strong>{count(sum.lands)}</strong> of {count(sum.falls)} falling pieces would reach the ground</p>
    {sum.lands ? <Rows rows={[['Weight that lands', `about ${weight(sum.kg)}`], ['Where', `anywhere from ${Math.round(sum.tilt)}° south to ${Math.round(sum.tilt)}° north`], ['People living there', !!under && about(under.people)], ['Chance that anyone is hurt', !!under && odds((sum.harms / 1e6) * under.crowd)]]} /> : null}
    <p className="fine">Over {YEARS} years. {sum.lands ? 'Each comes down at its own time and place, and where can only be told in its last hours. Open a piece to follow it down.' : 'Everything that falls is small enough to burn up on the way.'} Counts pieces over {Math.round(sim.smallest * 100)} cm.</p>
  </section>;
}

const metres = (m: number) => (m < 1 ? `${two(m * 100)} cm` : `${two(m)} m`);
const until = (s: number) => (s > YEARS * YEAR ? `still up after ${YEARS} years` : `falls after ${span(s)}`);

/** The biggest pieces as a list, and everything known about the one that is open. */
function Pieces({ sim, ground, crash, setup, picked: i, setPicked, one }: { sim: Sim; ground: Ground | null; crash: Crash; setup: Setup; picked: number; setPicked: (i: number) => void; one: Beat['one'] }) {
  const order = useMemo(() => Array.from({ length: sim.n }, (_, k) => k).sort((a, b) => sim.size[b] - sim.size[a]), [sim]), from = (k: number) => [crash.a, crash.b][sim.from[k]], kgOf = (k: number) => (0.556945 * sim.size[k] ** 2.0047077) / sim.am[k];
  // Where it comes down can't be known. Start the fall film near the place where it broke off, but out of the polar night. The visitor can move it.
  const spot = useMemo(() => { const at = toLatLon(crash.a.orbit.slice(0, 3) as [number, number, number]); return { lat: Math.min(45, Math.max(-45, at.lat)), lon: ((at.lon - (crash.gmst * 180) / Math.PI + 900) % 360) - 180 }; }, [crash]);
  const down = useMemo(() => (i < 0 || i >= sim.n || leftover(sim, i) ? null : aimed([guess(sim.size[i], sim.am[i]).part], (sim.inc[i] * 180) / Math.PI, spot.lat, spot.lon, true, 'lands').parts[0]), [sim, i, spot]);
  if (i < 0 || i >= sim.n) return <>
    <p>Click any dot in the film to fly to it, or pick one of the biggest here.</p>
    <div className="parts">{order.slice(0, 20).map((k) => <div key={k}><button onClick={() => setPicked(k)}><span><i className="dot" style={{ background: PARENTS[sim.from[k]] }} />{leftover(sim, k) ? `Rest of ${from(k).name}` : `${metres(sim.size[k])}, ${weight(kgOf(k))}`}</span><span>{until(sim.end[k])}</span></button></div>)}</div>
    <Key crash={crash} />
  </>;
  const rest = leftover(sim, i), kg = kgOf(i), { looks, part } = guess(sim.size[i], sim.am[i]), a = sim.a[i * TIMES.length], e = sim.e[i * TIMES.length], tilt = (sim.inc[i] * 180) / Math.PI, kick = Math.hypot(sim.dv[i * 3], sim.dv[i * 3 + 1], sim.dv[i * 3 + 2]) * 1000;
  const id = sim.from[i] ? setup.other : setup.id;
  const to = !rest ? fallLink({ kind: 'piece', size: sim.size[i], am: sim.am[i], tilt, ...spot }) : id && id !== REAL ? fallLink({ kind: 'craft', id, kg, ...spot }) : null;
  return <>
    <button className="back" onClick={() => setPicked(-1)}>Back to the whole cloud</button>
    <p className="big"><strong>{rest ? 'What is left' : `Piece ${count(i + 1)}`}</strong> of {from(i).name}</p>
    <Rows rows={[['Probably', rest ? 'the part that was not hit' : looks.toLowerCase()], ['Longest side', metres(sim.size[i])], ['Weight', weight(kg)], ['Thrown off at', !rest && `${two(kick)} m/s`], ['Height now', !!one && `${count(Math.round(one.km))} km`], ['Speed now', !!one && `${one.kms.toFixed(2)} km/s`], ['Orbit at first', `${count(Math.round(a * (1 - e) - EARTH_KM))} to ${count(Math.round(a * (1 + e) - EARTH_KM))} km up`], ['How long it stays up', until(sim.end[i])]]} />
    <section><h3>If it falls to Earth</h3>
      {rest ? <p>It breaks up on the way down, and its toughest parts reach the ground{ground && `: about ${weight(ground.lands[i])}`}.</p> : down!.kg > 0 ? <><p>It reaches the ground.</p><Rows rows={[['Weight left', weight(down!.kg)], ['Lands at', `${count(Math.round(down!.speed * 3.6))} km/h`], ['Hits with', `${two(down!.joules)} joules, ${down!.joules >= HARMFUL ? 'enough to injure' : 'too little to injure'}`]]} /></> : <p>It burns up about {Math.round(down!.gone)} km above the ground. {MATERIALS[part.of].label} melts at {count(MATERIALS[part.of].melts - 273)} °C.</p>}
      {to && <div className="go"><a className="run" href={to}>Follow it down</a></div>}
    </section>
    <p className="fine">Size and weight come from the model. What it is made of is a guess from how heavy it is for its size.</p>
  </>;
}

type Preset = [string, (o: SpaceObject[]) => Partial<Setup> & { id: number }];
const named = (o: SpaceObject[], start: string) => o.find((x) => x.name.startsWith(start) && canCrash(x))?.id ?? 0;
const PRESETS: Preset[] = [
  ['Iridium 33 and Cosmos 2251, 2009', () => ({ id: REAL })],
  ['Dead rocket stage into Hubble', () => ({ id: 20580, hitKg: 1400, kms: 12 })],
  ['A 1 kg fragment into a Starlink', (o) => ({ id: named(o, 'STARLINK'), hitKg: 1, kms: 14 })],
  ['A Starlink clips Landsat 9', (o) => ({ id: named(o, 'LANDSAT 9'), other: named(o, 'STARLINK'), hitKg: 575, kms: 14, overlap: 0.3 })],
  ['A spent Fregat rocket stage explodes', (o) => ({ id: named(o, 'FREGAT'), kg: 950, hitKg: 0 })],
  ['A bolt into a weather satellite', (o) => ({ id: named(o, 'NOAA 2'), hitKg: 0.05, kms: 14 })],
];

function NewCrash({ setup, objects, find }: { setup: Setup; objects: SpaceObject[]; find: (id: number) => SpaceObject | undefined }) {
  const targets = useMemo(() => objects.filter(canCrash), [objects]), start = setup.id === REAL ? { id: 20580, kg: 11110, hitKg: 10, kms: 12, seed: 1, overlap: 1, other: 0 } : setup;
  const [s, set] = useState<Setup>(start), [how, setHow] = useState<'loose' | 'other' | 'burst'>(!start.hitKg ? 'burst' : start.other ? 'other' : 'loose'), [copied, setCopied] = useState(''), o = find(s.id), second = how === 'other' ? find(s.other) : undefined;
  const orbit = useMemo(() => makeCrash({ ...s, hitKg: 1, other: second?.id ?? 0 }, find)?.a.orbit, [s.id, second, find]), ways = useMemo(() => (orbit && second ? meetings(orbit, second.inc) : []), [orbit, second]), fast = orbit ? Math.hypot(orbit[3], orbit[4], orbit[5]) : 7.5;
  const way = ways.length && Math.abs(ways[1].kms - s.kms) < Math.abs(ways[0].kms - s.kms) ? 1 : 0, kms = how === 'other' ? (ways[way]?.kms ?? s.kms) : Math.min(s.kms, 2 * fast), angle = Math.round((2 * Math.asin(Math.min(1, kms / (2 * fast))) * 180) / Math.PI);
  const hitKg = how === 'burst' ? 0 : s.hitKg || 10, next: Setup = { ...s, hitKg, kms, other: second?.id ?? 0, overlap: hitKg ? s.overlap : 1 }, missing = how === 'other' && !second, j = hitKg ? energy(s.kg, hitKg, kms) : 0, whole = j >= SHATTER, pieces = two(pieceCount(s.kg * next.overlap, hitKg * next.overlap, kms, 0.1));
  const run = (x: Setup) => { const to = link(x); if (location.hash === to) set(x); else location.hash = to; };
  const slide = (label: string, value: number, show: string, lo: number, hi: number, put: (n: number) => void, log = false) => <label>{label}<output>{show}</output><input type="range" min={log ? Math.log10(lo) : lo} max={log ? Math.log10(hi) : hi} step={log ? 0.01 : 1} value={log ? Math.log10(value) : value} aria-valuetext={show} onChange={(e) => put(log ? +(10 ** +e.target.value).toPrecision(3) : +e.target.value)} /></label>;
  return <form onSubmit={(e) => { e.preventDefault(); if (!missing) run(next); }}>
    <section><h3>Start from</h3><div className="presets">{PRESETS.map(([l, f]) => [l, f(objects)] as const).filter(([, p]) => p.id === REAL || (find(p.id) && p.other !== 0)).map(([l, p]) => <button type="button" key={l} onClick={() => { const t = find(p.id); run({ kg: t ? massOf(t) : 0, hitKg: 1, kms: 10, seed: 1, overlap: 1, other: 0, ...p }); }}>{l}</button>)}</div></section>
    <section><h3>Or build your own</h3>
      <Search id="targets" label="Pick a satellite or rocket body to break" hint="Pick what breaks" objects={targets} onPick={(i) => set({ ...s, id: targets[i].id, kg: massOf(targets[i]), other: targets[i].id === s.other ? 0 : s.other })} />
      <p className="target">Target: <b>{o?.name ?? 'none'}</b></p>{slide('Its mass', s.kg, weight(s.kg), 1, 20000, (kg) => set({ ...s, kg }), true)}
    </section>
    <section><h3>What happens to it</h3>
      <div className="speeds" role="group" aria-label="What happens to it">{([['loose', 'Debris hits it'], ['other', 'A satellite hits it'], ['burst', 'It explodes']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={how === k} onClick={() => setHow(k)}>{l}</button>)}</div>
      {how === 'other' && <><Search id="hitters" label="Pick the satellite or rocket body that hits it" hint="Pick what hits it" objects={targets} onPick={(i) => targets[i].id !== s.id && set({ ...s, other: targets[i].id, hitKg: massOf(targets[i]) })} /><p className="target">Hit by: <b>{second?.name ?? 'nothing picked yet'}</b></p></>}
      {how !== 'burst' && !missing && slide(how === 'other' ? 'Mass of what hits it' : 'Mass of the debris', hitKg, weight(hitKg), 0.01, how === 'other' ? 20000 : 5000, (kg) => set({ ...s, hitKg: kg }), true)}
      {how === 'loose' && slide('Angle between their paths', angle, `${angle}°${angle > 170 ? ', head-on' : ''}, ${kms.toFixed(1)} km/s`, 1, 180, (d) => set({ ...s, kms: 2 * fast * Math.sin((d * Math.PI) / 360) }))}
      {ways.length > 0 && <><div className="speeds kinds" role="group" aria-label="How they meet">{ways.map((w, i) => <button type="button" key={i} aria-pressed={way === i} onClick={() => set({ ...s, kms: w.kms })}>Heading {w.north ? 'north' : 'south'}, {w.kms.toFixed(1)} km/s</button>)}</div><p className="fine">Its real orbit sets the two ways it can cross. We move it to the target's height so they meet. In reality they may never come close.</p></>}
      {how !== 'burst' && !missing && slide('How squarely it hits', Math.round(s.overlap * 100), s.overlap > 0.97 ? 'full hit' : `${s.overlap < 0.4 ? 'glancing, ' : ''}${Math.round(s.overlap * 100)}%`, 5, 100, (p) => set({ ...s, overlap: p / 100 }))}
      <p className="fine">Masses are not in the public catalog. Well-known satellites start at published figures, others at a typical 500 kg, or 2,000 kg for rocket bodies.</p>
    </section>
    {missing ? <p className="verdict"><b>Pick what hits it</b> Search for any satellite or rocket body in low orbit.</p> : !hitKg ? <p className="verdict"><b>Blows apart</b> Expect about {pieces} pieces over 10 cm.</p> : <p className="verdict"><b>{!whole ? 'Leaves a hole' : next.overlap < 1 ? 'Destroys the parts that meet' : 'Breaks up completely'}</b> {two(j)} J for each gram of the heavier one. A complete breakup takes about {SHATTER}. Expect about {pieces} pieces over 10 cm.</p>}
    <div className="go"><button className="run" disabled={missing}>{how === 'burst' ? 'Run this explosion' : 'Run this crash'}</button><button type="button" disabled={missing} onClick={() => { navigator.clipboard.writeText(location.origin + location.pathname + link(next)).then(() => setCopied('Link copied'), () => setCopied(link(next))); }}>Copy link</button><span role="status">{copied}</span></div>
    <p className="fine">Space stations with people aboard can't be picked.</p>
  </form>;
}
