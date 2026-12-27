import type { EventRow } from '../../shared/encounter.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { clock } from '../clock.ts';
import { encounterLink } from '../route.ts';
import { gap, until } from './format.ts';
import { useTick } from './hooks.ts';

/** The closest predicted misses in the 24 hours after the clock, as strips in the alarm-coloured holder. */
export function Approaches({ events, nameOf }: { events: EventRow[]; nameOf: (id: number) => SpaceObject | undefined }) {
  useTick(5000);
  const now = clock.now(), next = events.filter((e) => e[2] > now && e[2] < now + 86400e3).slice(0, 4);
  return (
    <section className="approaches" aria-label="Closest approaches in the next 24 hours">
      <h2>Closest in the next 24 hours</h2>
      {next.length === 0 ? <p className="empty">None on file for this day. The screening covers 7 days from when it ran.</p> : (
        <ul>{next.map(([a, b, t, d, v]) => (
          <li key={`${a}-${b}-${t}`} className="strip alarm">
            <a className="face" href={encounterLink(a, b, t)}>
              <span className="call pair">{nameOf(a)?.name}<br />{nameOf(b)?.name}</span>
              <span className="cell"><b>{gap(d)}</b>miss</span><span className="cell"><b>{v.toFixed(1)} km/s</b>closing</span><span className="cell wide"><b>{until(t - now)}</b>closest</span>
            </a>
          </li>
        ))}</ul>
      )}
    </section>
  );
}
