import { DAY, YEAR } from '../../shared/decay.ts';

export const count = (n: number) => n.toLocaleString('en');
export const km = (n: number) => `${Math.round(n).toLocaleString('en')} km`;
export const latLon = (lat: number, lon: number) => `${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(1)}°${lon < 0 ? 'W' : 'E'}`;
export const utc = (ms: number) => new Date(ms).toISOString().slice(11, 19);
export const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const compass = (az: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(az / 45) % 8];

export function age(ms: number) {
  const min = Math.max(0, Math.round(ms / 60e3));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} days`;
}

/** SATCAT owner codes for the owners people are likely to meet. Others show their code. */
const OWNERS: Record<string, string> = {
  US: 'United States', PRC: 'China', CIS: 'Russia and former USSR', UK: 'United Kingdom', JPN: 'Japan', IT: 'Italy', IND: 'India', SKOR: 'South Korea', GER: 'Germany', FR: 'France', ESA: 'European Space Agency',
  SPN: 'Spain', CA: 'Canada', TURK: 'Turkey', SES: 'SES', ITSO: 'Intelsat', O3B: 'O3b', FIN: 'Finland', AUS: 'Australia', ARGN: 'Argentina', EUTE: 'Eutelsat', GLOB: 'Globalstar', ISS: 'International partners', TBD: 'Not yet assigned', '': 'Not listed',
};
export const owner = (code: string) => OWNERS[code] ?? code;

/** A miss distance, in the unit people would say it in. */
export const gap = (dkm: number) => (dkm < 1 ? `${Math.round(dkm * 1000)} m` : dkm < 100 ? `${dkm.toFixed(1)} km` : km(dkm));

export function until(ms: number) {
  const min = Math.round(Math.abs(ms) / 60e3), h = Math.floor(min / 60), text = min < 1 ? 'now' : h >= 48 ? `${Math.floor(h / 24)} days ${h % 24} h` : h ? `${h} h ${min % 60} min` : `${min} min`;
  return min < 1 ? text : ms > 0 ? `in ${text}` : `${text} ago`;
}

export const chance = (p: number) => (p >= 1 ? 'up to certain' : p >= 0.01 ? `up to ${(p * 100).toPrecision(2)}%` : `up to 1 in ${count(+(1 / p).toPrecision(2))}`);

/** A length of time in the unit people would say it in. */
export function span(t: number) {
  const a = Math.abs(t), say = (n: number, unit: string) => { const v = n < 10 ? +n.toFixed(1) : Math.round(n); return `${count(v)} ${unit}${v === 1 ? '' : 's'}`; };
  return a < 1 ? `${a * 1000 < 10 ? (a * 1000).toFixed(1) : Math.round(a * 1000)} ms` : a < 90 ? say(a, 'second') : a < 5400 ? say(a / 60, 'minute') : a < 2 * DAY ? say(a / 3600, 'hour') : a < 60 * DAY ? say(a / DAY, 'day') : a < 2 * YEAR ? say(a / (YEAR / 12), 'month') : say(a / YEAR, 'year');
}

/** Short forms for estimates: two figures are all they deserve. */
export const two = (n: number) => count(+n.toPrecision(2)), about = (n: number) => (n < 1 ? 'nobody' : n >= 1e9 ? `${(n / 1e9).toPrecision(2)} billion` : n >= 1e6 ? `${two(n / 1e6)} million` : two(n)), far = (km: number) => (km < 1 ? `${two(km * 1000)} m` : km < 10 ? `${km.toFixed(1)} km` : `${count(Math.round(km))} km`), weight = (kg: number) => (kg < 1 ? `${two(kg * 1000)} g` : kg < 1e5 ? `${count(kg < 10 ? +kg.toFixed(1) : Math.round(kg))} kg` : kg < 1e9 ? `${two(kg / 1000)} tonnes` : `${kg < 1e12 ? `${two(kg / 1e9)} million` : `${two(kg / 1e12)} billion`} tonnes`);
export const odds = (p: number) => (p <= 0 ? 'none' : p > 0.5 ? 'more likely than not' : `1 in ${two(1 / p)}`);
