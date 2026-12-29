import * as THREE from 'three';
import { dice } from '../../../shared/breakup.ts';
import type { Recipe } from '../../../shared/ground/shape.ts';
import { INDEX, SIDE, SKIRT, above, keyOf, kids, pick, under } from '../../../shared/ground/tiles.ts';
import type { Turn, V3 } from '../../../shared/sim.ts';
import type { Ask, Made } from '../../workers/ground.ts';

/** Workers that make tiles. Several views may use them one after another; whoever made them stops them. */
export const crew = () => Array.from({ length: Math.min(4, Math.max(2, (navigator.hardwareConcurrency >> 1) - 1)) }, () => new Worker(new URL('../../workers/ground.ts', import.meta.url), { type: 'module' }));

/** Seconds a tile takes to settle from the coarser shape into its own. */
const SETTLE = 0.4;
/** Fine detail repeats at different sizes that only line up again after this many metres. */
const REPEAT = 160;

interface Node { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; /** 1: still the coarser tile's shape, 0: its own */ blend: { value: number }; /** Where blend is going. */ goal: number; seen: number }
let views = 0;

/** The ground of one planet, for a scene in metres near the camera. */
export class GroundView {
  private id = ++views; private group = new THREE.Group(); private nodes = new Map<number, Node>(); private grain: THREE.DataTexture; private index = new THREE.BufferAttribute(new Uint16Array([...INDEX, ...SKIRT]), 1);
  private wanted: number[] = []; private leaves = new Set<number>(); private inner = new Set<number>(); /** What is drawn now, and everything coarser above it. */ private shown = new Set<number>(); private over = new Set<number>();
  private last: V3 | null = null; private held = ''; private height = 0; private time = 0; private count = 0; private changed = true;

  /** detail: larger is finer, and its square is how many tiles there are. Phones want about 1.2. dress: last touch to every tile's material, such as the stage's air. */
  constructor(private scene: THREE.Scene, private recipe: Recipe, private workers: Worker[], private detail = 2, private dress = (m: THREE.MeshStandardMaterial) => m) {
    this.grain = grain(recipe); scene.add(this.group); for (const w of workers) w.addEventListener('message', this.take);
  }

  /** Every frame. eye: metres from the planet's centre, in the planet's own axes. centre: the planet's centre from the camera, in the scene's axes. hold: places in the planet's axes that need the finest ground, such as where things rest. */
  update(eye: V3, facing: Turn, centre: V3, hold: V3[] = [], now = performance.now()) {
    const { group, recipe, nodes, shown } = this, dt = Math.min(0.1, (now - this.time) / 1000); this.time = now; this.count++;
    group.quaternion.set(...facing); group.position.set(...centre);
    const held = hold.flatMap((p) => under(recipe, p)).join(), moved = this.last ? Math.hypot(eye[0] - this.last[0], eye[1] - this.last[1], eye[2] - this.last[2]) : Infinity;
    if (moved > 5 + 0.02 * this.height || held !== this.held) {
      this.last = [...eye]; this.held = held; this.height = Math.max(0, Math.hypot(...eye) - recipe.radius); this.wanted = pick(recipe, eye, hold, this.detail * (1 + 1.5 * Math.min(1, this.height / recipe.radius))); /* from far away few tiles are needed, so they can be finer */ this.leaves = new Set(this.wanted); this.inner = ancestors(this.wanted); this.changed = true; this.ask();
    }
    for (const key of shown) { const n = nodes.get(key)!; if (n.blend.value !== n.goal) { n.blend.value = n.goal ? Math.min(1, n.blend.value + dt / SETTLE) : Math.max(0, n.blend.value - dt / SETTLE); if (n.goal) this.changed = true; } }
    if (this.changed) this.arrange();
  }

  /** Whether the finest ground under a point (planet's axes) is drawn and has settled, so that it is where patchOf() says. */
  ready(point: V3) { return under(this.recipe, point).every((key) => this.shown.has(key) && !this.nodes.get(key)!.blend.value); }

  /** Whether anything is drawn yet. */
  get started() { return this.shown.size > 0; }

  dispose() {
    for (const w of this.workers) { w.removeEventListener('message', this.take); w.postMessage({ view: this.id, recipe: this.recipe, keys: [] } satisfies Ask); }
    for (const key of [...this.nodes.keys()]) this.drop(key); this.shown.clear(); this.scene.remove(this.group); this.grain.dispose();
  }

  private ask() {
    const keys = [...[0, 1, 2, 3, 4, 5].map((f) => keyOf(f, 0, 0, 0)), ...this.wanted].filter((k, i) => !this.nodes.has(k) && (i > 5 || !this.leaves.has(k))), n = this.workers.length; // the six coarsest first: they are what is drawn until the rest comes
    this.workers.forEach((w, i) => w.postMessage({ view: this.id, recipe: this.recipe, keys: keys.filter((k) => (k + (Math.floor(k / 2 ** 20) % 2 ** 20) * 2) % n === i) } satisfies Ask)); // each tile always belongs to the same worker, so none is made twice
  }

  private take = ({ data }: MessageEvent<Made>) => {
    const { view, tile } = data; if (view !== this.id || this.nodes.has(tile.key)) return;
    const g = new THREE.BufferGeometry(), blend = { value: 0 }, m = tile.middle, put = (name: string, a: THREE.TypedArray, size: number, norm = false) => g.setAttribute(name, new THREE.BufferAttribute(a, size, norm));
    put('position', tile.points, 3); put('normal', tile.normals, 4, true); put('color', tile.colours, 4, true); put('old', tile.old, 1); put('oldNormal', tile.oldNormals, 4, true); put('oldColour', tile.oldColours, 4, true); g.setIndex(this.index); g.computeBoundingSphere(); g.boundingSphere!.radius *= 1.1;
    for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) a.onUpload(function (this: THREE.BufferAttribute) { this.array = EMPTY; }); // the graphics card has it now
    const mesh = new THREE.Mesh(g, this.dress(surface(blend, { value: new THREE.Vector3(...m) }, { value: new THREE.Vector3(...m.map((c) => c - Math.floor(c / REPEAT) * REPEAT)) }, { value: this.grain })));
    mesh.position.set(...m); mesh.updateMatrix(); mesh.matrixAutoUpdate = false; mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; mesh.userData.key = tile.key; this.group.add(mesh);
    this.nodes.set(tile.key, { mesh, blend, goal: 0, seen: this.count }); this.changed = true;
  };

  private drop(key: number) { const { mesh } = this.nodes.get(key)!; this.group.remove(mesh); mesh.geometry.setIndex(null); mesh.geometry.dispose(); mesh.material.dispose(); this.nodes.delete(key); } // the index is shared, so it must not go with it

  /** What was drawn here before, if it was not something coarser. */
  private before(key: number): number[] | null { return this.shown.has(key) ? [key] : this.over.has(key) ? kids(key).flatMap((k) => this.before(k)!) : null; }

  /** The tiles to draw here: the wanted ones once all of them are ready, else what was there before. Null: only something coarser can cover this. */
  private cover(key: number): number[] | null {
    if (this.leaves.has(key)) {
      if (!this.nodes.has(key)) return this.before(key); const four = kids(key).map((k) => (this.shown.has(k) ? this.nodes.get(k)! : null));
      if (four.every((n) => n) && four.some((n) => ((n!.goal = 1), n!.blend.value < 1))) return kids(key); // going coarser: the four take its shape first, then it takes their place
      return [key];
    }
    const parts = kids(key).map((k) => this.cover(k)); return parts.every((p) => p) ? (parts as number[][]).flat() : this.before(key) ?? (this.nodes.has(key) ? [key] : null);
  }

  private arrange() {
    const { nodes, shown } = this; this.changed = false; for (const key of shown) nodes.get(key)!.goal = 0;
    const parts = [0, 1, 2, 3, 4, 5].map((f) => this.cover(keyOf(f, 0, 0, 0))); if (parts.some((p) => !p)) return;
    const next = new Set((parts as number[][]).flat());
    for (const key of next) { const n = nodes.get(key)!; n.seen = this.count; if (shown.has(key)) continue; n.mesh.visible = true; n.goal = 0; let up = above(key); while (up >= 0 && !shown.has(up)) up = above(up); n.blend.value = up >= 0 ? 1 : 0; }
    for (const key of shown) if (!next.has(key)) nodes.get(key)!.mesh.visible = false;
    this.shown = next; this.over = ancestors([...next]);
    const spare = [...nodes].filter(([key]) => !next.has(key) && !this.leaves.has(key)).sort((a, b) => a[1].seen - b[1].seen), extra = nodes.size - Math.round(1.4 * this.wanted.length) - 100;
    for (const [key] of spare.slice(0, Math.max(0, extra))) this.drop(key);
  }
}

const EMPTY = new Float32Array(0);
const ancestors = (keys: number[]) => { const all = new Set<number>(); for (let key of keys) while ((key = above(key)) >= 0 && !all.has(key)) all.add(key); return all; };

/** Shape comes from the points alone. The small stones and dents below 1 m are only light and shade. */
function surface(blend: { value: number }, middle: { value: THREE.Vector3 }, shift: { value: THREE.Vector3 }, grain: { value: THREE.Texture }) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.5, 0.5), vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { blend, middle, shift, grain });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float old; attribute vec4 oldNormal, oldColour; uniform float blend; uniform vec3 middle, shift; varying vec3 vSpot, vLean;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, oldNormal.xyz, blend)); vLean = objectNormal;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor = mix(vColor, oldColour, blend);')
      .replace('#include <begin_vertex>', 'vec3 transformed = position - normalize(middle + position) * old * blend; vSpot = shift + position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D grain; uniform mat3 normalMatrix; varying vec3 vSpot, vLean;
      // Dents and stones at one size, seen along the three axes and mixed by which way the ground faces. xyz: slope, w: brightness.
      vec4 speck(vec3 p, vec3 w, vec3 dx, vec3 dy) {
        vec4 a = textureGrad(grain, p.yz, dx.yz, dy.yz) - .5, b = textureGrad(grain, p.zx, dx.zx, dy.zx) - .5, c = textureGrad(grain, p.xy, dx.xy, dy.xy) - .5;
        return vec4(0., a.xy, a.z) * w.x + vec4(b.y, 0., b.x, b.z) * w.y + vec4(c.xy, 0., c.z) * w.z;
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 lean = normalize(vLean), side = lean * lean; side *= side; side /= side.x + side.y + side.z; vec3 slope = vec3(0.); float afar = length(vViewPosition);
        if (afar < 700.) {
          vec3 dx = dFdx(vSpot), dy = dFdy(vSpot); float k = 1. - smoothstep(150., 700., afar), rough = mix(1., .4, vColor.a);
          vec4 a = speck(vSpot * (7. / ${REPEAT}.), side, dx * (7. / ${REPEAT}.), dy * (7. / ${REPEAT}.)), b = speck(vSpot.yzx * (37. / ${REPEAT}.), side.yzx, dx.yzx * (37. / ${REPEAT}.), dy.yzx * (37. / ${REPEAT}.)), c = speck(vSpot * (199. / ${REPEAT}.), side, dx * (199. / ${REPEAT}.), dy * (199. / ${REPEAT}.));
          slope = (a.xyz * .7 + b.zxy * .9 + c.xyz * .8) * k * rough; diffuseColor.rgb *= 1. + (a.w * .5 + b.w * .6 + c.w * .5) * k * rough;
        }`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normalMatrix * (lean - (slope - lean * dot(slope, lean))));');
  };
  return m;
}

/** A square of dents and stones that joins up with itself. Red and green: slope. Blue: brightness. */
function grain({ seed, kind }: Recipe) {
  const n = 256, d = dice(seed), h = new Float32Array(n * n), light = new Float32Array(n * n), px = new Uint8Array(n * n * 4);
  const stamp = (r: number, tall: number, bright: number, pit: boolean) => {
    const x = Math.floor(d.next() * n), y = Math.floor(d.next() * n), long = 0.6 + 0.4 * d.next(), a = d.next() - 0.5, b = Math.sqrt(1 - a * a), R = Math.ceil(r * 1.6);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const u = (i * a + j * b) / r, v = (i * b - j * a) / (r * long), t = u * u + v * v, at = ((y + j + n) % n) * n + ((x + i + n) % n); if (pit) { if (t < 2.2) h[at] += tall * (t < 1 ? 1.25 * t - 1 : 0.25 * (2.2 - t) / 1.2); } else if (t < 1) { h[at] = Math.max(h[at], h[at] * 0.5 + tall * Math.sqrt(1 - t)); light[at] = bright; } }
  };
  const airless = kind === 'airless';
  for (let i = 0; i < 60; i++) stamp(12 + 26 * d.next(), 3 * (d.next() - 0.5), 0, true);
  if (airless) for (let i = 0; i < 900; i++) { const r = Math.min(34, 2.2 / Math.sqrt(1 - d.next())); stamp(r, r * (0.1 + 0.3 * d.next()), 0, true); }
  for (let i = 0; i < (airless ? 120 : 900); i++) { const r = Math.min(airless ? 3.5 : 4.5, 1.2 / Math.sqrt(1 - d.next())); stamp(r, r * (0.4 + 0.5 * d.next()), 0.8 * (d.next() - 0.6), false); }
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * v)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const at = y * n + x, sx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)], sy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]; px.set([byte(sx * 0.4), byte(sy * 0.4), byte(light[at] + 0.25 * (d.next() - 0.5)), 255], at * 4); }
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
