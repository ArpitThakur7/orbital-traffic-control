import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Body, Frame, Shape, Stuff } from '../../shared/sim.ts';
import { hold, type Look } from '../scene/film.ts';
import { Stage } from '../scene/stage.ts';
import { Things } from '../scene/things/things.ts';
import { count } from '../ui/format.ts';
import type { Order } from '../workers/sandbox.ts';

const PULLS: [string, number][] = [['Moon', 1.62], ['Mars', 3.72], ['Earth', 9.81], ['No gravity', 0]], KINDS: [Stuff, Shape, number][] = [['wood', { box: [1.2, 1.2, 1.2] }, 900], ['rubber', { ball: 0.7 }, 1400], ['steel', { tube: [0.4, 2] }, 7800], ['ice', { box: [2.4, 0.5, 1] }, 1100]];

/** Twenty things in a loose heap, 6 m up and higher. */
const heap = (): Omit<Body, 'id'>[] => Array.from({ length: 20 }, (_, i) => { const [stuff, shape, kg] = KINDS[i % 4], a = i * 2.4; return { stuff, kg, kelvin: 290, at: [Math.cos(a) * (0.6 + 0.12 * i), Math.sin(a) * (0.6 + 0.12 * i), 6 + i * 0.9], v: [0, 0, 0], facing: [Math.sin(a / 2) * 0.6, Math.cos(a / 2) * 0.6, 0, 0.8], spin: [0, 0, 0], shapes: [{ shape, at: [0, 0, 0], facing: [0, 0, 0, 1] }] }; });

/** Floor tiles of 2 m, drawn once. A picture, not lines: lines turn into a dark blur far away. */
function tiles(anisotropy: number) {
  const c = document.createElement('canvas'), n = (c.width = c.height = 256), g = c.getContext('2d')!; g.fillStyle = '#a3a39d'; g.fillRect(0, 0, n, n); g.strokeStyle = '#80807a'; g.lineWidth = 5; g.strokeRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(256, 256); t.anisotropy = anisotropy; return t;
}

/** M0: a floor, a heap and a gravity switch. The toy box comes in M1. */
export default function Sandbox() {
  const box = useRef<HTMLDivElement>(null), worker = useRef<Worker | null>(null), [pull, setPull] = useState(9.81), [slow, setSlow] = useState(1), [n, setN] = useState(0), [error, setError] = useState(''), [again, setAgain] = useState(0);
  const order = (o: Order) => worker.current?.postMessage(o), drop = () => order({ add: heap() });
  useEffect(() => {
    let stage: Stage; try { stage = new Stage(box.current!); } catch { setError('This browser could not start 3D graphics, which this screen needs. Turn on hardware acceleration, then reload the page.'); return; }
    stage.onLost = () => setAgain((n) => n + 1); setPull(9.81); setSlow(1);
    const things = new Things(stage.solid), look: Look = { az: -0.9, el: 0.28, zoom: 1, toAz: -0.9, toEl: 0.28, toZoom: 1 }, off = new AbortController(), floor = new THREE.Mesh(new THREE.PlaneGeometry(512, 512), new THREE.MeshStandardMaterial({ roughness: 0.9 })), paper = tiles(stage.renderer.capabilities.getMaxAnisotropy());
    floor.material.map = paper; floor.receiveShadow = true; stage.solid.add(floor); hold(box.current!, stage.renderer.domElement, look, off.signal);
    stage.planet = { id: 'earth', gm: 3.986004418e14, radius: 6378137, at: [0, 0, -6378137.5], air: { pascal: 101325, kelvin: 288, gas: 0.029 }, sea: { level: 6378137, kgm3: 1025 }, tint: [0.3, 0.3, 0.28] }; stage.sun.way = [0.45, -0.55, 0.7]; stage.camera.up.set(0, 0, 1); stage.exposure = 0.3;
    stage.onFrame = (dt) => { const k = 1 - Math.exp(-dt * 8); look.az += (look.toAz - look.az) * k; look.el += (look.toEl - look.el) * k; look.zoom *= (look.toZoom / look.zoom) ** k; const far = 22 * look.zoom, el = Math.max(0.02, look.el); stage.camera.position.set(Math.cos(look.az) * Math.cos(el) * far, Math.sin(look.az) * Math.cos(el) * far, Math.sin(el) * far + 2); stage.camera.lookAt(0, 0, 2); };
    const w = (worker.current = new Worker(new URL('../workers/sandbox.ts', import.meta.url), { type: 'module' })); let shown = 0;
    w.onmessage = ({ data }: MessageEvent<Frame>) => { things.take(data); if (data.ids.length !== shown) setN((shown = data.ids.length)); }; w.onerror = () => setError('The physics engine did not start in this browser. Try a newer version of it.'); drop();
    stage.start().catch(() => setError('The pictures of the sky did not load. Check your connection, then reload the page.'));
    return () => { w.terminate(); worker.current = null; off.abort(); things.dispose(); floor.geometry.dispose(); floor.material.dispose(); paper.dispose(); stage.dispose(); };
  }, [again]);
  return (
    <div className="lab engine">
      <div className="stage" ref={box} role="img" aria-label="A flat test floor with solid things that fall, bounce and roll." />
      {error && <p className="scope-error" role="alert">{error}</p>}
      <div className="playback">
        <button onClick={drop} disabled={!!error || n > 400}>Drop 20 things</button>
        <div className="speeds" role="group" aria-label="Gravity">{PULLS.map(([l, g]) => <button key={l} aria-pressed={pull === g} onClick={() => { setPull(g); order({ gravity: g }); }}>{l}</button>)}</div>
        <div className="speeds" role="group" aria-label="Speed">{([[1, 'Normal speed'], [0.1, 'Slow motion']] as const).map(([v, l]) => <button key={l} aria-pressed={slow === v} onClick={() => { setSlow(v); order({ slow: v }); }}>{l}</button>)}</div>
        <span className="pace">{count(n)} things</span>
      </div>
    </div>
  );
}
