import { useEffect, useMemo, useRef, useState } from 'react';
import type { SpaceObject } from '../../shared/types.ts';
import { search } from '../filters.ts';
import { TYPES } from '../theme.ts';

export function Search({ objects, onPick, id = 'hits', label = 'Find an object by name or catalog number', hint = 'Find ISS, HST or a catalog number' }: { objects: SpaceObject[]; onPick: (i: number) => void; id?: string; label?: string; hint?: string }) {
  const [text, setText] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => search(objects, text), [objects, text]), show = open && text.trim() !== '';
  useEffect(() => {
    if (id !== 'hits') return; // the / key belongs to the main search
    const key = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).closest('input')) { e.preventDefault(); input.current?.focus(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [id]);
  const pick = (i: number | undefined) => { if (i === undefined) return; onPick(i); setText(''); setOpen(false); input.current?.blur(); };
  return (
    <div className="search">
      <input ref={input} type="search" role="combobox" aria-label={label} aria-expanded={show} aria-controls={id} aria-activedescendant={show && hits.length ? `${id}-${at}` : undefined} autoComplete="off" spellCheck={false}
        placeholder={hint} value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter') pick(hits[at]);
          else if (e.key === 'Escape') { setText(''); input.current?.blur(); }
        }} />
      {show && (hits.length ? (
        <ul id={id} role="listbox" aria-label="Matching objects">
          {hits.map((i, k) => (
            <li key={i} id={`${id}-${k}`} role="option" aria-selected={k === at} onPointerDown={(e) => { e.preventDefault(); pick(i); }} onPointerMove={() => setAt(k)}>
              <i style={{ background: TYPES[objects[i].type].color }} />{objects[i].name}<span>{objects[i].id}</span>
            </li>
          ))}
        </ul>
      ) : <p id={id} className="no-hits" role="status">No object matches "{text.trim()}". Try part of a name, or a catalog number.</p>)}
    </div>
  );
}
