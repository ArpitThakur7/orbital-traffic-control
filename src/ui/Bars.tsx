import { count } from './format.ts';

export interface Bar { label: string; value: number; tip: string }

/** Plain horizontal bars. Every bar can be focused, and its tip says in words what it shows. */
export function Bars({ bars, unit = count, onPick, picked }: { bars: Bar[]; unit?: (n: number) => string; onPick?: (k: number) => void; picked?: number | null }) {
  const top = Math.max(...bars.map((b) => b.value), 1e-9);
  return (
    <div className="bars">
      {bars.map((b, k) => (
        <button key={b.label} data-tip={b.tip} aria-label={b.tip} aria-pressed={onPick ? picked === k : undefined} data-static={!onPick || undefined} onClick={() => onPick?.(k)}>
          <span>{b.label}</span><i><b style={{ width: `${(b.value / top) * 100}%` }} /></i><span>{unit(b.value)}</span>
        </button>
      ))}
    </div>
  );
}
