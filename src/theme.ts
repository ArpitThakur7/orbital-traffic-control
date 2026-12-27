import type { ObjectType } from '../shared/types.ts';

/** Checked for colour-blind separation on the scope background. Red is reserved for close approaches (Phase 2). */
export const TYPES: Record<ObjectType, { label: string; one: string; color: string }> = {
  PAY: { label: 'Satellites', one: 'Satellite', color: '#3a9ad9' },
  'R/B': { label: 'Rocket bodies', one: 'Rocket body', color: '#a8902a' },
  DEB: { label: 'Debris', one: 'Debris', color: '#cf6a9a' },
  UNK: { label: 'Unknown', one: 'Unknown', color: '#93a1a6' },
};
export const TYPE_KEYS = Object.keys(TYPES) as ObjectType[];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
