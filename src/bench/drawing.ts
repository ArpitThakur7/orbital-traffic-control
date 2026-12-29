import * as THREE from 'three';
import type { V3 } from '../../shared/sim.ts';
import { Stage } from '../scene/stage.ts';
import type { Planet } from '../scene/world/air.ts';
import type { Row } from './row.ts';

const EARTH: Planet = { id: 'earth', gm: 3.986e14, radius: 6.371e6, at: [0, 0, -6.371e6 - 2], sea: { level: 6.371e6, kgm3: 1000 }, air: { pascal: 101325, kelvin: 288, gas: 0.02897 }, tint: [0.1, 0.12, 0.08] };
const VENUS: Planet = { id: 'venus', gm: 3.2486e14, radius: 6.0518e6, at: [0, 0, -6.0518e6 - 2], sea: null, air: { pascal: 9.2e6, kelvin: 735, gas: 0.0434 }, tint: [0.1, 0.1, 0.1] };
const next = () => new Promise(requestAnimationFrame), up = (deg: number): V3 => { const a = (deg * Math.PI) / 180; return [Math.cos(a), 0, Math.sin(a)]; };

/** Opens a stage of its own behind the page, runs, and closes it. */
async function on<T>(log: boolean, run: (s: Stage) => Promise<T>) {
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;opacity:0;pointer-events:none'; document.body.append(box);
  const s = new Stage(box, log); s.camera.up.set(0, 0, 1); await next(); await next(); // let it notice its box first, or it would undo the size set below
  try { return await run(s); } finally { s.dispose(); box.remove(); }
}
/** The finished picture, as the screen gets it. Don't call resetState() here: it switches reversed depth off for good. */
const seen = (s: Stage) => { const gl = s.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); s.draw(); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
/** The light in the picture before the film pass, red, green and blue for each pixel. */
const light = (s: Stage) => { s.draw(); const { width: w, height: h } = s.full, px = new Uint16Array(w * h * 4); s.renderer.readRenderTargetPixels(s.full, 0, 0, w, h, px); return Array.from({ length: w * h }, (_, i): V3 => [0, 1, 2].map((c) => THREE.DataUtils.fromHalfFloat(px[i * 4 + c])) as V3); };

const FAR = Array.from({ length: 17 }, (_, i) => 0.11 * 10 ** (i / 2)).map((z) => Math.min(z, 1e7));
/** Pixels where a red sheet shows through the green one in front of it. */
async function depth(s: Stage) {
  s.resize(640, 360, 1); s.camera.lookAt(1, 0, 0);
  const flat = new THREE.PlaneGeometry(4, 4), paint = (c: number) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }), front = new THREE.Mesh(flat, paint(0x00ff00)), back = new THREE.Mesh(flat, paint(0xff0000)), beyond = new THREE.Mesh(flat, paint(0xff0000)), wrong = { facing: 0, slanted: 0, floor: 0, trail: 0 }; let worst = 0;
  // Growing the back sheet about the camera leaves the same share of the distance between the two along every line of sight.
  const put = (m: THREE.Mesh, z: number, lean: number, k: number) => { m.rotation.set(0, Math.PI / 2 + lean, 0); m.scale.setScalar(z * k); m.position.set(z * k, 0, 0); }, count = (clean: Uint8Array) => { const px = seen(s); let n = 0; for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - clean[i]) > 24) n++; return n; };
  for (const z of FAR) for (const lean of [0, 1.05]) {
    if (lean && z < 0.2) continue; // leans through the near plane
    const gap = 1 + Math.max(1 / 2000, 0.001 / z); put(front, z, lean, 1); put(back, z, lean, gap); put(beyond, z, lean, gap); if (lean) for (const m of [front, back, beyond]) m.scale.multiplyScalar(4);
    s.solid.add(front); const clean = seen(s); s.solid.add(back); const n = count(clean); back.removeFromParent(); wrong[lean ? 'slanted' : 'facing'] += n; if (n) worst = z;
    if (!lean) { s.glow.add(beyond); wrong.trail += count(clean); beyond.removeFromParent(); }
  }
  // One sheet from underfoot to the horizon: the hardest case, a single triangle over the whole range.
  for (const [m, k] of [[front, 1], [back, 1 + 1 / 1700]] as const) { m.rotation.set(0, 0, 0); m.scale.setScalar(5e6); m.position.set(0, 0, -1.7 * k); }
  const clean = seen(s); s.solid.add(back); wrong.floor = count(clean); for (const m of [front, back]) m.removeFromParent();
  flat.dispose(); for (const m of [front, back, beyond]) m.material.dispose();
  return { ...wrong, worst };
}

/** Hills all around, in tiles as the ground will be, so most of the picture ends on something solid. */
function hills(s: Stage) {
  const g = new THREE.PlaneGeometry(8e4, 8e4, 400, 400), p = g.attributes.position, m = s.air.light(new THREE.MeshStandardMaterial({ color: 0x5a6040, roughness: 1 })), wave = (x: number) => { const t = Math.abs((((x % 2) + 2) % 2) - 1); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), d2 = x * x + y * y; p.setZ(i, -2 + Math.min(1, d2 / 4e8) * 2600 * wave(x / 7100) * wave(y / 5300 + x / 19000) - d2 / 1.2742e7); }
  g.computeVertexNormals(); const mesh = new THREE.Mesh(g, m); s.solid.add(mesh); return () => { mesh.removeFromParent(); g.dispose(); m.dispose(); };
}
async function time(s: Stage) {
  s.resize(1920, 1080, 1); s.planet = EARTH; s.sun.way = up(30); s.camera.lookAt(1, 0.4, 0.08); const free = hills(s), gl = s.renderer.getContext() as WebGL2RenderingContext, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), took: Record<string, number[]> = {}, mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  try {
    if (!ext) { const px = new Uint8Array(4), t: number[] = []; for (let i = 0; i < 25; i++) { const from = performance.now(); s.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i > 4) t.push(performance.now() - from); await next(); } return { frame: mid(t) }; }
    for (let i = 0; i < 70; i++) {
      const open: [string, WebGLQuery][] = []; s.draw((part, run) => { const q = gl.createQuery()!; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); run(); gl.endQuery(ext.TIME_ELAPSED_EXT); open.push([part, q]); });
      for (let k = 0; k < 60 && !gl.getQueryParameter(open[3][1], gl.QUERY_RESULT_AVAILABLE); k++) await next();
      const lost = gl.getParameter(ext.GPU_DISJOINT_EXT) || !gl.getQueryParameter(open[3][1], gl.QUERY_RESULT_AVAILABLE);
      for (const [part, q] of open) { if (i > 20 && !lost) (took[part] ??= []).push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } // the first pictures wake the card up
    }
    if (!took.air) throw new Error('the timer gave no answers');
    return { solid: mid(took.solid), air: mid(took.air), glow: mid(took.glow), film: mid(took.film) };
  } finally { free(); }
}

/** Largest difference between the picture and one worked out with 2,000 samples, as a share. */
function sharp(s: Stage, sun: number, look: V3) {
  const n = s.air.uniforms.steps, own = n.value; s.sun.way = up(sun); s.camera.fov = 4; s.resize(24, 24, 1); s.camera.lookAt(...look);
  const quick = light(s); n.value = 2000; const slow = light(s); n.value = own; s.camera.fov = 50; let off = 0;
  slow.forEach((p, i) => p.forEach((v, c) => { off = Math.max(off, Math.abs(quick[i][c] / v - 1)); })); return off;
}
/** Spread between neighbouring pixels, as a share of their brightness, with the slow change across the sky taken out. */
const grain = (a: ArrayLike<number>, w: number, h: number, step: number) => { let sum = 0, n = 0, all = 0; for (let y = 0; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * step + 1; sum += (a[i] - (a[i - step] + a[i + step]) / 2) ** 2; all += a[i]; n++; } return Math.sqrt(sum / n / 1.5) / (all / n); };

export async function measure(): Promise<Row[]> {
  const rows: Row[] = [], pct = (x: number) => `${(x * 100).toFixed(1)}%`, tell = (kind: string, d: Awaited<ReturnType<typeof depth>>) => {
    rows.push({ what: `Depth, ${kind}: wrong pixels from 0.1 m to 10,000 km`, value: `facing ${d.facing}, slanted ${d.slanted}, one sheet to the horizon ${d.floor}${d.worst ? `, last at ${d.worst.toPrecision(2)} m` : ''}`, ok: !d.facing && !d.slanted && !d.floor }, { what: `Trails hidden behind solid things, ${kind}`, value: `${d.trail} wrong pixels`, ok: !d.trail });
  };
  try {
    await on(false, async (s) => {
      if (s.depth === 'reversed') tell('reversed', await depth(s)); else rows.push({ what: 'Reversed depth', value: 'not in this browser, logarithmic is used' });
      const t = await time(s);
      if (t.frame !== undefined) rows.push({ what: 'Whole picture at 1920 x 1080, no graphics-card timer here', value: `${t.frame.toFixed(1)} ms` });
      else rows.push({ what: `Air pass at 1920 x 1080, from 2 m up, ${s.air.uniforms.steps.value} samples`, value: `${t.air.toFixed(2)} ms`, ok: t.air <= 8 }, { what: 'Whole picture at 1920 x 1080', value: `${(t.solid + t.air + t.glow + t.film).toFixed(2)} ms: solid ${t.solid.toFixed(2)}, air ${t.air.toFixed(2)}, glow ${t.glow.toFixed(2)}, film ${t.film.toFixed(2)}` });
      s.planet = EARTH; const over: V3 = [0.02, 0, 1], flat: V3 = [0.2, 1, 0.02];
      for (const [name, sun, look] of [['overhead, Sun 45 degrees up', 45, over], ['horizon, Sun 45 degrees up', 45, flat], ['overhead, Sun 3 degrees up', 3, over], ['horizon, Sun 3 degrees up', 3, flat]] as const) { const off = sharp(s, sun, look); rows.push({ what: `Sky against 2,000 samples, ${name}`, value: `off by at most ${pct(off)}`, ok: off <= 0.1 }); }
      s.sun.way = up(45); s.resize(200, 200, 1); s.camera.lookAt(0, 1, 0.6); const own = grain(light(s).map((p) => p[1]).flatMap((v) => [v, v]), 200, 200, 2), all = grain(seen(s), 200, 200, 4);
      rows.push({ what: 'Grain in clear sky', value: `air ${pct(own)}, with the film's own grain ${pct(all)}`, ok: own < 0.005 });
      s.sun.way = [Math.sqrt(5) / 3, 0, 2 / 3]; s.planet = VENUS; s.camera.lookAt(0.01, 0, -1); s.resize(8, 8, 1); const lit = light(s)[36]; s.planet = { ...VENUS, air: null }; const bare = light(s)[36], [r, g, b] = lit.map((v, c) => v / bare[c]);
      rows.push({ what: "Sunlight that reaches Venus's ground", value: `${pct(g)} (red ${pct(r)}, blue ${pct(b)})`, ok: g > 0.05 && g < 0.12 });
    });
    await on(true, async (s) => tell('logarithmic', await depth(s)));
  } catch (e) { rows.push({ what: 'Drawing', value: `failed: ${e instanceof Error ? e.message : e}`, ok: false }); }
  return rows;
}
