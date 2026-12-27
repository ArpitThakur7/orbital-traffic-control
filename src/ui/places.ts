import { useEffect, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-110m.json';
import { readPeople, type Grid } from '../../shared/people.ts';

const topo = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
export const LANDS = feature(topo, topo.objects.countries).features.map((f) => ({ name: f.properties.name, rings: f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : [] }));
const turn = (d: number) => ((d + 540) % 360) - 180;

/** The country at a place, or undefined at sea. Counts how many borders lie due north, so shapes that cross the date line work too. */
export function countryAt(lat: number, lon: number) {
  return LANDS.find(({ rings }) => {
    let inside = false;
    for (const r of rings) for (let i = 1; i < r.length; i++) { const a = turn(r[i - 1][0] - lon), b = turn(r[i][0] - lon); if (a > 0 !== b > 0 && Math.abs(a - b) < 180 && r[i - 1][1] + ((r[i][1] - r[i - 1][1]) * a) / (a - b) > lat) inside = !inside; }
    return inside;
  })?.name;
}

let map: Promise<Grid> | undefined;
/** The population map, loaded once. */
export function usePeople() {
  const [grid, set] = useState<Grid | null | 'missing'>(null);
  useEffect(() => { let on = true; map ??= fetch('ground/people.bin').then((r) => { if (!r.ok) throw new Error('people'); return readPeople(r); }); map.then((g) => on && set(g), () => { map = undefined; if (on) set('missing'); }); return () => { on = false; }; }, []);
  return grid;
}
