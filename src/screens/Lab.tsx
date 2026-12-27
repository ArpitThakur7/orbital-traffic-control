import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { SHATTER, crash2009, energy, pieceCount } from '../../shared/breakup.ts';
import { DAY, MU, YEAR } from '../../shared/decay.ts';
import { EARTH_KM, altitudes } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { REAL, atRisk, canCrash, link, makeCrash, massOf, readSetup, type Crash, type Setup } from '../lab.ts';
import { markOf } from '../scene/cloud.ts';
import { FIRST, Film, LAST, type Beat } from '../scene/film.ts';
import { calm } from '../theme.ts';
import { Bars } from '../ui/Bars.tsx';
import { useConjunctions, useDebris2009 } from '../ui/data.ts';
import { count } from '../ui/format.ts';
import { Gabbard, Lines, PARENTS, type Dots } from '../ui/LabCharts.tsx';
import { Search } from '../ui/Search.tsx';
import { TIMES, YEARS, type Sim } from '../workers/breakup.ts';

const LAP = 6000, STOPS: [number, string][] = [[0, 'Impact'], [1, '1 s'], [60, '1 min'], [LAP, '1 lap'], [DAY, '1 day'], [30 * DAY, '1 month'], [YEAR, '1 year'], [YEARS * YEAR, `${YEARS} years`]];
const FIGURES = 12.4; // where the first run brings the figures in: the cloud has just cleared the wreck

/** A length of time in the unit people would say it in. */
function span(t: number) {
  const a = Math.abs(t), say = (n: number, unit: string) => { const v = n < 10 ? +n.toFixed(1) : Math.round(n); return `${count(v)} ${unit}${v === 1 ? '' : 's'}`; };
  return a < 1 ? `${a * 1000 < 10 ? (a * 1000).toFixed(1) : Math.round(a * 1000)} ms` : a < 90 ? say(a, 'second') : a < 5400 ? say(a / 60, 'minute') : a < 2 * DAY ? say(a / 3600, 'hour') : a < 60 * DAY ? say(a / DAY, 'day') : a < 2 * YEAR ? say(a / (YEAR / 12), 'month') : say(a / YEAR, 'year');
}

function story({ a, b, kms, real }: Crash, sim: Sim, s: number, t: number) {
  if (s < -5) return real ? 'Iridium 33, a working phone satellite, 789 km above Siberia. 10 February 2009.' : `${a.name}, on the orbit it is flying today.`;
  if (s < 0) return real ? `Cosmos 2251, out of service, comes in at ${kms.toFixed(1)} km/s.` : `${b.name}, ${b.kg < 1 ? `${Math.round(b.kg * 1000)} g` : `${count(Math.round(b.kg))} kg`}, comes in at ${kms.toFixed(1)} km/s.`;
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
const Key = ({ crash, more }: { crash: Crash; more?: string }) => <p className="key">{[crash.a, crash.b].map((x, i) => <span key={i}><i style={{ background: PARENTS[i] }} />{x.name}</span>)}{more}</p>;

const narrow = matchMedia('(max-width: 1080px)'), onNarrow = (f: () => void) => { narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f); };

export default function Lab({ route, objects, find }: { route: string; objects: SpaceObject[]; find: (id: number) => SpaceObject | undefined }) {
  const setup = useMemo(() => readSetup(route.split('/'), find), [route, find]), crash = useMemo(() => makeCrash(setup, find), [setup, find]);
  const [sim, setSim] = useState<Sim | null>(null), [ready, setReady] = useState(false), [error, setError] = useState(''), [playing, setPlaying] = useState(false), [beat, setBeat] = useState({ s: FIRST, t: 0 }), [open, setOpen] = useState(false), [tab, setTab] = useState<'after' | 'real' | 'new'>('after');
  const stacked = useSyncExternalStore(onNarrow, () => narrow.matches); // on small screens the figures sit under the film
  const box = useRef<HTMLDivElement>(null), film = useRef<Film | null>(null), slider = useRef<HTMLInputElement>(null), clock = useRef<HTMLElement>(null), pace = useRef<HTMLElement>(null), left = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null);

  useEffect(() => {
    setSim(null); setReady(false); setError('');
    if (!crash) return;
    const w = new Worker(new URL('../workers/breakup.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Sim>) => { setSim(e.data); w.terminate(); };
    w.onerror = () => setError('The breakup could not be worked out. Try different numbers, or reload the page.');
    w.postMessage(crash);
    return () => w.terminate();
  }, [crash]);

  useEffect(() => {
    if (!sim || !crash) return;
    let shown = 0, was = FIRST, dead = false;
    const ends = sorted(sim, null), onBeat = (b: Beat) => {
      if (slider.current && document.activeElement !== slider.current) slider.current.value = String(b.s);
      const now = performance.now();
      if (was < FIGURES && b.s >= FIGURES && b.rate > 0) setOpen(true);
      was = b.s;
      if (now - shown < 120) return;
      shown = now;
      if (clock.current) clock.current.textContent = b.s < 0 ? `${span(b.t)} before impact` : b.s < 0.05 ? 'Impact' : `${span(b.t)} after impact`;
      if (pace.current) pace.current.textContent = !b.rate ? '' : b.rate < 0.7 ? `Slowed ${count(+(1 / b.rate).toPrecision(2))} times` : b.rate < 1.5 ? 'Real time' : `${span(b.rate)} every second`;
      if (left.current) left.current.textContent = count(b.t < 0 ? 0 : upAt(ends, b.t));
      setPlaying(!!film.current?.playing); setBeat({ s: b.s, t: b.t });
    };
    try {
      const f = (film.current = new Film(box.current!, crash, sim, onBeat)), still = calm();
      setOpen(still);
      f.start().then(() => { if (dead) return; if (still) f.seek(markOf(3 * DAY)); setReady(true); }, () => { if (!dead) setError('The pictures of the Earth did not load. Check your connection, then reload the page.'); });
      return () => { dead = true; f.dispose(); film.current = null; };
    } catch { box.current!.replaceChildren(); setOpen(true); setReady(true); setError('This browser could not start 3D graphics. The figures still work.'); }
  }, [sim, crash]);
  useEffect(() => { // keep the Earth centred in whatever the panel leaves free
    const f = film.current, p = panel.current; if (!f || !p) return;
    f.covered = open && getComputedStyle(p).position === 'absolute' ? p.offsetWidth : 0;
  }, [open, sim, ready]);

  const seek = useCallback((s: number) => film.current?.seek(s), []), play = () => { const f = film.current; if (!f) return; f.play(!f.playing); setPlaying(f.playing); };
  if (!crash) return <p className="page empty">That satellite's orbit can't be worked out right now. <a href="#lab/2009">Watch the 2009 collision</a></p>;
  const tabs = ([['after', 'Aftermath'], ['real', 'Real debris'], ['new', 'New crash']] as const).filter(([k]) => k !== 'real' || crash.real), showing = tab === 'real' && !crash.real ? 'after' : tab;
  return (
    <div className="lab" data-open={open || undefined} data-cinema={(!open && playing) || undefined}>
      <div className="stage" ref={box} role="img" aria-label={`Film of ${crash.b.name} hitting ${crash.a.name}, and where the pieces go over ${YEARS} years.`} />
      <div className="curtain" data-up={ready || undefined} role="status">{!ready && !error && (sim ? 'Loading the Earth' : 'Working out where every piece goes')}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption">
        <strong ref={clock} /><span ref={pace} />
        <p aria-live="polite">{sim && ready && story(crash, sim, beat.s, beat.t)}</p>
      </div>
      <aside className="figures" ref={panel} aria-label="Figures" inert={!open && !stacked}>
        <div className="speeds" role="group" aria-label="Which figures">{tabs.map(([k, l]) => <button key={k} aria-pressed={showing === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        {sim && showing === 'after' && <Aftermath {...{ sim, crash, objects }} t={beat.t} left={left} />}
        {sim && showing === 'real' && <Reality {...{ sim, crash, objects }} />}
        {showing === 'new' && <NewCrash key={route} {...{ setup, objects, find }} />}
      </aside>
      <div className="playback">
        <button onClick={play} disabled={!ready}>{playing ? 'Pause' : beat.s >= LAST - 0.01 ? 'Replay' : 'Play'}</button>
        <div className="track">
          <input ref={slider} type="range" min={FIRST} max={LAST} step={0.001} defaultValue={FIRST} aria-label="Move through time" onChange={(e) => { seek(+e.target.value); setPlaying(false); }} onPointerUp={(e) => e.currentTarget.blur()} />
          <div className="stops">{STOPS.map(([t, l]) => <button key={l} style={{ left: `${((markOf(t) - FIRST) / (LAST - FIRST)) * 100}%` }} onClick={() => { seek(t === 0 ? 1.2 : markOf(t)); setPlaying(false); }}>{l}</button>)}</div>
        </div>
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide figures' : 'Show figures'}</button>
      </div>
    </div>
  );
}

function Aftermath({ sim, crash, objects, t, left }: { sim: Sim; crash: Crash; objects: SpaceObject[]; t: number; left: RefObject<HTMLElement | null> }) {
  const file = useConjunctions(), risk = useMemo(() => atRisk(sim, objects), [sim, objects]);
  const lines = useMemo(() => ([0, 1] as const).map((k) => { const ends = sorted(sim, k); return { name: [crash.a, crash.b][k].name, color: PARENTS[k], points: Array.from({ length: YEARS + 1 }, (_, y) => [y, upAt(ends, Math.max(1, y * YEAR))] as [number, number]) }; }).filter((l) => l.points[0][1] > 0), [sim, crash]);
  const most = nice(Math.max(...lines.map((l) => l.points[0][1]), 1)), frame = useMemo(() => frameOf(sim), [sim]), step = Math.floor(Math.max(0, t) < DAY ? 0 : markOf(t) * 6), dots = useMemo(() => dotsAt(sim, Math.max(0, t)), [sim, step]);
  const total = risk.reduce((n, r) => n + r.passes, 0), today = file && file !== 'missing' ? file.totals.listed : 0;
  return <>
    <p className="big"><strong ref={left}>{count(t < 0 ? 0 : dots.n)}</strong> pieces over 10 cm in orbit</p>
    <p className="fine">Radar can follow these. The formula also gives about {count(+sim.over1.toPrecision(2))} pieces over 1 cm, which it mostly can't.{!sim.whole && ' The satellite itself stays in one piece.'}</p>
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
  <li>Dots are far larger than real pieces, which would be invisible from here.</li>
  <li>Earth by day and night, clouds and the Milky Way: NASA. Clouds are from 20 March 2026. Stars: Yale Bright Star Catalogue. Orbits: CelesTrak.</li>
</ul></details>;

const PRESETS: [string, (o: SpaceObject[]) => Partial<Setup> & { id: number }][] = [
  ['Iridium 33 and Cosmos 2251, 2009', () => ({ id: REAL })],
  ['Dead rocket stage into Hubble', () => ({ id: 20580, hitKg: 1400, kms: 12 })],
  ['A 1 kg fragment into a Starlink', (o) => ({ id: o.find((x) => x.name.startsWith('STARLINK') && canCrash(x))?.id ?? REAL, hitKg: 1, kms: 14 })],
  ['A bolt into a weather satellite', (o) => ({ id: o.find((x) => x.name.startsWith('NOAA 2') && canCrash(x))?.id ?? REAL, hitKg: 0.05, kms: 14 })],
];

function NewCrash({ setup, objects, find }: { setup: Setup; objects: SpaceObject[]; find: (id: number) => SpaceObject | undefined }) {
  const targets = useMemo(() => objects.filter(canCrash), [objects]), start = setup.id === REAL ? { id: 20580, kg: 11110, hitKg: 10, kms: 12, seed: 1 } : setup;
  const [s, set] = useState<Setup>(start), [copied, setCopied] = useState(''), o = find(s.id), j = energy(s.kg, s.hitKg, s.kms), whole = j >= SHATTER;
  const run = (x: Setup) => { const to = link(x); if (location.hash === to) set(x); else location.hash = to; };
  const scale = (label: string, k: 'kg' | 'hitKg' | 'kms', lo: number, hi: number, unit: string) => { const log = k !== 'kms', v = s[k]; return (
    <label>{label}<output>{v < 1 ? `${Math.round(v * 1000)} g` : `${count(v < 20 ? +v.toFixed(1) : Math.round(v))} ${unit}`}</output>
      <input type="range" min={log ? Math.log10(lo) : lo} max={log ? Math.log10(hi) : hi} step={log ? 0.01 : 0.1} value={log ? Math.log10(v) : v} aria-valuetext={`${v} ${unit}`} onChange={(e) => set({ ...s, [k]: log ? +(10 ** +e.target.value).toPrecision(3) : +e.target.value })} /></label>); };
  return <form onSubmit={(e) => { e.preventDefault(); run(s); }}>
    <section><h3>Start from</h3><div className="presets">{PRESETS.map(([l, f]) => <button type="button" key={l} onClick={() => { const p = f(objects), t = find(p.id); run({ kg: t ? massOf(t) : 0, hitKg: 1, kms: 10, seed: 1, ...p }); }}>{l}</button>)}</div></section>
    <section><h3>Or build your own</h3>
      <Search id="targets" label="Pick a satellite or rocket body to be hit" hint="Pick what gets hit" objects={targets} onPick={(i) => set({ ...s, id: targets[i].id, kg: massOf(targets[i]) })} />
      <p className="target">Target: <b>{o?.name ?? 'none'}</b></p>
      {scale('Its mass', 'kg', 1, 20000, 'kg')}{scale('What hits it', 'hitKg', 0.01, 5000, 'kg')}{scale('Closing speed', 'kms', 1, 15, 'km/s')}
      <p className="fine">Masses are not in the public catalog. Well-known satellites start at published figures, others at a typical 500 kg, or 2,000 kg for rocket bodies.</p>
    </section>
    <p className="verdict"><b>{whole ? 'Breaks up completely' : 'Leaves a hole'}</b> {count(+j.toPrecision(2))} J for each gram of satellite. A complete breakup takes about {SHATTER}. Expect about {count(+pieceCount(s.kg, s.hitKg, s.kms, 0.1).toPrecision(2))} pieces over 10 cm.</p>
    <div className="go"><button className="run">Run this crash</button><button type="button" onClick={() => { navigator.clipboard.writeText(location.origin + location.pathname + link(s)).then(() => setCopied('Link copied'), () => setCopied(link(s))); }}>Copy link</button><span role="status">{copied}</span></div>
    <p className="fine">Space stations with people aboard can't be picked.</p>
  </form>;
}
