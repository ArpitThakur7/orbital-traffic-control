import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { toRecord } from '../shared/orbit.ts';
import { readCatalog, type CatalogFile, type SpaceObject } from '../shared/types.ts';
import { ALL, factsOf, matches, type Filters } from './filters.ts';
import { Feed } from './scene/feed.ts';
import { Globe } from './scene/globe.ts';
import { WORLDS, go, useRoute, type Screen } from './route.ts';
import { Accuracy } from './screens/Accuracy.tsx';
import { Encounter } from './screens/Encounter.tsx';
import { Overhead } from './screens/Overhead.tsx';
import { Threats } from './screens/Threats.tsx';
import { Approaches } from './ui/Approaches.tsx';
import { useAccuracy, useConjunctions } from './ui/data.ts';
import { DataAge } from './ui/DataAge.tsx';
import { useStored } from './ui/hooks.ts';
import { Search } from './ui/Search.tsx';
import { StripBay } from './ui/StripBay.tsx';
import { TimeBar } from './ui/TimeBar.tsx';
import { Traffic } from './ui/Traffic.tsx';

const Lab = lazy(() => import('./screens/Lab.tsx'));
const Engine = lazy(() => import('./screens/Engine.tsx'));
const Chain = lazy(() => import('./screens/Chain.tsx'));
const Impact = lazy(() => import('./screens/Impact.tsx'));
const TimeMachine = lazy(() => import('./screens/TimeMachine.tsx'));
const Fly = lazy(() => import('./screens/Fly.tsx')), Sandbox = lazy(() => import('./screens/Sandbox.tsx')), Bench = lazy(() => import('./screens/Bench.tsx'));
const NAV: [Screen, string][] = [['globe', 'Control room'], ['threats', 'Threat board'], ['engine', 'Live engine'], ['lab', 'Disaster lab'], ['chain', 'Chain reaction'], ['impact', 'Ground impact'], ['history', 'Time machine'], ['overhead', 'Overhead'], ['accuracy', 'Accuracy']];

export function App() {
  const { screen } = useRoute(), alone = WORLDS.includes(screen), [file, setFile] = useState<CatalogFile | null>(null), [error, setError] = useState(''), filters = useState<Filters>(ALL), selected = useState(-1); // kept here, so a visit to the new screens doesn't lose them
  useEffect(() => {
    if (alone || file) return;
    setError(''); fetch('data/catalog.json')
      .then((r) => { if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error(); return r.json(); })
      .then(setFile)
      .catch(() => setError('The orbit catalog did not load. If you run this site yourself, run "npm run data" first, then reload.'));
  }, [alone, file]);
  if (alone) return <Desk screen={screen}><main className="scope"><Suspense fallback={<p className="page empty" role="status">Loading</p>}>{screen === 'fly' ? <Fly /> : screen === 'sandbox' ? <Sandbox /> : <Bench />}</Suspense></main></Desk>;
  if (error) return <main className="notice" role="alert"><h1>Orbital Traffic Control</h1><p>{error}</p></main>;
  if (!file) return <main className="notice" role="status"><h1>Orbital Traffic Control</h1><p>Loading the orbit catalog</p></main>;
  return <ControlRoom file={file} filtered={filters} chosen={selected} />;
}

/** The page around every screen: its name, the menu, and what each screen adds beside them. */
function Desk({ screen, tools, children }: { screen: Screen; tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="desk" data-screen={screen}>
      <header className="top">
        <h1>Orbital Traffic Control</h1>
        <nav aria-label="Screens">
          {NAV.map(([k, label]) => <button key={k} aria-current={screen === k ? 'page' : undefined} onClick={() => go(k)}>{label}</button>)}
        </nav>
        {tools}
      </header>
      {children}
    </div>
  );
}

function ControlRoom({ file, filtered: [filters, setFilters], chosen: [selected, setSelected] }: { file: CatalogFile; filtered: Held<Filters>; chosen: Held<number> }) {
  const objects = useMemo(() => readCatalog(file), [file]), records = useMemo(() => objects.map((o) => toRecord(o)), [objects]), facts = useMemo(() => objects.map(factsOf), [objects]);
  const index = useMemo(() => new Map(objects.map((o, i) => [o.id, i])), [objects]);
  const route = useRoute(), { screen } = route, conjunctions = useConjunctions(), accuracy = useAccuracy(), [error, setError] = useState('');
  const [pinned, setPinned] = useStored('strips', [25544, 48274, 20580]);
  const [feed, setFeed] = useState<Feed | null>(null);
  useEffect(() => { const f = new Feed(objects, (m) => setError(`Orbit calculation stopped (${m}). Reload the page to restart it.`)); setFeed(f); return () => f.dispose(); }, [objects]);

  const mask = useMemo(() => Uint8Array.from(objects, (o, i) => +(matches(o, facts[i], filters) || i === selected)), [objects, facts, filters, selected]);
  const flyTo = useRef(false);
  const select = useCallback((i: number, fly: boolean) => {
    flyTo.current = fly;
    setSelected(i);
    if (i >= 0) setPinned((p) => (p.includes(objects[i].id) ? p : [objects[i].id, ...p]));
  }, [objects, setPinned, setSelected]);
  const nameOf = useCallback((id: number) => { const i = index.get(id); return i === undefined ? undefined : objects[i]; }, [index, objects]);
  const met = useMemo(() => {
    const i = index.get(route.a), j = index.get(route.b);
    return screen === 'encounter' && i !== undefined && j !== undefined && Number.isFinite(route.t) ? { pair: [objects[i], objects[j]] as [SpaceObject, SpaceObject], recs: [records[i], records[j]] as [Records[number], Records[number]], t: route.t } : null;
  }, [screen, route.a, route.b, route.t, index, objects, records]);
  const panel = screen === 'globe' || screen === 'overhead', waiting = (x: unknown) => <p className="page empty" role="status">{x === 'missing' ? 'No screening has been published yet. If you run this site yourself, run "npm run data".' : 'Loading'}</p>;
  const strips = useMemo(() => pinned.map((id) => index.get(id) ?? -1).filter((i) => i >= 0), [pinned, index]);

  return (
    <Desk screen={screen} tools={<><Search objects={objects} onPick={(i) => { if (!panel) go('globe'); select(i, true); }} /><DataAge fetchedAt={file.fetchedAt} /></>}>
      {panel && <Traffic objects={objects} facts={facts} filters={filters} onChange={setFilters} />}
      <main className="scope">
        {error && <p className="scope-error" role="alert">{error}</p>}
        {feed && screen === 'globe' && <GlobeView {...{ objects, records, feed, mask, selected }} fly={flyTo} onPick={(i) => select(i, false)} onError={setError} />}
        {feed && screen === 'overhead' && <Overhead {...{ objects, records, feed, mask, selected, strips }} onPick={(i) => select(i, false)} />}
        {screen === 'threats' && (conjunctions && conjunctions !== 'missing' ? <Threats file={conjunctions} nameOf={nameOf} stale={conjunctions.catalogAt !== file.fetchedAt} /> : waiting(conjunctions))}
        {screen === 'accuracy' && (accuracy && accuracy !== 'missing' ? <Accuracy file={accuracy} /> : waiting(accuracy))}
        {screen === 'lab' && <Suspense fallback={waiting(null)}><Lab route={route.rest} objects={objects} find={nameOf} /></Suspense>}
        {screen === 'engine' && <Suspense fallback={waiting(null)}><Engine objects={objects} /></Suspense>}
        {screen === 'chain' && <Suspense fallback={waiting(null)}><Chain route={route.rest} /></Suspense>}
        {screen === 'impact' && <Suspense fallback={waiting(null)}><Impact route={route.rest} objects={objects} find={nameOf} /></Suspense>}
        {screen === 'history' && <Suspense fallback={waiting(null)}><TimeMachine route={route.rest} /></Suspense>}
        {screen === 'encounter' && (met ? <Encounter {...met} accuracy={accuracy === 'missing' ? null : accuracy} catalogAt={file.fetchedAt} /> : <p className="page empty">This link points to an object that is not in the catalog. <a href="#threats">See the current close approaches</a></p>)}
      </main>
      {!['engine', 'lab', 'chain', 'impact', 'history'].includes(screen) && <StripBay {...{ objects, records, facts, strips, selected }} top={conjunctions && conjunctions !== 'missing' && <Approaches events={conjunctions.events} nameOf={nameOf} />} onSelect={(i) => { if (!panel) go('globe'); select(i, true); }} onRemove={(i) => { setPinned((p) => p.filter((id) => id !== objects[i].id)); if (i === selected) setSelected(-1); }} />}
      {(panel || screen === 'threats') && <TimeBar />}
    </Desk>
  );
}

type Held<T> = [T, Dispatch<SetStateAction<T>>];
type Records = ReturnType<typeof toRecord>[];
interface ViewProps { objects: SpaceObject[]; records: Records; feed: Feed; mask: Uint8Array; selected: number; fly: { current: boolean }; onPick: (i: number) => void; onError: (m: string) => void }

function GlobeView({ objects, records, feed, mask, selected, fly, onPick, onError }: ViewProps) {
  const box = useRef<HTMLDivElement>(null), globe = useRef<Globe | null>(null), pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    try { globe.current = new Globe(box.current!, objects, records, feed, (i) => pick.current(i)); }
    catch { onError('This browser could not start 3D graphics. Turn on hardware acceleration, or use the Overhead screen instead.'); return; }
    return () => { globe.current?.dispose(); globe.current = null; };
  }, [objects, records, feed]);
  useEffect(() => globe.current?.setMask(mask), [mask, feed]);
  useEffect(() => { globe.current?.select(selected, fly.current); fly.current = false; }, [selected, feed]);
  return <div className="globe" ref={box} role="img" aria-label="Globe showing every tracked object at its current position. Use search or the strip bay to select an object." />;
}
