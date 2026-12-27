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
