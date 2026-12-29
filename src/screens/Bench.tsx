import { useEffect, useState } from 'react';
import type { Row } from '../bench/row.ts';

const TESTS: [string, () => Promise<{ measure(): Promise<Row[]> }>][] = [['Solid things', () => import('../bench/boxes.ts')], ['Ground', () => import('../bench/tiles.ts')], ['Air and depth', () => import('../bench/drawing.ts')], ['Planet crash', () => import('../bench/crash.ts')]];

function device(): Row[] {
  const g = document.createElement('canvas').getContext('webgl2'), info = g?.getExtension('WEBGL_debug_renderer_info'), chip = g ? String(g.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : 'no WebGL 2'; g?.getExtension('WEBGL_lose_context')?.loseContext();
  return [{ what: 'Graphics', value: chip, ok: !!g }, { what: 'Processor', value: `${navigator.hardwareConcurrency} threads` }, { what: 'Screen', value: `${innerWidth} x ${innerHeight}, ${devicePixelRatio.toFixed(2)} pixels per point` }, { what: 'Browser', value: navigator.userAgent }];
}

/** The test that is running, also after you left the page: it can't be stopped, so the next one waits for it. */
let running: Promise<unknown> = Promise.resolve();

/** The test page for phones and other computers. Not in the menu: open #bench. */
export default function Bench() {
  const [run, setRun] = useState(0), [busy, setBusy] = useState(''), [done, setDone] = useState<[string, Row[]][]>([]);
  useEffect(() => {
    if (!run) return; let on = true; setDone([['This device', device()]]);
    // One at a time, so they don't slow each other down.
    (async () => { for (const [name, load] of TESTS) { if (!on) return; setBusy(name); await running; if (!on) return; const rows = await (running = load().then((m) => m.measure()).catch((e: Error): Row[] => [{ what: name, value: `failed: ${e.message}`, ok: false }])) as Row[]; if (on) setDone((d) => [...d, [name, rows]]); } if (on) setBusy(''); })();
    return () => { on = false; };
  }, [run]);
  return (
    <div className="page">
      <header><h2 className="title">How much can this device handle?</h2><p>This tests the new physics engine, ground and air. It takes about half a minute. Keep this page open and in front, then take a screenshot of the results.</p></header>
      <p role="status">{busy ? `Testing: ${busy.toLowerCase()}` : done.length ? 'Finished.' : ''}</p>
      <div className="go"><button className="run" disabled={!!busy} onClick={() => setRun(run + 1)}>{done.length ? 'Run again' : 'Start'}</button></div>
      {done.map(([name, rows]) => <section key={name}><h3>{name}</h3><table className="places"><tbody>{rows.map((r) => <tr key={r.what}><th scope="row">{r.what}</th><td style={{ whiteSpace: 'normal' }}>{r.value}{r.ok === undefined ? '' : r.ok ? <b> pass</b> : <b> fail</b>}</td></tr>)}</tbody></table></section>)}
    </div>
  );
}
