import { useEffect, useReducer, useState } from 'react';
import { clock } from '../clock.ts';

/** Re-renders on a beat, and at once when the clock is moved. For readouts that follow the clock. */
export function useTick(ms: number) {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { const id = setInterval(tick, ms), off = clock.subscribe(tick); return () => { clearInterval(id); off(); }; }, [ms]);
}

/** State kept on this device only. */
export function useStored<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => { try { return JSON.parse(localStorage.getItem(key)!) ?? initial; } catch { return initial; } });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: keep it in memory */ } }, [key, value]);
  return [value, set] as const;
}

/** True on screens too small for panels beside the film. */
export const narrow = matchMedia('(max-width: 1080px)'), onNarrow = (f: () => void) => { narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f); };
