import { COLUMNS, EVENTS, NEVER, NO_ORBIT, dayOf, type HistoryFile } from '../shared/history.ts';
import { splitCsv } from './catalog.ts';

const TYPE: Record<string, number> = { PAY: 0, 'R/B': 1, DEB: 2, UNK: 3 };

/**
 * Turns SATCAT into the Time Machine's two files.
 * SATCAT dates debris by its parent's launch, so 1999's Fengyun-1C would "have" its 2007 debris from the start.
 * Catalog numbers are handed out in order, so a piece is dated by the launches numbered just before it.
 */
export function buildHistory(body: string, today: string): { file: HistoryFile; bytes: Uint8Array } {
  const [head, ...lines] = body.trim().split(/\r?\n/), names = splitCsv(head), k = Object.fromEntries(names.map((n, i) => [n, i]));
  const rows = lines.map(splitCsv).sort((a, b) => +a[k.NORAD_CAT_ID] - +b[k.NORAD_CAT_ID]), last = dayOf(today), recent: number[] = [];
  const kept = [], launches: Set<string>[] = [], numbers = new Map<string, number>(), tilts = new Map<string, number>(), pieces: HistoryFile['pieces'] = {};
  for (const e of EVENTS) for (const l of e.launch ?? []) pieces[l] = [0, 0];
  let listed = 0;
  for (const r of rows) {
    const intl = r[k.OBJECT_ID].slice(0, 8), type = TYPE[r[k.OBJECT_TYPE]] ?? 3, up = dayOf(r[k.LAUNCH_DATE]);
    if (type < 2) { recent.push(up); if (recent.length > 15) recent.shift(); const s = [...recent].sort((a, b) => a - b); listed = Math.max(listed, s[Math.floor((s.length * 2) / 3)]); }
    if (up > last || !(up >= 0)) continue;
    const y = new Date(r[k.LAUNCH_DATE]).getUTCFullYear() - 1957; (launches[y] ??= new Set()).add(intl);
    if (!numbers.has(intl)) numbers.set(intl, numbers.size);
    if (type === 2 && intl in pieces) pieces[intl] = [pieces[intl][0] + 1, numbers.get(intl)!];
    if (r[k.INCLINATION] && !tilts.has(intl)) tilts.set(intl, +r[k.INCLINATION]);
    if (!/^(EA|\d+)$/.test(r[k.ORBIT_CENTER])) continue; // around the Moon, the Sun or another planet
    const gone = r[k.DECAY_DATE] ? dayOf(r[k.DECAY_DATE]) : NEVER;
    kept.push({ born: Math.min(gone, last, type < 2 ? up : Math.max(up, listed)), gone, high: r[k.APOGEE], low: r[k.PERIGEE], tilt: r[k.INCLINATION], intl, type });
  }
  const cols = Object.fromEntries(COLUMNS.map((c) => [c, new Uint16Array(kept.length)]));
  kept.forEach((o, i) => {
    const far = (v: number) => (v < 60000 ? Math.max(0, Math.round(v)) : Math.min(65534, 60000 + Math.round((v - 60000) / 100))), tilt = o.tilt ? +o.tilt : o.gone === NEVER ? undefined : tilts.get(o.intl);
    cols.born[i] = o.born; cols.gone[i] = o.gone; cols.high[i] = far(+o.high); cols.low[i] = far(+o.low); cols.tilt[i] = tilt === undefined ? NO_ORBIT : Math.round(tilt * 100); cols.launch[i] = numbers.get(o.intl)!; cols.type[i] = o.type;
  });
  const bytes = new Uint8Array(kept.length * COLUMNS.length * 2); COLUMNS.forEach((c, i) => bytes.set(new Uint8Array(cols[c].buffer), i * kept.length * 2));
  return { file: { today: last, n: kept.length, launches: Array.from({ length: launches.length }, (_, i) => launches[i]?.size ?? 0), pieces }, bytes };
}
