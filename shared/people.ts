import { EARTH_KM } from './orbit.ts';

/** Where people live: a 0.1 degree grid from the EU's 2025 population map. */
const W = 3600, H = 1800, CELL = 0.1, RAD = Math.PI / 180, STEP = Math.log(1.07);
const PEOPLE = Float64Array.from({ length: 256 }, (_, c) => (c ? 0.5 * Math.exp((c - 1) * STEP) : 0));
export type Grid = Uint8Array;

export async function readPeople(file: Response | Blob): Promise<Grid> {
  const stream = file instanceof Blob ? file.stream() : file.body!;
  const grid = new Uint8Array(await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  if (grid.length !== W * H) throw new Error('population map');
  return grid;
}

const cell = (grid: Grid, row: number, col: number) => PEOPLE[grid[row * W + (((col % W) + W) % W)]], areaOf = (row: number) => EARTH_KM ** 2 * CELL * RAD * (Math.sin((90 - row * CELL) * RAD) - Math.sin((90 - (row + 1) * CELL) * RAD));

/** People per square km at a place. */
export function crowd(grid: Grid, lat: number, lon: number) { const row = Math.min(H - 1, Math.max(0, Math.floor((90 - lat) / CELL))); return cell(grid, row, Math.floor((lon + 180) / CELL)) / areaOf(row); }

/** People within each of these distances (km) of a place. Cells on an edge are cut into smaller squares. */
export function within(grid: Grid, lat: number, lon: number, km: number[]): number[] {
  const most = Math.max(...km), least = Math.min(...km.filter((r) => r > 0), most), out = km.map(() => 0);
  if (!(most > 0)) return out;
  const span = Math.min(180, most / EARTH_KM / RAD), r0 = Math.max(0, Math.floor((90 - lat - span) / CELL)), r1 = Math.min(H - 1, Math.floor((90 - lat + span) / CELL)), polar = Math.abs(lat) + span >= 89.9, s0 = Math.sin(lat * RAD), c0 = Math.cos(lat * RAD), edge = km.map((r) => Math.cos(Math.min(Math.PI, r / EARTH_KM)));
  const reach = polar ? 180 : Math.min(180, Math.asin(Math.min(1, Math.sin(span * RAD) / c0)) / RAD), k0 = Math.floor((lon + 180 - reach) / CELL), n = polar || reach >= 180 ? W : Math.ceil((2 * reach) / CELL) + 2;
  const k = Math.min(24, Math.max(1, Math.ceil((4 * CELL * RAD * EARTH_KM) / least))) * (span > 20 ? 1 : 2);
  for (let row = r0; row <= r1; row++) for (let j = 0; j < n; j++) {
    const people = cell(grid, row, k0 + j); if (!people) continue;
    for (let a = 0; a < k; a++) { const la = (90 - (row + (a + 0.5) / k) * CELL) * RAD, s = Math.sin(la) * s0, c = Math.cos(la) * c0; for (let b = 0; b < k; b++) { const near = s + c * Math.cos(((k0 + j + (b + 0.5) / k) * CELL - 180 - lon) * RAD); for (let q = 0; q < km.length; q++) if (near >= edge[q]) out[q] += people / (k * k); } }
  }
  return out;
}

/** For something whose orbit is tilted this much and that may come down anywhere: how likely each 0.1 degree row is, and what lies under it. */
export function band(grid: Grid, tilt: number) {
  const top = Math.min(tilt, 180 - tilt), limit = Math.sin(Math.max(0.2, top) * RAD), chance = new Float64Array(H); let people = 0, crowded = 0, sum = 0;
  // Share of time between two latitudes on a circular orbit.
  const upto = (lat: number) => Math.asin(Math.max(-1, Math.min(1, Math.sin(lat * RAD) / limit))) / Math.PI;
  for (let row = 0; row < H; row++) {
    chance[row] = upto(90 - row * CELL) - upto(90 - (row + 1) * CELL); if (chance[row] <= 0) continue;
    let here = 0; for (let c = 0; c < W; c++) here += PEOPLE[grid[row * W + c]];
    people += here; crowded += chance[row] * (here / (areaOf(row) * W)); sum += chance[row];
  }
  return { top, people, /** Average people per square km where it may land. */ crowd: crowded / (sum || 1), chance };
}
