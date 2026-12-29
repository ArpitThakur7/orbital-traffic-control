import { useSyncExternalStore } from 'react';

export type Screen = 'globe' | 'threats' | 'encounter' | 'overhead' | 'accuracy' | 'lab' | 'chain' | 'history' | 'impact' | 'engine' | 'fly' | 'sandbox' | 'bench';
const SCREENS: Screen[] = ['globe', 'threats', 'encounter', 'overhead', 'accuracy', 'lab', 'chain', 'impact', 'history', 'engine', 'fly', 'sandbox', 'bench'];
/** These open without the satellite catalog. */
export const WORLDS: Screen[] = ['fly', 'sandbox', 'bench'];

/** The screen lives in the address, so Back works and an encounter can be shared as a link. */
export function useRoute() {
  const hash = useSyncExternalStore((l) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l); }, () => location.hash);
  const [name, ...parts] = hash.slice(1).split('/'), [a, b, t] = parts, screen = SCREENS.includes(name as Screen) ? (name as Screen) : 'globe';
  return { screen, a: +a, b: +b, t: +t, rest: parts.join('/') };
}
export const go = (screen: Screen) => { location.hash = screen === 'globe' ? '' : screen; };
export const encounterLink = (a: number, b: number, t: number) => `#encounter/${a}/${b}/${Math.round(t)}`;
