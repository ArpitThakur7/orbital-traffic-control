import { FIELDS, type CatalogFile, type Debris2009, type ObjectType } from '../shared/types.ts';

type Gp = Record<string, string | number>;

export const splitCsv = (line: string) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'));

export function parseGp(body: string): Gp[] {
  const list = JSON.parse(body);
  if (!Array.isArray(list) || !list.length || !list[0].NORAD_CAT_ID || !list[0].EPOCH) throw new Error('not a list of orbits');
  return list;
}

export function parseSatcat(body: string) {
  const [head, ...lines] = body.trim().split(/\r?\n/), names = splitCsv(head), at = (k: string) => names.indexOf(k);
  const [id, type, owner, launch, ops] = ['NORAD_CAT_ID', 'OBJECT_TYPE', 'OWNER', 'LAUNCH_DATE', 'OPS_STATUS_CODE'].map(at);
  if ([id, type, owner, launch, ops].includes(-1) || lines.length < 1000) throw new Error('not a complete SATCAT');
  // A cut-off download ends mid-row.
  if (splitCsv(lines.at(-1)!).length !== splitCsv(lines[0]).length) throw new Error('SATCAT is cut off');
  return new Map(lines.map((l) => { const r = splitCsv(l); return [+r[id], { type: r[type] as ObjectType, owner: r[owner], launch: r[launch], ops: r[ops] }]; }));
}

export function buildCatalog(lists: Gp[][], satcat: ReturnType<typeof parseSatcat>, fetchedAt: string): CatalogFile {
  const byId = new Map(lists.flat().map((o) => [+o.NORAD_CAT_ID, o]));
  const rows = [...byId].map(([id, o]) => {
    const s = satcat.get(id);
    return [id, String(o.OBJECT_NAME), String(o.OBJECT_ID ?? ''), String(o.EPOCH), +o.MEAN_MOTION, +o.ECCENTRICITY, +o.INCLINATION, +o.RA_OF_ASC_NODE, +o.ARG_OF_PERICENTER, +o.MEAN_ANOMALY, +o.BSTAR, +o.MEAN_MOTION_DOT, +o.MEAN_MOTION_DDOT, s?.type || 'UNK', s?.owner ?? '', s?.launch ?? '', s?.ops ?? ''];
  });
  return { fetchedAt, source: 'CelesTrak', fields: FIELDS, rows };
}

/** Counts what is left of the 2009 collision each year, from the decay dates in SATCAT. */
export function debris2009(body: string, thisYear: number): Debris2009 {
  const [head, ...lines] = body.trim().split(/\r?\n/), names = splitCsv(head), [intl, type, decay] = ['OBJECT_ID', 'OBJECT_TYPE', 'DECAY_DATE'].map((k) => names.indexOf(k));
  const count = (launch: string) => {
    const gone = lines.filter((l) => l.includes(launch)).map(splitCsv).filter((r) => r[intl].startsWith(launch) && r[type] === 'DEB').map((r) => r[decay] ?? '');
    return { total: gone.length, left: Array.from({ length: thisYear - 2009 }, (_, k) => gone.filter((d) => !d || d >= `${2010 + k}-01-01`).length) };
  };
  return { from: 2010, iridium: count('1997-051'), cosmos: count('1993-036') };
}
