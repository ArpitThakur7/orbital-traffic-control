import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HARMFUL, MATERIALS, apart, type Fall } from '../../shared/entry.ts';
import { EVENTS, KINDS, every, massOfRock, strike } from '../../shared/impact.ts';
import { band, within, type Grid } from '../../shared/people.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { FOUND, STAGE, countriesIn, harm, harmAnywhere, link, makeScene, readSetup, type Scene, type Setup } from '../impact.ts';
import { canCrash, massOf } from '../lab.ts';
import { Drop, HARM, type Beat } from '../scene/fall.ts';
import { calm } from '../theme.ts';
import { about, count, far, latLon, odds, span, two, weight } from '../ui/format.ts';
import { GroundMap, PeopleKey } from '../ui/GroundMap.tsx';
import { narrow, onNarrow } from '../ui/hooks.ts';
import { countryAt, usePeople } from '../ui/places.ts';
import { Rows } from '../ui/Rows.tsx';
import { Search } from '../ui/Search.tsx';

type Rocky = Extract<Scene, { kind: 'rock' }>; type Falling = Extract<Scene, { kind: 'fall' }>; type Find = (id: number) => SpaceObject | undefined;
const bang = (mt: number) => (mt < 0.001 ? `${two(mt * 1e6)} tons` : mt < 1 ? `${two(mt * 1000)} kilotons` : mt < 1e6 ? `${two(mt)} megatons` : `${two(mt / 1e6)} million megatons`), size = (m: number) => (m < 1000 ? `${two(m)} m` : `${two(m / 1000)} km`);
const list = (names: string[]) => (names.length > 5 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);

function story(s: Scene, b: Beat, place: string) {
  if (s.kind === 'rock') {
    const { hit, rock } = s;
    if (b.act === 'space') return `A rock ${size(rock.wide)} across, ${weight(hit.kg)}, coming in at ${rock.kms} km/s.`;
    if (b.act === 'air') return 'The air in front of it cannot get out of the way. It is squeezed until it glows.';
    if (b.act === 'cracks') return hit.cracks ? `The pressure is now more than the rock can take. It cracks ${Math.round(hit.cracks)} km up and spreads out.` : 'It is too big for the air to slow down or break.';
    if (b.act === 'hit') return hit.burst ? `It bursts ${hit.burst.toFixed(hit.burst < 10 ? 1 : 0)} km above ${place}, with the energy of ${bang(hit.mt)} of TNT.` : `It hits ${place} at ${hit.hits.toFixed(1)} km/s, with the energy of ${bang(hit.blastMt)} of TNT.`;
    if (b.act === 'blast') return b.wave ? 'The blast travels outward at about the speed of sound.' : 'The blast spreads from the burst. It has not touched the ground yet.';
    if (b.act === 'pit') return `The hole is ${far(hit.crater)} wide and ${far(hit.depth)} deep.`;
    return 'Each ring shows how far one kind of damage reaches.';
  }
  const landed = s.entry.parts.filter((p) => p.kg > 0);
  if (s.piece && !landed.length && b.T > 10) return `It has melted away, ${Math.round(s.entry.parts[0].gone)} km up. Nothing reaches the ground.`;
  if (b.act === 'high') return `${s.name}, ${weight(s.body.kg)}. The air here is thin, but it is starting to drag.`;
  if (b.act === 'glow') return s.piece ? 'The air is getting thicker, and it starts to glow.' : 'The air is getting thicker. Thin panels bend and tear off first.';
  if (b.act === 'break') return s.piece ? 'It tumbles and glows.' : 'About 78 km up, the frame gives way and everything inside spills out.';
  if (b.act === 'burn') return s.piece ? 'It is melting from the outside in.' : 'Aluminium melts and is gone. Titanium, steel and glass can hold out.';
  if (b.act === 'dark') return landed.length ? 'Slowed by the air, the glow stops. What is left falls straight down for several minutes.' : 'Nothing is left to fall.';
  return landed.length ? s.piece ? 'This is where it comes down.' : 'Every marker is where a part comes down. Pick one to look closer.' : 'Nothing reached the ground.';
}

export default function Impact({ route, objects, find }: { route: string; objects: SpaceObject[]; find: Find }) {
  const setup = useMemo(() => readSetup(route.split('/'), find), [route, find]), scene = useMemo(() => makeScene(setup, find), [setup, find]), grid = usePeople(), people = grid === 'missing' ? null : grid, place = useMemo(() => countryAt(scene.lat, scene.lon) ?? (scene.kind === 'rock' && !scene.hit.sea ? 'the ground' : 'the sea'), [scene]);
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [playing, setPlaying] = useState(false), [beat, setBeat] = useState<Beat>({ T: 0, t: -1, km: 0, kms: 0, wave: 0, act: scene.kind === 'rock' ? 'space' : 'high' }), [open, setOpen] = useState(false), [tab, setTab] = useState<'now' | 'new'>('now'), [picked, setPicked] = useState(-1), [film, setFilm] = useState<Drop | null>(null);
  const stacked = useSyncExternalStore(onNarrow, () => narrow.matches), box = useRef<HTMLDivElement>(null), slider = useRef<HTMLInputElement>(null), clock = useRef<HTMLElement>(null), pace = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null);

  useEffect(() => {
    let shown = 0, was = 0, dead = false; setReady(false); setError(''); setPicked(-1); setTab('now');
    const rocky = scene.kind === 'rock', onBeat = (b: Beat) => {
      if (slider.current && document.activeElement !== slider.current) slider.current.value = String(b.T);
      const now = performance.now(), end = f?.length ?? 1e9; if (was < end - 1.5 && b.T >= end - 1.5 && f?.playing) setOpen(true); was = b.T;
      if (now - shown < 120) return; shown = now;
      if (clock.current) clock.current.textContent = rocky ? (b.t < 0 ? `${span(b.t)} to go` : `${span(b.t)} after ${scene.hit.burst ? 'the burst' : 'impact'}`) : b.act === 'map' ? 'On the ground' : `${far(b.km)} up`;
      if (pace.current) pace.current.textContent = rocky ? (b.t < 0 ? `${far(b.km)} up, ${b.kms.toFixed(1)} km/s` : b.wave ? `Blast wave at ${far(b.wave)}` : '') : b.act === 'map' ? '' : `${b.kms < 1 ? `${Math.round(b.kms * 1000)} m/s` : `${b.kms.toFixed(1)} km/s`}${scene.kind === 'fall' && scene.entry.parts.length > 1 ? `, ${span(b.t)} ${b.t < 0 ? 'before' : 'after'} it breaks up` : ''}`;
      setPlaying(!!f?.playing); setBeat(b);
    };
    let f: Drop | null = null;
    try {
      f = new Drop(box.current!, scene, onBeat, setPicked); const g = f, still = calm(); setFilm(g); setOpen(still);
      g.start().then(() => { if (dead) return; if (still) g.seek(g.length); setReady(true); }, () => { if (!dead) setError('The pictures of the Earth did not load. Check your connection, then reload the page.'); });
      return () => { dead = true; g.dispose(); setFilm(null); };
    } catch (e) { console.error(e); box.current!.replaceChildren(); setOpen(true); setReady(true); setError('This browser could not start 3D graphics. The figures still work.'); }
  }, [scene]);
  useEffect(() => { const p = panel.current; if (film && p) film.covered = open && getComputedStyle(p).position === 'absolute' ? p.offsetWidth : 0; }, [open, film, ready]);
  useEffect(() => { if (picked < 0 || scene.kind !== 'fall') return; setTab('now'); setOpen(true); const p = scene.entry.parts[picked]; if (p.kg > 0) film?.visit(p.lat, p.lon); requestAnimationFrame(() => panel.current?.querySelector(`[data-part='${picked}']`)?.scrollIntoView({ block: 'nearest' })); }, [picked]);

  const play = () => { if (!film) return; setPicked(-1); film.play(!film.playing); setPlaying(film.playing); }, seek = (T: number) => { film?.seek(T); setPicked(-1); setPlaying(false); }, long = film?.length ?? 33;
  return (
    <div className="lab impact" data-open={open || undefined} data-cinema={(!open && playing) || undefined}>
      <div className="stage" ref={box} role="img" aria-label={scene.kind === 'rock' ? `Film of an asteroid ${size(scene.rock.wide)} across hitting ${place}, and how far the damage reaches.` : `Film of ${scene.name} falling to Earth, and where its parts land.`} />
      <div className="curtain" data-up={ready || undefined} role="status">{!ready && !error && 'Loading the Earth'}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption"><strong ref={clock} /><span ref={pace} /><p aria-live="polite">{ready && story(scene, beat, place)}</p></div>
      <aside className="figures" ref={panel} aria-label="Figures" inert={!open && !stacked}>
        <div className="speeds" role="group" aria-label="Which figures">{([['now', scene.kind === 'rock' ? 'Damage' : 'What lands'], ['new', 'New impact']] as const).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        {grid === 'missing' && <p role="alert">The population map did not load, so people under the impact can't be counted. Reload the page to try again.</p>}
        {tab === 'new' ? <NewImpact key={route} {...{ setup, scene, objects, find, people }} /> : scene.kind === 'rock' ? <Damage {...{ scene, setup, people }} /> : <Landing {...{ scene, setup, people, picked, setPicked }} />}
      </aside>
      <div className="playback">
        <button onClick={play} disabled={!ready || !film}>{playing ? 'Pause' : beat.T >= long - 0.01 ? 'Replay' : 'Play'}</button>
        <div className="track">
          <input ref={slider} type="range" min={0} max={long} step={0.01} defaultValue={0} aria-label="Move through time" onChange={(e) => seek(+e.target.value)} onPointerUp={(e) => e.currentTarget.blur()} />
          <div className="stops">{film?.stops.map(([T, l]) => <button key={l} style={{ left: `${(T / long) * 100}%` }} onClick={() => seek(T)}>{l}</button>)}</div>
        </div>
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide figures' : 'Show figures'}</button>
      </div>
    </div>
  );
}


function Damage({ scene, setup, people }: { scene: Rocky; setup: Setup; people: Grid | null }) {
  const { hit, zones, lat, lon } = scene, known = setup.kind === 'rock' ? setup.known : undefined, under = useMemo(() => people && zones.map((z) => within(people, lat, lon, [z.km])[0]), [people, scene]), lands = useMemo(() => countriesIn(scene), [scene]), years = every(hit.mt);
  const rings = useMemo(() => zones.map((z) => ({ lat, lon, km: z.km, color: HARM[z.key] })), [scene]), widest = zones.at(-1)?.km ?? 50;
  return <>
    <p className="big"><strong>{bang(hit.mt)}</strong> of TNT</p>
    <p className="fine">{two(hit.mt / 0.015)} times the Hiroshima bomb. {known && `${known.name}, ${known.when}. ${known.fact}`}</p>
    <section><h3>How far the damage reaches</h3>
      <table><thead><tr><th>Damage</th><th>Out to</th><th>People inside</th></tr></thead><tbody>{zones.map((z, i) => <tr key={z.key}><td><i className="dot" style={{ background: HARM[z.key] }} />{z.label}<small className="what">{z.what}</small></td><td>{far(z.km)}</td><td>{under ? about(under[i]) : ''}</td></tr>)}</tbody></table>
      <p className="fine">People who live there today, not a count of deaths. Warning, shelter and buildings change that a lot.</p></section>
    {people && <section><h3>Where it is</h3><GroundMap grid={people} lat={lat} lon={lon} half={widest > 3000 ? 90 : Math.max(0.6, (widest / 111) * 1.25)} rings={rings} label={`Map of people around ${latLon(lat, lon)}, with a ring for each kind of damage.`} /><PeopleKey />{lands.length > 0 && <p className="fine">{lands.length > 1 ? 'Countries' : 'Country'} touched: {list(lands)}.</p>}</section>}
    <section><h3>The impact</h3><Rows rows={[['Asteroid', `${size(scene.rock.wide)} wide, ${weight(hit.kg)}`], ['Starts to break up', hit.cracks > 0 && `${hit.cracks.toFixed(0)} km up`], ['Bursts', hit.burst > 0 && `${hit.burst.toFixed(1)} km up`], [hit.sea ? 'Hole in the sea' : 'Crater', hit.crater > 0 && `${far(hit.crater)} wide, ${far(hit.depth)} deep`], ['Shakes the ground like', hit.quake > 3 && `a magnitude ${hit.quake.toFixed(1)} earthquake`], ['Something this strong hits Earth', years < 1 ? 'more than once a year' : `about every ${two(years)} years`]]} /></section>
    {hit.mt > 1e4 && <p className="notice-line">At this size the harm would be worldwide: dust and soot block sunlight for months or years. The rings above leave that out.</p>}
    {hit.sea && <p className="notice-line">It lands in the sea. This model does not work out the waves it would raise, which could be the main danger on nearby coasts.</p>}
    <details><summary>How this works, and what is real</summary><ul className="limits">
      <li>Energy, break-up, burst height, crater and blast come from the equations of Collins, Melosh and Marcus (2005), behind the Earth Impact Effects Program.</li>
      <li>Checked against real events: Chelyabinsk bursts at 31 km here (really about 30). Tunguska flattens about 1,800 sq km of trees (really about 2,150). Meteor Crater comes out 1.6 km wide (really 1.2), Chicxulub 145 km (really about 180).</li>
      <li>We underrate the far edge of Chelyabinsk's blast, about 3 times too weak at 40 km. For the very largest impacts, the paper says its blast figures are 2 to 5 times too high.</li>
      <li>The blast has to cross flat, open ground here. Hills, cities and weather change it.</li>
      <li>The rock's shape, the clouds of smoke, and the Sun's place are drawn for the eye. Sizes, times and distances follow the equations.</li>
      <li>People: GHS-POP 2025, European Commission JRC. Ground pictures: NASA Blue Marble and Landsat, loaded from NASA for the place you choose. Borders are simplified.</li>
    </ul></details>
  </>;
}

function Landing({ scene, setup, people, picked, setPicked }: { scene: Falling; setup: Setup; people: Grid | null; picked: number; setPicked: (i: number) => void }) {
  const { entry, body, tilt } = scene, real = setup.kind === 'craft' && setup.id === STAGE, rows = useMemo(() => entry.parts.map((p, i) => ({ p, i })).sort((a, b) => b.p.kg * b.p.part.count - a.p.kg * a.p.part.count), [entry]), down = rows.filter(({ p }) => p.kg > 0), kg = down.reduce((n, { p }) => n + p.kg * p.part.count, 0), pieces = down.reduce((n, { p }) => n + p.part.count, 0);
  const lands = useMemo(() => countriesIn(scene), [scene]), wide = useMemo(() => Math.max(0, ...down.flatMap((a) => down.map((b) => apart(a.p, b.p)))), [down]), risk = useMemo(() => people && { here: harm(entry, people), all: band(people, tilt) }, [people, entry, tilt]), any = risk ? harmAnywhere(entry, risk.all.crowd) : 0, dots = useMemo(() => down.map(({ p, i }) => ({ lat: p.lat, lon: p.lon, kg: p.kg, on: i === picked })), [down, picked]), single = setup.kind === 'piece', gone = entry.parts[0].gone;
  return <>
    {kg > 0 ? <p className="big"><strong>{weight(kg)}</strong> of {weight(body.kg)} reaches the ground</p> : <p className="big"><strong>Burns up</strong> {single && gone > 0 && `${Math.round(gone)} km above the ground`}</p>}
    <p className="fine">{scene.name}. {kg > 0 && `${count(pieces)} ${pieces === 1 ? 'piece' : 'pieces'}${wide > 1 ? `, along a strip ${count(Math.round(wide))} km long` : ''}.`}{lands.length > 0 && ` Over ${list(lands)}.`}</p>
    {kg > 0 && risk && <section><h3>Chance that someone is hurt</h3>
      <Rows rows={[['If it lands here', odds(risk.here)], [single ? 'Anywhere under its orbit' : 'If nobody steers it', odds(any)], ["NASA's limit", '1 in 10,000']]} />
      <p className="fine">Counts parts that land with {HARMFUL} joules or more, the point where NASA expects an injury. {single ? 'A piece of debris has no engine, so nobody can choose where it falls.' : any > 1e-4 ? 'Left to fall by itself, it would break that limit, so it should be steered into an empty ocean.' : 'Left to fall by itself, it stays inside that limit.'}</p></section>}
    <section><h3>{single ? 'The piece' : 'Every part'}</h3>
      <div className="parts">{rows.map(({ p, i }) => <Piece key={i} {...{ p, i }} on={picked === i} toggle={() => setPicked(picked === i ? -1 : i)} people={people} />)}</div>
      {!real && !single && <p className="fine">The parts list is typical for its kind and mass. The real one is not public.</p>}</section>
    {people && kg > 0 && <section><h3>Where they land</h3><GroundMap grid={people} lat={scene.lat} lon={scene.lon} half={Math.max(1.2, (wide / 111) * 0.75)} dots={dots} label={`Map of people around the landing strip, with ${dots.length} landing points.`} /><PeopleKey /></section>}
    {real && <section><h3>Model against what was found</h3><table><thead><tr><th>Part</th><th>Found</th><th>We miss by</th></tr></thead><tbody>{entry.parts.map((p) => { const f = FOUND[p.part.name]; return f && <tr key={p.part.name}><td>{p.part.name}</td><td>{f[2]}</td><td>{far(apart(p, { lat: f[0], lon: f[1] }))}</td></tr>; })}</tbody></table>
      <p className="fine">On 22 January 1997 this stage broke up over the central US. The light cloth brushed Lottie Williams on the shoulder in Tulsa, Oklahoma. Nobody was hurt. We start from its measured break-up point and leave out the wind.</p></section>}
    {people && risk && <section><h3>Where it could land</h3><GroundMap grid={people} top={risk.all.top} dots={kg > 0 ? [{ lat: scene.lat, lon: scene.lon }] : []} label={`World map of people. This object could come down anywhere between ${Math.round(risk.all.top)} degrees north and south.`} />
      <p className="fine">Its orbit passes over everything between {Math.round(risk.all.top)}° north and south, home to {about(risk.all.people)} people. Until its last hours, nobody can say where in that band it will fall. The spot in the film is one you choose, not a forecast.</p></section>}
    <details><summary>How this works, and what is real</summary><ul className="limits">
      <li>Each part is flown on its own through the air, slowing, heating and melting, until it lands or is gone. Break-up at 78 km is the usual rule for satellites.</li>
      <li>Wind is left out. It can carry light parts tens of kilometres.</li>
      <li>Tested on the 1997 rocket stage: from its measured break-up point, four recovered parts land 44 to 205 km from where they were found, on a strip over 700 km long.</li>
      <li>Chances use where people live, and treat everyone as standing outside. Being indoors helps.</li>
      <li>In the film, copies of a part drift apart for the eye, and the Sun is placed to show the ground.</li>
      <li>People: GHS-POP 2025, European Commission JRC. Ground pictures: NASA Blue Marble and Landsat, loaded from NASA for the place you choose.</li>
    </ul></details>
  </>;
}

/** One part, opened to show how it fared. */
function Piece({ p, i, on, toggle, people }: { p: Fall; i: number; on: boolean; toggle: () => void; people: Grid | null }) {
  const m = MATERIALS[p.part.of], landed = p.kg > 0;
  return <div data-part={i} data-on={on || undefined}><button aria-expanded={on} onClick={toggle}><span>{p.part.count > 1 && `${count(p.part.count)} × `}{p.part.name}</span><span>{landed ? weight(p.kg) : 'burns up'}</span></button>
    {on && <Rows rows={[['Made of', `${m.label.toLowerCase()} (melts at ${count(m.melts - 273)} °C)`], ['Started as', `${weight(p.part.kg)}, ${two(p.part.long)} m long`], ['Hottest', `${two(p.hottest - 273)} °C`], ['Gone', !landed && `${Math.round(p.gone)} km up`], ['Lands at', landed && `${count(Math.round(p.speed * 3.6))} km/h`], ['Hits with', landed && `${two(p.joules)} joules, ${p.joules >= HARMFUL ? 'enough to injure' : 'too little to injure'}`], ['Falls for', landed && span(p.seconds)], ['Comes down in', landed && `${countryAt(p.lat, p.lon) ?? 'the sea'}, ${latLon(p.lat, p.lon)}`], ['People within 10 km', landed && !!people && about(within(people, p.lat, p.lon, [10])[0])]]} />}</div>;
}

const rock = (wide: number, density: number, kms: number, angle: number, lat: number, lon: number, heading = 90): Setup => ({ kind: 'rock', rock: { wide, density, kms, angle }, lat, lon, heading });

function NewImpact({ setup, scene, objects, find, people }: { setup: Setup; scene: Scene; objects: SpaceObject[]; find: Find; people: Grid | null }) {
  const targets = useMemo(() => objects.filter(canCrash), [objects]), dead = targets.find((o) => /^(SL-16|CZ-).*R\/B/.test(o.name)) ?? targets.find((o) => o.type === 'R/B');
  const [what, setWhat] = useState<'rock' | 'craft'>(setup.kind === 'craft' && setup.id !== STAGE ? 'craft' : 'rock'), [r, setR] = useState(scene.kind === 'rock' ? { ...scene.rock, heading: scene.heading } : { wide: 100, density: 3000, kms: 20, angle: 45, heading: 90 }), [c, setC] = useState(setup.kind === 'craft' && setup.id !== STAGE ? { id: setup.id, kg: setup.kg } : { id: 20580, kg: 11110 }), [at, setAt] = useState({ lat: +setup.lat.toFixed(2), lon: +setup.lon.toFixed(2) }), [copied, setCopied] = useState('');
  const next: Setup = what === 'rock' ? { kind: 'rock', rock: { wide: r.wide, density: r.density, kms: r.kms, angle: r.angle }, heading: r.heading, ...at } : { kind: 'craft', ...c, ...at }, o = find(c.id), top = o ? Math.min(o.inc, 180 - o.inc) : 90, run = (s: Setup) => { location.hash = link(s); }, hit = strike(r, !countryAt(at.lat, at.lon)), over = countryAt(at.lat, at.lon) ?? 'the sea', spot = useMemo(() => [{ ...at, on: true }], [at]);
  const presets: [string, Setup][] = [...EVENTS.map((k): [string, Setup] => [`${k.name}, ${k.when}`, { kind: 'rock', rock: k.rock, lat: k.lat, lon: k.lon, heading: k.heading, known: k }]), ['An asteroid the size of Apophis, in the Sahara', rock(340, 3000, 12.6, 45, 23, 12)], ['The rocket stage that fell on the US, 1997', { kind: 'craft', id: STAGE, kg: 920, lat: 39.689, lon: -95.65 }], ...(find(20580) ? [['Hubble, if nobody steers it', { kind: 'craft', id: 20580, kg: 11110, lat: 26, lon: 78 }] as [string, Setup]] : []), ...(dead ? [[`A dead rocket body: ${dead.name}`, { kind: 'craft', id: dead.id, kg: massOf(dead), lat: 35, lon: 105 }] as [string, Setup]] : [])];
  const slide = (label: string, value: number, show: string, lo: number, hi: number, set: (n: number) => void, log = false, step = 1) => <label>{label}<output>{show}</output><input type="range" min={log ? Math.log10(lo) : lo} max={log ? Math.log10(hi) : hi} step={log ? 0.01 : step} value={log ? Math.log10(value) : value} aria-valuetext={show} onChange={(e) => set(log ? +(10 ** +e.target.value).toPrecision(2) : +e.target.value)} /></label>;
  const degrees = (label: string, k: 'lat' | 'lon', most: number) => <label>{label}<input type="number" min={-most} max={most} step="any" value={Number.isFinite(at[k]) ? at[k] : ''} required onChange={(e) => setAt({ ...at, [k]: e.target.valueAsNumber })} /></label>;
  return <form onSubmit={(e) => { e.preventDefault(); run(next); }}>
    <section><h3>Start from</h3><div className="presets">{presets.map(([l, s]) => <button type="button" key={l} onClick={() => run(s)}>{l}</button>)}</div></section>
    <section><h3>Or build your own</h3>
      <div className="speeds" role="group" aria-label="What falls">{([['rock', 'An asteroid'], ['craft', 'A satellite or rocket']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={what === k} onClick={() => setWhat(k)}>{l}</button>)}</div>
      {what === 'rock' ? <>
        <div className="speeds kinds" role="group" aria-label="What it is made of">{KINDS.map(([l, d]) => <button type="button" key={d} aria-pressed={Math.abs(r.density - d) === Math.min(...KINDS.map((k) => Math.abs(r.density - k[1])))} onClick={() => setR({ ...r, density: d })}>{l.split(',')[0]}</button>)}</div>
        {slide('How wide', r.wide, size(r.wide), 5, 20000, (wide) => setR({ ...r, wide }), true)}{slide('Speed', r.kms, `${r.kms} km/s`, 11.2, 72, (kms) => setR({ ...r, kms }), false, 0.1)}{slide('Angle', r.angle, `${r.angle}° above level`, 10, 90, (angle) => setR({ ...r, angle }))}{slide('Flies toward', r.heading, `${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(r.heading / 45) % 8]}`, 0, 359, (heading) => setR({ ...r, heading }))}
      </> : <>
        <Search id="falling" label="Pick a satellite or rocket body to fall" hint="Pick what falls" objects={targets} onPick={(i) => setC({ id: targets[i].id, kg: massOf(targets[i]) })} />
        <p className="target">Falling: <b>{o?.name ?? 'none'}</b></p>{slide('Its mass', c.kg, weight(c.kg), 1, 30000, (kg) => setC({ ...c, kg }), true)}
      </>}</section>
    <section><h3>Where</h3><p className="fine">Click the map, or type a place. Now: {over}.</p>
      {people && <GroundMap grid={people} dots={spot} top={what === 'craft' && top < 89 ? top : undefined} onPick={(lat, lon) => setAt({ lat, lon })} label="World map of where people live. The fields below set the same place." />}
      <div className="where">{degrees('Latitude', 'lat', 89)}{degrees('Longitude', 'lon', 180)}</div>
      {what === 'craft' && Math.abs(at.lat) > top && <p className="fine">Its orbit never passes that far from the equator. It will come down at the edge of its band instead, {Math.round(top)}°.</p>}</section>
    {what === 'rock' && Number.isFinite(hit.mt) && <p className="verdict"><b>{hit.burst ? `Bursts ${hit.burst.toFixed(0)} km up` : `Digs a ${far(hit.crater)} ${hit.sea ? 'hole in the sea' : 'crater'}`}</b> {weight(massOfRock(r))}, {bang(hit.mt)} of TNT.</p>}
    <div className="go"><button className="run">Watch it fall</button><button type="button" onClick={() => { navigator.clipboard.writeText(location.origin + location.pathname + link(next)).then(() => setCopied('Link copied'), () => setCopied(link(next))); }}>Copy link</button><span role="status">{copied}</span></div>
    <p className="fine">This shows what would happen, not what will. The place you choose is sent to NASA's map server to load its picture.</p>
  </form>;
}
