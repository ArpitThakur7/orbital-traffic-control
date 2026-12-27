import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SHELL, SHELLS, hitOdds, type Plan, type Run } from '../../shared/chain.ts';
import { readLeo, type Leo, type LeoFile } from '../../shared/leo.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { KINDS, OTHERS, PRESETS, YEARS, chainLink, chapters, fed, nameOf, presetOf, readPlan, type Brief } from '../chain.ts';
import { Cascade } from '../scene/cascade.ts';
import { calm } from '../theme.ts';
import { useLeo } from '../ui/data.ts';
import { count, odds } from '../ui/format.ts';
import { FutureChart, HeatMap } from '../ui/FutureChart.tsx';
import { narrow, onNarrow } from '../ui/hooks.ts';
import { Search } from '../ui/Search.tsx';
import type { Order } from '../workers/chain.ts';

const DAYS = YEARS * 365.25, HOLD = 4.6;

export default function Chain({ route }: { route: string }) {
  const file = useLeo();
  if (!file) return <p className="page empty" role="status">Loading everything in low orbit</p>;
  if (file === 'missing') return <p className="page empty">The list of everything in low orbit is not published yet. If you run this site yourself, run "npm run data".</p>;
  return <Future file={file} route={route} />;
}

const hire = () => new Worker(new URL('../workers/chain.ts', import.meta.url), { type: 'module' });

function Future({ file, route }: { file: LeoFile; route: string }) {
  const leo = useMemo(() => readLeo(file), [file]), { plan, seed } = useMemo(() => readPlan(route), [route]), start = Date.parse(file.at), first = new Date(start).getUTCFullYear(), yearOf = (day: number) => new Date(start + day * 864e5).getUTCFullYear();
  const [run, setRun] = useState<Run | null>(null), [others, setOthers] = useState<Brief[]>([]), [progress, setProgress] = useState({ year: 0, up: leo.n, crashes: 0 }), [ready, setReady] = useState(false), [error, setError] = useState('');
  const [day, setDay] = useState(0), [playing, setPlaying] = useState(false), [open, setOpen] = useState(false), [tab, setTab] = useState<'result' | 'crashes' | 'rules'>('result');
  const stacked = useSyncExternalStore(onNarrow, () => narrow.matches), box = useRef<HTMLDivElement>(null), film = useRef<Cascade | null>(null), slider = useRef<HTMLInputElement>(null), cursor = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null);

  // First the future the film shows, then the others, which only need totals.
  useEffect(() => {
    setRun(null); setOthers([]); setReady(false); setError(''); setDay(0); setProgress({ year: 0, up: leo.n, crashes: 0 });
    let crew: Worker[] = [hire()]; const fail = () => setError('This future could not be worked out. Reload the page to try again.');
    crew[0].onerror = fail;
    crew[0].onmessage = (e: MessageEvent<{ run: Run } | { year: number; up: number; crashes: number }>) => {
      if (!('run' in e.data)) return setProgress(e.data);
      setRun(e.data.run); crew[0].terminate();
      const hands = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
      crew = Array.from({ length: hands }, (_, k) => { const w = hire(); w.onmessage = (e: MessageEvent<{ brief: Brief }>) => setOthers((o) => [...o, e.data.brief]); w.postMessage({ file, plan, full: false, seeds: Array.from({ length: OTHERS }, (_, i) => seed + 1 + i).filter((_, i) => i % hands === k) } satisfies Order); return w; });
    };
    crew[0].postMessage({ file, plan, full: true, seeds: [seed] } satisfies Order);
    return () => crew.forEach((w) => w.terminate());
  }, [file, leo, plan, seed]);

  const place = (d: number) => { if (cursor.current) cursor.current.style.left = `${(d / DAYS) * 100}%`; if (slider.current) { slider.current.value = String(d); slider.current.setAttribute('aria-valuetext', String(yearOf(d))); } };
  useEffect(() => {
    if (!run) return; let dead = false, shown = 0;
    const onBeat = (d: number) => { place(d); const now = performance.now(); if (now - shown < 100 && d < DAYS) return; shown = now; setDay(d); setPlaying(!!film.current?.playing); };
    try {
      const f = (film.current = new Cascade(box.current!, run, DAYS, onBeat)), still = calm(); f.below = narrow.matches ? 0 : 172; if (still) f.seek(DAYS);
      f.start().then(() => { if (!dead) { setReady(true); setOpen(true); } }, () => { if (!dead) setError('The pictures of the Earth did not load. Check your connection, then reload the page.'); });
      return () => { dead = true; f.dispose(); film.current = null; };
    } catch { box.current!.replaceChildren(); setReady(true); setOpen(true); setError('This browser could not start 3D graphics. The figures still work.'); }
  }, [run]);
  useEffect(() => { const f = film.current, p = panel.current; if (f && p) { f.covered = open && !stacked ? p.offsetWidth : 0; f.below = stacked ? 0 : 172; } }, [open, ready, stacked, run]);

  const seek = (d: number) => { if (film.current) film.current.seek(d); else { place(d); setDay(d); } setPlaying(false); };
  /** Runs a crash from just before it. With reduced motion, shows the moment after. */
  const visit = (i: number) => { const f = film.current, d = run!.crashes[i].day; if (!f || calm()) return seek(d + 30); f.seek(d); f.T = Math.max(0, f.T - 1.6); f.play(true); setPlaying(true); };
  const play = () => { const f = film.current; if (f) { f.play(!f.playing); setPlaying(f.playing); } };
  const marks = useMemo(() => (run ? chapters(run) : []), [run]), so = run ? run.crashes.filter((c) => c.day <= day) : [], y = Math.min(YEARS, day / 365.25), k = Math.min(YEARS - 1, Math.floor(y)), at = (c: Float32Array) => c[k] + (c[k + 1] - c[k]) * (y - k);
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1), title = (i: number) => { const c = run!.crashes[i], one = nameOf(run!, leo, c.a, yearOf), a = cap(one), two = c.b < 0 ? '' : nameOf(run!, leo, c.b, yearOf); return `${yearOf(c.day)}: ${c.b < 0 ? (plan.first && c.day === 0 ? `${a} breaks up` : `${a} is shot down`) : `${a} is hit by ${two === one ? `another ${two.replace(/^a /, '')}` : two}`}`; };
  const f = film.current, told = f && run ? marks.findLast((i) => { const t = f.T - f.pace.timeAt(run.crashes[i].day); return t >= 0 && t < HOLD; }) : undefined, crash = told === undefined ? null : run!.crashes[told], chained = so.filter((c) => fed(run!, c)).length;
  return (
    <div className="lab history chain" data-open={open || undefined}>
      <div className="stage" ref={box} role="img" aria-label={`Everything in low orbit over the next ${YEARS} years, in one possible future.`} />
      <div className="curtain" data-up={ready || undefined} role="status">{!ready && !error && <div className="ahead"><strong>{run ? first : first + Math.min(YEARS, progress.year)}</strong><p>{run ? 'Loading the Earth' : `Playing out the next ${YEARS} years for ${count(progress.up)} objects. ${progress.crashes} ${progress.crashes === 1 ? 'crash' : 'crashes'} so far.`}</p><progress max={YEARS} value={run ? YEARS : progress.year} /></div>}</div>
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="caption">
        <strong>{yearOf(day)}</strong>
        <p aria-live="polite">{run && ready && (crash ? <><b>{title(told!).slice(6)}</b>{Math.round(crash.alt)} km up, {crash.b < 0 ? '' : `at ${crash.kms.toFixed(1)} km/s, `}{count(crash.pieces)} pieces over 10 cm.</> : day >= DAYS - 1 ? <><b>{count(run.crashes.length)} crashes in {YEARS} years</b>{verdict(run)}</> : '')}</p>
      </div>
      {run && <dl className="census">
        <div><dt>Crashes</dt><dd>{count(so.length)}</dd></div>
        <div className="chained"><dt>Set off by new debris</dt><dd>{count(chained)}</dd></div>
        {KINDS.map((kind, i) => <div key={i}><dt><i style={{ background: kind.color }} />{kind.label}</dt><dd>{count(Math.round(at(run.counts[i])))}</dd></div>)}
      </dl>}
      <aside className="figures" ref={panel} aria-label="Figures" inert={!open && !stacked}>
        <div className="speeds" role="group" aria-label="Which figures">{([['result', 'What happens'], ['crashes', 'Crashes'], ['rules', 'Change the rules']] as const).map(([v, l]) => <button key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>{l}</button>)}</div>
        {run && tab === 'result' && <Result {...{ run, others, leo, plan, seed, first, day }} year={Math.round(y)} onSeek={seek} onRules={() => setTab('rules')} />}
        {run && tab === 'crashes' && <><p className="fine">Every crash in this future. Pick one to watch it.</p><ol className="crashes">{run.crashes.map((c, i) => <li key={i} data-past={c.day <= day || undefined}><button onClick={() => visit(i)}><b>{title(i)}</b><span>{Math.round(c.alt)} km up, {count(c.pieces)} {c.pieces === 1 ? 'piece' : 'pieces'}{fed(run, c) ? ', set off by an earlier crash' : ''}</span></button></li>)}</ol></>}
        {tab === 'rules' && <Rules key={route} {...{ plan, seed, leo }} />}
      </aside>
      <div className="playback">
        <div className="buttons">
          <button onClick={play} disabled={!ready || !film.current}>{playing ? 'Pause' : day >= DAYS - 1 ? 'Replay' : 'Play'}</button>
          <button onClick={() => { const n = marks.find((i) => run!.crashes[i].day > day + 1); if (n !== undefined) visit(n); else seek(DAYS); }} disabled={!ready || day >= DAYS - 1}>Next big crash</button>
          <a className="button" href={chainLink(plan, seed + 1)}>Another future</a>
        </div>
        {run ? <FutureChart {...{ run, others, marks, first, slider, cursor, title }} onSeek={seek} onVisit={visit} /> : <div className="timeline" />}
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide figures' : 'Show figures'}</button>
      </div>
    </div>
  );
}

const junk = (r: { counts: Float32Array[] }, y: number) => r.counts[2][y] + r.counts[3][y];
/** Said in words only as strong as the numbers. */
function verdict(run: Run) {
  const chained = run.crashes.filter((c) => fed(run, c)).length, share = chained / Math.max(1, run.crashes.length), now = junk(run, 0), then = junk(run, YEARS);
  return `${chained ? count(chained) : 'None'} of them ${chained === 1 ? 'was' : 'were'} set off by debris from earlier ones. ${then > now * 1.15 ? `There is ${(then / now).toFixed(1)} times as much debris as at the start.` : then < now * 0.85 ? `There is less debris than at the start, because thin air keeps pulling it down${share > 0.2 ? ', even with crashes adding more' : ''}.` : 'The amount of debris ends about where it started.'}`;
}

function Result({ run, others, leo, plan, seed, first, day, year, onSeek, onRules }: { run: Run; others: Brief[]; leo: Leo; plan: Plan; seed: number; first: number; day: number; year: number; onSeek: (d: number) => void; onRules: () => void }) {
  const all = useMemo(() => [...others.map((o) => o.crashes), run.crashes.length].sort((a, b) => a - b), [others, run]), middle = all[Math.floor(all.length / 2)], preset = presetOf(plan);
  const places = useMemo(() => {
    const height = (series: string) => { const h: number[] = []; for (let i = 0; i < leo.n; i++) if (leo.works[i] && leo.names[leo.name[i]].startsWith(series)) h.push((leo.low[i] + leo.high[i]) / 2); return h.sort((a, b) => a - b)[Math.floor(h.length / 2)]; };
    return ([['Space stations', 420], ['Starlink internet', height('STARLINK')], ['Hubble telescope', height('HST')], ['Weather satellites', height('METOP') ?? 820], ['OneWeb internet', height('ONEWEB')]] as [string, number | undefined][]).filter((p): p is [string, number] => p[1] !== undefined && p[1] < SHELLS * SHELL).sort((a, b) => a[1] - b[1]);
  }, [leo]);
  const risk = (km: number, y: number) => hitOdds(run.density[y * SHELLS + Math.floor(km / SHELL)], 5), now = Math.min(YEARS, year);
  return <>
    <div><p className="big"><strong>{count(run.crashes.length)}</strong> crashes in {YEARS} years</p><p>{verdict(run)}</p></div>
    <section><h2>{preset ? preset.name : 'Your own rules'}</h2><p>{preset ? preset.about : say(plan)}</p><button className="link" onClick={onRules}>Change the rules</button></section>
    <section><h2>Luck matters</h2><p role="status">{others.length < 3 ? 'Playing out other futures with the same rules.' : `In ${all.length} futures with these rules there were ${count(all[0])} to ${count(all.at(-1)!)} crashes, typically ${count(middle)}.`}{others.length >= 3 && others.length < OTHERS ? ' More are on the way.' : ''}</p><p className="fine">The thin lines on the timeline are those other futures. The film shows number {seed}.</p></section>
    <section><h2>How dangerous each height gets</h2><p className="fine">Odds that a satellite spending 5 years there is hit by debris or a dead object over 10 cm, if it never steers clear.</p><HeatMap {...{ run, first, day, onSeek }} /></section>
    <section><h2>What we rely on</h2><table className="places"><thead><tr><th scope="col">Odds of a hit in 5 years, without steering</th><th scope="col">{first}</th><th scope="col">{first + now}</th></tr></thead><tbody>
      {places.map(([name, km]) => <tr key={name}><th scope="row">{name}<span>{count(Math.round(km / 10) * 10)} km</span></th><td>{odds(risk(km, 0))}</td><td>{odds(risk(km, now))}</td></tr>)}
      <tr><th scope="row">GPS<span>20,200 km</span></th><td colSpan={2}>far above this debris</td></tr>
    </tbody></table></section>
    <details><summary>How this works, and what is real</summary><ul className="limits">
      <li>It starts from the {count(leo.n)} objects the public catalog lists in low orbit, at their real heights and tilts. Three in four satellites and rocket stages have a mass from public figures for their series. The rest are estimates.</li>
      <li>Nobody can say which objects will crash decades from now. Hits are drawn at random with realistic odds, using the Cube method from NASA's own long-term model. That is why every future differs.</li>
      <li>We repeated NASA's 2006 experiment, 200 years with no launches after 2004. NASA got 18 crashes on average, 11 of them complete breakups. We get 12 and 8, so our numbers may be too low. Our debris also falls sooner than NASA's, but pieces of the big breakups since 2007 have really fallen sooner still.</li>
      <li>Only things over 10 cm are followed. Smaller pieces can also kill a satellite, but rarely shatter it.</li>
      <li>Two working satellites never hit each other here, even when nobody steers. With no steering at all, the real number would be higher.</li>
      <li>Left out: space stations with people aboard, new rocket stages, fleets that grow, dead satellites that explode by themselves, and pieces too small to track.</li>
      <li>After a big crash, one dot can stand for several pieces. Objects circle about 260 times faster than life, whatever the year says, and where each one sits along its orbit is made up.</li>
    </ul></details>
  </>;
}

const pc = (x: number) => `${Math.round(x * 100)}%`;
function say(p: Plan) {
  return [p.silent ? 'Every satellite stops answering on day one.' : '', p.strikes ? `${p.strikes} satellites are shot down in the first month.` : '', p.first ? 'One object of your choice breaks up on day one.' : '', p.launches ? 'Lost and retired satellites are replaced.' : 'Nothing new is launched.', p.silent && !p.launches ? '' : `Satellites steer clear of ${pc(p.dodge)} of hits, and ${pc(p.tidy)} come down when they retire.`, p.remove ? `${p.remove} dead objects are removed every year.` : ''].filter(Boolean).join(' ');
}

function Rules({ plan, seed, leo }: { plan: Plan; seed: number; leo: Leo }) {
  const [p, set] = useState(plan), put = (x: Partial<Plan>) => set({ ...p, ...x }), objects = useMemo(() => Array.from({ length: leo.n }, (_, i) => ({ id: leo.id[i], name: leo.names[leo.name[i]], intl: '', type: (['PAY', 'R/B', 'DEB'] as const)[leo.type[i]] }) as SpaceObject).filter((o) => o.type !== 'DEB'), [leo]);
  const pick = p.first ? objects.find((o) => o.id === p.first) : undefined, slide = (label: string, key: 'dodge' | 'tidy' | 'remove' | 'strikes', max: number, show: (v: number) => string) => { const scale = max === 1 ? 100 : 1; return <label>{label}<output>{show(p[key])}</output><input type="range" min={0} max={max * scale} step={1} value={Math.round(p[key] * scale)} onChange={(e) => put({ [key]: +e.target.value / scale })} /></label>; };
  return <>
    <section><h2>Pick a future</h2><div className="presets futures">{PRESETS.map((x) => <a key={x.name} href={chainLink(x.plan)} aria-current={x === presetOf(plan) || undefined}><b>{x.name}</b><span>{x.about}</span></a>)}</div></section>
    <form onSubmit={(e) => { e.preventDefault(); location.hash = chainLink(p, seed); }}>
      <section><h2>Or make your own</h2>
        <label className="tick"><input type="checkbox" checked={p.launches} onChange={(e) => put({ launches: e.target.checked })} />Replace satellites that retire or are lost</label>
        <label className="tick"><input type="checkbox" checked={p.silent} onChange={(e) => put({ silent: e.target.checked })} />Every satellite goes silent on day one</label>
        {slide('Hits that satellites steer clear of', 'dodge', 1, pc)}
        {slide('Satellites brought down when they retire', 'tidy', 1, pc)}
        {slide('Dead objects removed each year', 'remove', 50, String)}
        {slide('Satellites shot down in the first month', 'strikes', 100, String)}
      </section>
      <section><h2>Break one object on day one</h2>{pick ? <p className="target">{pick.name}, number {pick.id} <button type="button" className="link" onClick={() => put({ first: 0 })}>Remove</button></p> : <Search objects={objects} id="first" label="Object to break on day one" hint="Try ENVISAT or SL-16" onPick={(i) => put({ first: objects[i].id })} />}</section>
      <div className="go"><button className="run">Play this future</button></div>
    </form>
  </>;
}
