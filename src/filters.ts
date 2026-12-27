import { altitudes, regime, type Regime } from '../shared/orbit.ts';
import type { ObjectType, SpaceObject } from '../shared/types.ts';

export const REGIMES: Record<Regime, string> = { LEO: 'Low orbit', MEO: 'Medium orbit', GEO: 'Geostationary', HEO: 'High ellipse' };
export const REGIME_KEYS = Object.keys(REGIMES) as Regime[];
export const BAND_KM = 100, BANDS = 20;

export interface Filters { types: ObjectType[]; regimes: Regime[]; owner: string | null; band: number | null }
export const ALL: Filters = { types: ['PAY', 'R/B', 'DEB', 'UNK'], regimes: REGIME_KEYS, owner: null, band: null };

/** Fixed facts about each object that filters and charts read. band is the 100 km slice of its mean altitude, low orbit only. */
export interface Facts { regime: Regime; band: number; perigee: number; apogee: number }
export function factsOf(o: SpaceObject): Facts {
  const { perigee, apogee } = altitudes(o.meanMotion, o.ecc), r = regime(o.meanMotion, o.ecc);
  return { regime: r, perigee, apogee, band: r === 'LEO' ? Math.min(BANDS - 1, Math.max(0, Math.floor((perigee + apogee) / 2 / BAND_KM))) : -1 };
}

export const matches = (o: SpaceObject, x: Facts, f: Filters) =>
  f.types.includes(o.type) && f.regimes.includes(x.regime) && (f.owner === null || o.owner === f.owner) && (f.band === null || x.band === f.band);

export function search(objects: SpaceObject[], query: string, limit = 8) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const score = (o: SpaceObject) => { const n = o.name.toUpperCase(); return String(o.id) === q ? 0 : n === q ? 1 : n.startsWith(q) ? 2 : n.includes(q) ? 3 : String(o.id).startsWith(q) ? 4 : o.intl.startsWith(q) ? 5 : 9; };
  return objects.map((o, i) => ({ i, s: score(o), n: o.name.length })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || a.n - b.n).slice(0, limit).map((x) => x.i);
}
