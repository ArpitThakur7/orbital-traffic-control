import type { AccuracyFile } from '../../shared/encounter.ts';
import { Bars } from '../ui/Bars.tsx';
import { count, day, gap, utc } from '../ui/format.ts';

const metres = (m: number) => (m < 10 ? `${m.toFixed(2)} m` : `${Math.round(m)} m`), shift = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x)} km`;

export function Accuracy({ file: f }: { file: AccuracyFile }) {
  const pct = (r: { compared: number; found: number }) => (r.found === r.compared ? '100%' : `${Math.min(99.99, (100 * r.found) / r.compared).toFixed(2)}%`);
  const first = f.drift[0], last = f.drift.at(-1), when = (iso: string) => `${day(Date.parse(iso))} ${utc(Date.parse(iso)).slice(0, 5)} UTC`;
  return (
    <div className="page accuracy">
      <header>
        <h2 className="title">Our maths is precise. The orbits it starts from are not.</h2>
        <p>We compare every screening with <a href="https://celestrak.org/SOCRATES/">CelesTrak's published close approaches</a>, then measure how much predictions move when orbits are measured again.</p>
      </header>

      <div className="pair">
        <section><h3>Do we find the same approaches?</h3>
          <p className="big"><strong>{pct(f)}</strong> {count(f.found)} of {count(f.compared)} found</p>
          <p>Counts only pairs where both sides started from the same orbit data. Half of our miss distances are within {metres(f.distanceM.p50)} of theirs and 99% are within {metres(f.distanceM.p99)}. Half of our collision chances are within {Math.max(0.1, f.probability.p50 * 100).toFixed(1)}% of theirs.</p>
          <h4>Difference in miss distance</h4>
          <Bars bars={f.differences.map((b, k) => { const lo = k ? f.differences[k - 1].upTo : 0, label = b.upTo < 0 ? `Over ${lo} m` : `${lo} to ${b.upTo} m`; return { label, value: b.n, tip: `${label}: ${count(b.n)} approaches` }; })} />
          <p className="fine">CelesTrak rounds its distances to the metre, so differences up to 0.5 m can be rounding alone.</p>
        </section>

        <section><h3>How far do predictions move?</h3>
          {first && last ? <>
            <p className="big"><strong>{shift(first.median)}</strong> typical shift on the first day, growing to {shift(last.median)} by day {last.day + 1}</p>
            <p>When an orbit is measured again, the predicted miss distance changes. This is the size of that change for {count(f.drift.reduce((s, d) => s + d.n, 0))} approaches whose orbits were updated between their run and ours.</p>
            <h4>Typical shift, by how far ahead</h4>
            <Bars unit={shift} bars={f.drift.map((d) => ({ label: `Day ${d.day + 1}`, value: d.median, tip: `Day ${d.day + 1}: half moved more than ${shift(d.median)}, one in ten more than ${shift(d.p90)}, from ${count(d.n)} approaches` }))} />
            <p className="fine">Includes satellites that steered in the meantime. Approaches that moved by more than a minute could not be matched and are left out, so real shifts are larger.</p>
          </> : <p className="empty">Not enough re-measured orbits in this run to say.</p>}
        </section>
      </div>

      <section><h3>Known limits</h3>
        <ul className="limits">
          <li>Public orbits carry no error figures, so nobody can work out the actual collision chance from them. The US Space Force says they should not be used for collision prediction.</li>
          <li>We only see objects in our catalog. An approach by a piece that is not listed is missed.</li>
          <li>Real object sizes are not in the public data. We assume a 10 m radius for Starlink and 1 m for everything else, which matches what CelesTrak's figures imply for most objects. It uses other sizes for a few, so one in a hundred of our collision chances differs from theirs by more than {Math.round(f.probability.p99 * 100)}%.</li>
          <li>{count(f.formation)} comparisons were left out because the two objects fly in formation. They never properly pass each other, so we would not always list the same moment as CelesTrak.</li>
          <li>We don't score approaches that we list and CelesTrak doesn't, because the two lists use different rules about which pairs to include.</li>
        </ul>
      </section>

      <div className="pair">
        <section><h3>Approaches we missed</h3>
          {f.missed.length === 0 ? <p>None in this run.</p> : <table><thead><tr><th>Objects</th><th>When (UTC)</th><th>Their distance</th><th>Speed</th></tr></thead><tbody>{f.missed.map((m) => <tr key={m.a + m.b + m.t}><td>{m.a}<br />{m.b}</td><td>{day(m.t)} {utc(m.t).slice(0, 5)}</td><td>{gap(m.d)}</td><td>{m.v.toFixed(2)} km/s</td></tr>)}</tbody></table>}
        </section>
        <section><h3>Run by run</h3>
          <table><thead><tr><th>Graded</th><th>Compared</th><th>Found</th></tr></thead><tbody>{f.history.slice(-10).reverse().map((r) => <tr key={r.at}><td>{when(r.at)}</td><td>{count(r.compared)}</td><td>{pct(r)}</td></tr>)}</tbody></table>
          <p className="fine">Their list was downloaded {when(f.theirsAt)}.</p>
        </section>
      </div>
    </div>
  );
}
