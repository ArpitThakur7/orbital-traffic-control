import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { dice, type Fragment } from '../../shared/breakup.ts';
import { YEAR } from '../../shared/decay.ts';
import { cross, dot, unit, type V3 } from '../../shared/encounter.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import type { Crash } from '../lab.ts';
import { calm } from '../theme.ts';
import { YEARS, type Sim } from '../workers/breakup.ts';
import { Cloud, markOf, timeOf } from './cloud.ts';
import { makePiece, makeWreck, type Wreck } from './craft.ts';
import { SUN, Space } from './space.ts';

export const FIRST = -9.2, LAST = markOf(YEARS * YEAR);
// The edit: seconds of film, and where the crash clock stands then. Time brakes into the impact, then runs away.
const CUT: [number, number][] = [[0, FIRST], [5, -4], [8.5, -1.1], [10, 0], [13.5, 2.1], [18, 5], [23, 8.2], [29, 11.4], [36, 14.2], [44, 16.7], [54, 19.5], [64, 22.4], [76, 25.3], [92, LAST]];
export const LENGTH = CUT.at(-1)![0];
/** A smooth curve through these points that never runs backward. */
export function curve(points: [number, number][]) {
  const last = points.length - 1, slope = points.map((_, i) => { const g = (k: number) => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0]); return i === 0 ? g(0) : i === last ? g(last - 1) : (2 * g(i - 1) * g(i)) / (g(i - 1) + g(i) || 1); });
  return (x: number) => {
    if (x >= points[last][0]) return points[last][1];
    let i = 0; while (points[i + 1][0] <= x) i++;
    const h = points[i + 1][0] - points[i][0], u = Math.max(0, (x - points[i][0]) / h), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * points[i][1] + (u3 - 2 * u2 + u) * h * slope[i] + (3 * u2 - 2 * u3) * points[i + 1][1] + (u3 - u2) * h * slope[i + 1];
  };
}
/** Crash clock for a moment of film. */
export const markAt = curve(CUT);
export function filmAt(s: number) { let lo = 0, hi = LENGTH; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (markAt(m) < s) lo = m; else hi = m; } return (lo + hi) / 2; }

const smooth = THREE.MathUtils.smoothstep;

export const FINISH = {
  uniforms: { tDiffuse: { value: null }, exposure: { value: 0.3 }, flash: { value: 0 }, seed: { value: 0 }, sunAt: { value: new THREE.Vector3() }, aspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float exposure, flash, seed, aspect; uniform vec3 sunAt;
    vec3 film(vec3 x){ // ACES, fitted by Stephen Hill
      x = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * x;
      x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .432951) + .238081);
      return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * x, 0., 1.); }
    void main(){
      vec2 c = vUv - .5; float r = dot(c, c); vec2 split = c * r * .003;
      vec3 x = vec3(texture2D(tDiffuse, vUv - split).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + split).b);
      if (sunAt.z > 0.) { // what the Sun does inside a real lens: a faint star and a long horizontal streak
        vec2 q = (vUv - sunAt.xy) * vec2(aspect, 1.); float d = length(q), a = atan(q.y, q.x);
        x += sunAt.z * (vec3(1., .9, .75) * .5 * pow(abs(cos(a * 3. + .4)), 90.) / (1. + d * 26.) + vec3(.45, .65, 1.) * .7 * exp(-abs(q.y) * 260.) * exp(-abs(q.x) * 2.6));
      }
      x = film((x * exposure + flash * vec3(1., .93, .82)) * (1. - r * .75) * 1.5);
      x = mix(x * 12.92, 1.055 * pow(max(x, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, x));
      float g = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4(x + g * .028, 1.);
    }`,
};

export interface Look { az: number; el: number; zoom: number; toAz: number; toEl: number; toZoom: number }
/** Drag to look around, scroll or pinch to move closer. */
export function hold(c: HTMLElement, canvas: HTMLElement, k: Look, signal: AbortSignal) {
  const on = <K extends keyof HTMLElementEventMap>(n: K, f: (e: HTMLElementEventMap[K]) => void) => c.addEventListener(n, f, { signal, passive: false }), held = new Map<number, [number, number]>(), zoom = (by: number) => { k.toZoom = Math.min(3, Math.max(0.42, k.toZoom * by)); };
  let pinch = 0;
  on('pointerdown', (e) => { if (e.target !== canvas) return; c.setPointerCapture(e.pointerId); held.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
  on('pointermove', (e) => {
    const was = held.get(e.pointerId); if (!was) return;
    held.set(e.pointerId, [e.clientX, e.clientY]);
    if (held.size === 1) { k.toAz -= (e.clientX - was[0]) * 0.005; k.toEl = Math.min(1.3, Math.max(-1.3, k.toEl + (e.clientY - was[1]) * 0.004)); return; }
    const [p, q] = [...held.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (pinch) zoom(pinch / d); pinch = d;
  });
  for (const n of ['pointerup', 'pointercancel'] as const) on(n, (e) => { held.delete(e.pointerId); pinch = 0; });
  on('wheel', (e) => { if (e.target !== canvas) return; e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); });
}

/** Tells the last pass where the Sun is on screen, if it is in view and not behind the Earth. */
export function flare(f: Record<string, THREE.IUniform>, cam: THREE.PerspectiveCamera, sun: THREE.Vector3, e: ArrayLike<number>) {
  const v = sun.clone().multiplyScalar(1000).project(cam), b = -(e[0] * sun.x + e[1] * sun.y + e[2] * sun.z), hidden = b > 0 && e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - b * b < (EARTH_KM + 15) ** 2, front = sun.dot(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)) > 0;
  f.sunAt.value.set(v.x / 2 + 0.5, v.y / 2 + 0.5, front && !hidden && Math.abs(v.x) < 1.25 && Math.abs(v.y) < 1.25 ? 1 : 0); f.seed.value = performance.now() % 113; f.aspect.value = cam.aspect;
}

export interface Beat { s: number; t: number; rate: number; up: number; ended: boolean; /** Height (km) and speed (km/s) of the opened piece. */ one: { km: number; kms: number } | null }

export class Film {
  T = 0;
  playing = true;
  private renderer: THREE.WebGLRenderer; private composer: EffectComposer; private bloom: UnrealBloomPass; private finish: ShaderPass; private space: Space; private cloud: Cloud;
  private stage = new THREE.Scene(); private far = new THREE.PerspectiveCamera(38, 1, 1, 1e5); private near = new THREE.PerspectiveCamera(38, 1, 0.1, 1e6); private mid = new THREE.PerspectiveCamera(38, 1, 0.001, 1e6);
  private a: Wreck; private b: Wreck; private sunLight = new THREE.DirectionalLight(0xffffff, SUN); private burst = new THREE.PointLight(0xffc890, 0, 0, 2);
  private fx: { points: THREE.Object3D[]; t: { value: number }; s: { value: number }; px: { value: number } };
  private along: V3; private side: V3; private up: V3; private hit: THREE.Vector3; private sun = new THREE.Vector3(); private home: THREE.Vector3; private az0: number;
  private look: Look = { az: 0, el: 0, zoom: 1, toAz: 0, toEl: 0, toZoom: 1 };
  private idle = 0; private last = performance.now(); private still = calm(); private watch: ResizeObserver; private off = new AbortController(); private dead = false;
  private ride = new Float64Array(6); private eye = new Float64Array(3);
  size = { w: 1, h: 1 };
  /** Pixels covered on the right, so the picture centres itself in what is left. */
  covered = 0;
  private shift = 0; private slow = 0; private scale = 1;
  /** The opened piece, if any, and how far the camera has flown to it: 0 to 1. */
  private one: { i: number; shard: ReturnType<typeof makePiece>; since: number; from: { p: THREE.Vector3; q: THREE.Quaternion } } | null = null; private close = 0; private shelf = new THREE.Scene(); private lamp = new THREE.DirectionalLight(0xfff4e6, SUN); private at = new Float64Array(6); private tag = document.createElement('div');

  constructor(private box: HTMLElement, private crash: Crash, private sim: Sim, private onBeat: (b: Beat) => void, private onPick: (i: number) => void) {
    const small = Math.min(innerWidth, innerHeight) < 700, r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // the last pass does its own film curve
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.setAttribute('aria-hidden', 'true'); box.append(r.domElement); this.tag.className = 'tag'; this.tag.hidden = true; box.append(this.tag);
    this.space = new Space(small, r.capabilities.getMaxAnisotropy());
    this.cloud = new Cloud(sim);

    const A = crash.a.orbit, B = crash.b.orbit;
    this.up = unit(A); this.side = unit(cross(A, [A[3], A[4], A[5]])); this.along = cross(this.side, this.up);
    const local = (v: ArrayLike<number>) => [dot(v, this.along), dot(v, this.side), dot(v, this.up)];
    this.hit = new THREE.Vector3(...(local([B[3] - A[3], B[4] - A[4], B[5] - A[5]]) as V3)).multiplyScalar(1000);
    // Film from the side, so the second object crosses the frame.
    this.az0 = Math.atan2(this.hit.y, -this.hit.x); let side = this.az0;
    // Pick the Sun's place in the sky and the side to film from together: light from the front and side, ground below in daylight, and a view toward the equator.
    // The real 2009 crash happened in the Earth's shadow; the Sun here is placed for the picture.
    const overhead = new THREE.Vector3(...this.up), side0 = this.az0; let best = -9;
    for (const flip of [0, Math.PI]) for (const z of [-0.39, 0, 0.39]) for (let h = 0; h < 6.28; h += 0.1) {
      this.az0 = side0 + flip;
      const v = this.offset(0, 0), sun = new THREE.Vector3(Math.cos(h) * Math.sqrt(1 - z * z), Math.sin(h) * Math.sqrt(1 - z * z), z), score = -3 * (sun.dot(v) - 0.42) ** 2 - 4 * (Math.min(0.42, sun.dot(overhead)) - 0.42) ** 2 + 0.25 * Math.sign(v.z * A[2]);
      if (score > best) { best = score; this.sun.copy(sun); side = this.az0; }
    }
    this.az0 = side;
    // From far away, sit where the edge of night crosses the Earth, on whichever side is nearer the crash.
    const wide = [1, -1].map((k) => { const a = Math.atan2(this.sun.y, this.sun.x) + k * 1.5; return new THREE.Vector3(Math.cos(a) * 0.93, Math.sin(a) * 0.93, 0.36 * Math.sign(A[2] || 1)).normalize(); });
    this.home = wide[0].dot(overhead) > wide[1].dot(overhead) ? wide[0] : wide[1];
    const S = local(this.sun.clone().add(this.offset(0, 0.3)).toArray()), tilt = Math.atan2(S[0], S[2]);
    const pieces: Fragment[] = Array.from({ length: sim.n }, (_, i) => ({ size: sim.size[i], am: sim.am[i], kg: 1, dv: [sim.dv[i * 3], sim.dv[i * 3 + 1], sim.dv[i * 3 + 2]], from: sim.from[i] as 0 | 1 }));
    const crater = (own: number, other: number) => (sim.whole || own <= other ? crash.overlap : Math.min(1, (other * crash.kms ** 2) / own)), junkScale = (k: number, craft: string) => (craft === 'junk' ? Math.min(3, Math.max(0.15, Math.cbrt(k / 12))) : 1);
    this.a = makeWreck(crash.a.craft, pieces.filter((p) => p.from === 0), local, crater(crash.a.kg, crash.b.kg), tilt);
    this.b = makeWreck(crash.b.craft, pieces.filter((p) => p.from === 1), local, crater(crash.b.kg, crash.a.kg), tilt, junkScale(crash.b.kg, crash.b.craft));
    this.b.group.children.forEach((m) => { (m as THREE.Mesh).castShadow = false; });
    this.b.group.rotation.set(0.5, 0.3, Math.atan2(this.hit.y, this.hit.x));
    const pivot = new THREE.Group(); pivot.add(this.a.group, this.b.group, this.burst, this.sunLight, this.sunLight.target);
    this.fx = effects(this.hit, small); pivot.add(...this.fx.points);
    pivot.matrixAutoUpdate = false; this.stage.add(pivot);

    const L = this.sunLight; L.castShadow = true; L.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    const reach = this.a.radius * 1.5; Object.assign(L.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 200 }); L.shadow.normalBias = 0.02; L.shadow.bias = -0.0004;
    L.position.set(...(local(this.sun.toArray()) as V3)).multiplyScalar(90);

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4 }), over = (s: THREE.Scene, c: THREE.Camera) => { const p = new RenderPass(s, c); p.clear = false; p.clearDepth = true; return p; };
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.space.scene, this.far)); this.composer.addPass(over(this.stage, this.near)); this.composer.addPass(over(this.cloud.scene, this.mid)); this.shelf.add(this.lamp, this.lamp.target); this.composer.addPass(over(this.shelf, this.near));
    this.composer.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.75, 6))); this.composer.addPass((this.finish = new ShaderPass(FINISH)));
    hold(box, r.domElement, this.look, this.off.signal);
    let down: [number, number] | null = null; const spot = (e: PointerEvent) => { const b = box.getBoundingClientRect(); return this.pick(e.clientX - b.left, e.clientY - b.top); };
    box.addEventListener('pointerdown', (e) => { down = e.target === r.domElement ? [e.clientX, e.clientY] : null; }, { signal: this.off.signal });
    box.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; const i = spot(e); if (i >= 0) this.onPick(i); }, { signal: this.off.signal });
    box.addEventListener('pointermove', (e) => { if (!e.buttons) r.domElement.style.cursor = e.target === r.domElement && spot(e) >= 0 ? 'pointer' : ''; }, { signal: this.off.signal });
    this.watch = new ResizeObserver(() => this.resize()); this.watch.observe(box); this.resize();
  }

  /** Loads the pictures, lets the craft reflect the real Earth below, then starts. */
  async start(at = 0) {
    await this.space.load();
    if (this.dead) return;
    this.T = at;
    this.aim(markAt(at), 0);
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam = new THREE.CubeCamera(1, 1e5, cube), pmrem = new THREE.PMREMGenerator(this.renderer);
    const A = this.crash.a.orbit; this.space.set(A, this.sun, this.crash.gmst); this.space.uniforms.disc.value = 0; // the Sun itself is a separate light
    cam.update(this.renderer, this.space.scene);
    this.stage.environment = pmrem.fromCubemap(cube.texture).texture; this.space.uniforms.disc.value = 1; cube.dispose(); pmrem.dispose();
    // Draw a moment of each act now, behind the curtain, or the film would stall while the graphics card gets each one ready.
    for (const T of [10.2, 22]) { this.T = T; this.frame(); } this.T = at;
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  seek(s: number) { this.T = filmAt(s); this.playing = false; }
  /** Flies the camera to one piece and holds the clock there. -1 goes back to the whole cloud. */
  open(i: number) {
    if (this.one) { this.one.shard.mesh.removeFromParent(); this.one.shard.dispose(); this.one = null; } if (i < 0) return;
    if (markAt(this.T) < 8) this.T = filmAt(markOf(60)); if (timeOf(markAt(this.T)) >= this.sim.end[i]) this.T = filmAt(markOf(Math.max(2, this.sim.end[i] * 0.5)));
    const shard = makePiece(this.sim.size[i], this.sim.am[i], i); this.shelf.add(shard.mesh); this.shelf.environment = this.stage.environment; this.shelf.environmentIntensity = 1.6; this.playing = false; this.close = 0; this.look.toZoom = 1; this.look.toEl = 0;
    this.one = { i, shard, since: performance.now(), from: { p: new THREE.Vector3(...this.eye), q: this.far.quaternion.clone() } };
  }
  private pick(x: number, y: number) {
    if (this.one || !this.cloud.scene.visible) return -1; const v = new THREE.Vector3(), e = this.eye, w = this.size;
    return this.cloud.nearest((a, b, c) => { const far = Math.hypot(a, b, c), g = -(a * e[0] + b * e[1] + c * e[2]) / far; if (g > 0 && far > g && e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - g * g < EARTH_KM ** 2) return 1e9; v.set(a, b, c).applyMatrix4(this.mid.matrixWorldInverse); if (v.z > 0) return 1e9; v.applyMatrix4(this.mid.projectionMatrix); return Math.hypot(((v.x + 1) / 2) * w.w - x, ((1 - v.y) / 2) * w.h - y); }, 13);
  }
  play(on: boolean) { if (on && this.T >= LENGTH) this.T = 0; this.playing = on; }

  private offset(az: number, el: number) {
    const a = this.az0 + az, c = Math.cos(el);
    return new THREE.Vector3().addScaledVector(new THREE.Vector3(...this.side), c * Math.cos(a)).addScaledVector(new THREE.Vector3(...this.along), c * Math.sin(a)).addScaledVector(new THREE.Vector3(...this.up), Math.sin(el));
  }

  private aim(s: number, dt: number) {
    const t = timeOf(s), k = this.look, ease = 1 - Math.exp(-dt * 6);
    k.az += (k.toAz - k.az) * ease; k.el += (k.toEl - k.el) * ease; k.zoom *= (k.toZoom / k.zoom) ** ease;
    this.shift += (this.covered - this.shift) * (this.still ? 1 : 1 - Math.exp(-dt * 5));
    const { w, h } = this.size, open = (w - this.shift) / h;
    for (const c of [this.far, this.near, this.mid]) c.setViewOffset(w, h, this.shift / 2, 0, w, h);
    if (s > 16 && !this.still && (this.playing || this.T >= LENGTH)) this.idle += dt * 260;
    Cloud.parentAt(this.sim, 0, s, t, this.ride);
    if (t < 0) { const back = Math.max(t, -20); for (let c = 0; c < 3; c++) this.ride[c] = this.crash.a.orbit[c] + this.crash.a.orbit[c + 3] * back; }

    const base = this.a.radius * 2.35, wide = smooth(s, 13, 16.8), D = (Math.hypot(base * (1 + 0.25 * smooth(-s, 1, 8)), 260 * Math.max(0, t) * (1 + 6 * smooth(s, 11, 14.4))) * k.zoom) / 1000 / Math.min(1, open * 0.85);
    const drift = this.still ? 0 : this.T * 0.0125, local = this.offset(k.az + drift - 0.25, Math.min(1.35, Math.max(-0.5, 0.36 + k.el)));
    const home = this.home.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), k.az + (this.still ? 0 : this.idle * 0.00009)), level = Math.asin(home.z), el = Math.min(1.45, Math.max(-1.45, level + k.el)), flat = Math.hypot(home.x, home.y) || 1;
    home.set((home.x / flat) * Math.cos(el), (home.y / flat) * Math.cos(el), Math.sin(el));
    const away = (23500 * k.zoom) / Math.min(1, open), up = new THREE.Vector3(...this.up).lerp(new THREE.Vector3(0, 0, 1), wide).normalize();
    const shake = this.still || s < 0 || s > 7 ? 0 : 0.012 * Math.exp(-s * 0.7), n = this.T * 31;
    // Swing out around the Earth, never through it.
    const from = new THREE.Vector3(...([0, 1, 2].map((c) => this.ride[c] + local.getComponent(c) * D) as V3)), start = from.length(), part = from.angleTo(home) * wide, axis = from.clone().cross(home).normalize();
    const high = from.applyAxisAngle(axis, part).setLength(start * (away / start) ** wide), p = wide ? high.toArray() : [0, 1, 2].map((c) => this.ride[c] + local.getComponent(c) * D), q = [0, 1, 2].map((c) => this.ride[c] * (1 - wide));
    this.eye.set(p);
    const face = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize().add(new THREE.Vector3(Math.sin(n), Math.sin(n * 1.3 + 1), Math.sin(n * 0.8 + 2)).multiplyScalar(shake)).normalize();
    const turn = new THREE.Matrix4().lookAt(new THREE.Vector3(), face, up);
    for (const c of [this.far, this.near, this.mid]) { c.quaternion.setFromRotationMatrix(turn); c.updateMatrixWorld(); }
    this.near.near = Math.max(0.02, D * 1000 * 0.03); this.near.updateProjectionMatrix();
    if (this.one) this.approach(s, t, dt);
    return { t, D, wide };
  }

  /** Puts the camera beside the opened piece, flying in along an arc that stays outside the Earth. */
  private approach(s: number, t: number, dt: number) {
    const one = this.one!, k = this.look; if (!this.cloud.where(one.i, s, t, this.idle, this.at)) { this.onPick(-1); return; }
    this.idle += this.still ? 0 : dt * 6; this.close = this.still ? 1 : Math.min(1, (performance.now() - one.since) / 2600);
    const p = new THREE.Vector3(this.at[0], this.at[1], this.at[2]), up = p.clone().normalize(), way = new THREE.Vector3(this.at[3], this.at[4], this.at[5]).normalize(), side = up.clone().cross(way).normalize(), size = this.sim.size[one.i], D = ((size * 2.6 + 0.02) * k.zoom) / 1000 / Math.min(1, ((this.size.w - this.shift) / this.size.h) * 0.9);
    // Stand on the sunny side, a little above, so the Earth fills the background.
    const az = k.az + (side.dot(this.sun) > 0 ? 0 : Math.PI) + 0.5, el = Math.min(1.4, Math.max(-1.2, 0.42 + k.el)), off = side.clone().multiplyScalar(Math.cos(az)).addScaledVector(way, Math.sin(az)).multiplyScalar(Math.cos(el)).addScaledVector(up, Math.sin(el)), goal = p.clone().addScaledVector(off, D);
    const u = this.close, ease = u * u * (3 - 2 * u), a = one.from.p, turnBy = a.angleTo(goal), axis = a.clone().cross(goal).normalize(), eye = ease < 1 ? a.clone().applyAxisAngle(axis, turnBy * ease).setLength(EARTH_KM + (a.length() - EARTH_KM) ** (1 - ease) * (goal.length() - EARTH_KM) ** ease) : goal; if (ease > 0.6) eye.lerp(goal, smooth(ease, 0.6, 1));
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, p, up)), look = one.from.q.clone().slerp(q, Math.min(1, ease * 1.8));
    this.eye.set(eye.toArray()); for (const c of [this.far, this.near, this.mid]) { c.quaternion.copy(look); c.updateMatrixWorld(); }
    const away = eye.distanceTo(p) * 1000; this.near.near = Math.max(0.002, Math.min(0.5, away * 0.05)); this.near.updateProjectionMatrix();
    const m = one.shard.mesh; m.position.copy(p).sub(eye).multiplyScalar(1000); m.visible = away < size * 4000; m.rotation.x += this.still ? 0 : dt * 0.22; m.rotation.y += this.still ? 0 : dt * 0.31;
    const b = p.dot(this.sun), lit = b > 0 || p.lengthSq() - b * b > EARTH_KM ** 2; this.lamp.position.copy(this.sun).multiplyScalar(10); this.lamp.intensity = lit ? SUN : 0.35;
  }

  private frame() {
    const now = performance.now(), wait = now - this.last, dt = Math.min(0.1, wait / 1000); this.last = now;
    // Under about 22 frames a second for a while: draw fewer pixels.
    this.slow = wait > 45 && wait < 400 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.8; this.slow = 0; this.resize(); }
    if (this.playing) { this.T += dt; if (this.T >= LENGTH) { this.T = LENGTH; this.playing = false; } }
    const s = markAt(this.T), { t, D, wide } = this.aim(s, dt), spun = 7.2921159e-5 * ((s < 16.7 ? t : timeOf(16.7) * (1 + s - 16.7)) + this.idle);
    this.space.set(this.eye, this.sun, this.crash.gmst + spun); this.space.uniforms.grainSeed.value = now % 97;
    const px = this.renderer.getPixelRatio();
    if (this.space.stars) (this.space.stars.material as THREE.ShaderMaterial).uniforms.scale.value = px;

    // The wreck, in metres around the camera.
    const show = s < 10.4 && !this.one; this.stage.visible = show; this.shelf.visible = !!this.one;
    if (show) {
      const pivot = this.stage.children[0], at = [0, 1, 2].map((c) => (this.ride[c] - this.eye[c]) * 1000);
      pivot.matrix.makeBasis(new THREE.Vector3(...this.along), new THREE.Vector3(...this.side), new THREE.Vector3(...this.up)).setPosition(at[0], at[1], at[2]); pivot.matrixWorldNeedsUpdate = true;
      this.a.uT.value = this.b.uT.value = t; this.b.group.position.copy(this.hit).multiplyScalar(t); this.b.group.visible = this.crash.b.kg > 0 && this.b.group.position.length() < D * 1000 * 60;
      if (s < 0) { this.a.group.rotation.set(0, 0, 0.05 * Math.sin(this.T * 0.2)); }
      this.fx.t.value = Math.max(0, t); this.fx.s.value = s; this.fx.px.value = this.size.h * px / (2 * Math.tan((this.near.fov * Math.PI) / 360));
      this.burst.intensity = s > 0 ? 5200 * Math.exp(-s * 2) * this.a.radius ** 2 * 0.06 : 0;
    }
    const u = this.cloud.uniforms; u.fade.value = smooth(s, 5.6, 8); u.eye.value.set(this.eye[0], this.eye[1], this.eye[2]); u.sun.value.copy(this.sun); u.dotSize.value = px * (1.8 + 1.1 * (1 - wide)); u.trail.value = 1.3;
    this.cloud.scene.visible = s > 5.6;
    if (s > 5.6) this.cloud.update(s, t, this.idle, this.eye, this.ride, wide, 420);
    if (this.one) { u.fade.value *= 1 - 0.8 * smooth(this.close, 0.7, 1); u.trail.value = 0; const p = new THREE.Vector3(this.at[0] - this.eye[0], this.at[1] - this.eye[1], this.at[2] - this.eye[2]).applyMatrix4(this.mid.matrixWorldInverse).applyMatrix4(this.mid.projectionMatrix); this.tag.style.transform = `translate(${Math.round(((p.x + 1) / 2) * this.size.w)}px, ${Math.round(((1 - p.y) / 2) * this.size.h)}px)`; this.tag.textContent = `Piece ${this.one.i + 1}`; } this.tag.hidden = !this.one || this.close > 0.9;

    const f = this.finish.uniforms; flare(f, this.far, this.sun, this.eye);
    f.flash.value = s > 0 && !this.still ? 0.95 * Math.exp(-s * 3.2) : 0; f.exposure.value = 0.3 + 0.1 * wide;
    this.composer.render();
    this.onBeat({ s, t, rate: this.playing ? (timeOf(markAt(Math.min(LENGTH, this.T + 0.05))) - t) / 0.05 : 0, up: s < 5.6 ? this.sim.n : this.cloud.up, ended: this.T >= LENGTH, one: this.one && { km: Math.hypot(this.at[0], this.at[1], this.at[2]) - EARTH_KM, kms: Math.hypot(this.at[3], this.at[4], this.at[5]) } });
  }

  private resize() {
    const w = Math.max(1, this.box.clientWidth), h = Math.max(1, this.box.clientHeight), ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.4e6 / (w * h))) * this.scale;
    this.size = { w, h };
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h); this.composer.setPixelRatio(ratio); this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    for (const c of [this.far, this.near, this.mid]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }

  dispose() {
    this.dead = true; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.off.abort();
    this.open(-1); this.a.dispose(); this.b.dispose(); this.cloud.dispose(); this.space.dispose(); this.stage.environment?.dispose();
    this.stage.traverse((o) => { if (o instanceof THREE.LineSegments || o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    this.composer.passes.forEach((p) => p.dispose()); this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.box.replaceChildren();
  }
}

/** Sparks, dust and the flash. All of it is vaporised or molten material, too small for the simulation, so it is drawn for looks. */
function effects(hit: THREE.Vector3, small: boolean) {
  const d = dice(77), t = { value: 0 }, s = { value: 0 }, px = { value: 1000 }, uniforms = { t, s, px }, add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const speed = (): THREE.Vector3 => { const v = new THREE.Vector3(...d.direction()), k = d.next(); return k < 0.45 ? v.multiplyScalar(250 + 3600 * d.next() ** 2.4) : v.multiplyScalar(1900 * d.next()).addScaledVector(hit, 0.06 + 0.9 * d.next() ** 1.7); };
  const n = small ? 2200 : 6500, v = new Float32Array(n * 6), k = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) { const q = speed(), heat = d.next(), len = 0.08 + d.next() * 0.3; for (const e of [0, 1]) { v.set([q.x, q.y, q.z], i * 6 + e * 3); k.set([e, heat, len], i * 6 + e * 3); } }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(v, 3)).setAttribute('k', new THREE.BufferAttribute(k, 3));
  const sparks = new THREE.LineSegments(g, new THREE.ShaderMaterial({ ...add, uniforms,
    vertexShader: 'attribute vec3 k; varying vec3 vC; uniform float t, s; void main(){ float age = clamp((s - .2) / (3.4 + 5. * k.y), 0., 1.), on = step(1e-7, t); vec3 hot = mix(vec3(1., .78, .5), mix(vec3(1., .42, .1), vec3(.75, .1, .02), k.y), sqrt(age)); vC = on * hot * 30. * pow(1. - age, 2.2) * (.25 + k.y) * (1. - k.x); gl_Position = projectionMatrix * modelViewMatrix * vec4(position * t * (1. - k.x * k.z), 1.); }',
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }' }));
  const m = small ? 50 : 130, dv = new Float32Array(m * 3), dk = new Float32Array(m);
  for (let i = 0; i < m; i++) { const q = speed().multiplyScalar(0.32); dv.set([q.x, q.y, q.z], i * 3); dk[i] = d.next(); }
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dv, 3)).setAttribute('k', new THREE.BufferAttribute(dk, 1)), new THREE.ShaderMaterial({ ...add, uniforms,
    vertexShader: 'attribute float k; varying vec4 vC; varying float vK; uniform float t, s, px; void main(){ vK = k; vec4 p = modelViewMatrix * vec4(position * t, 1.); float grow = .5 + length(position) * t * 1.1; gl_PointSize = min(900., px * grow / max(.1, -p.z)); float age = clamp((s - .3) / 8., 0., 1.); vC = vec4(mix(vec3(9., 3.6, 1.), vec3(1.25, 1.15, 1.05), smoothstep(0., .4, age)), step(1e-7, t) * .085 * pow(1. - age, 1.6)); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec4 vC; varying float vK; float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ vec2 q = gl_PointCoord - .5; float r = length(q) * 2., c = n(q * 6. + vK * 40.) * .6 + n(q * 14. + vK * 90.) * .4; gl_FragColor = vec4(vC.rgb * vC.a * smoothstep(1., .05, r) * c * c * 2.4, 1.); }` }));
  const flash = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)), new THREE.ShaderMaterial({ ...add, depthTest: false, uniforms,
    vertexShader: 'varying float vP; uniform float t, s, px; void main(){ vP = step(1e-7, t) * exp(-s * 2.); vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.); gl_PointSize = min(1000., px * 9. / max(1., -p.z)); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying float vP; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vP * (vec3(1., .9, .75) * 420. * exp(-r * 16.) + vec3(1., .5, .2) * 26. * exp(-r * 5.)) * smoothstep(1., .6, r), 1.); }' }));
  for (const o of [sparks, dust, flash]) o.frustumCulled = false;
  return { points: [dust, sparks, flash], t, s, px };
}
