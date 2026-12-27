import { useEffect, useState } from 'react';
import type { AccuracyFile, ConjunctionFile } from '../../shared/encounter.ts';
import type { Debris2009 } from '../../shared/types.ts';
import type { LeoFile } from '../../shared/leo.ts';
import { readHistory, type History } from '../../shared/history.ts';

type Loaded<T> = T | null | 'missing';
function useJson<T>(url: string): Loaded<T> {
  const [data, set] = useState<Loaded<T>>(null);
  useEffect(() => { fetch(url).then((r) => { if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error(); return r.json(); }).then(set, () => set('missing')); }, [url]);
  return data;
}
export const useConjunctions = () => useJson<ConjunctionFile>('data/conjunctions.json');
export const useDebris2009 = () => useJson<Debris2009>('data/debris-2009.json');
export const useLeo = () => useJson<LeoFile>('data/leo.json');
export const useAccuracy = () => useJson<AccuracyFile>('data/accuracy.json');

export function useHistory(): Loaded<History> {
  const [data, set] = useState<Loaded<History>>(null);
  useEffect(() => {
    const get = (url: string) => fetch(url).then((r) => { if (!r.ok || r.headers.get('content-type')?.includes('html')) throw new Error(); return r; });
    Promise.all([get('data/history.json').then((r) => r.json()), get('data/history.bin').then((r) => r.arrayBuffer())]).then(([f, b]) => set(readHistory(f, b))).catch(() => set('missing'));
  }, []);
  return data;
}
