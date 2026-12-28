import { gstime } from 'satellite.js';
import * as THREE from 'three';
import { NEW, ROOM, type Happening } from '../../shared/engine.ts';
import { sunKm } from '../../shared/orbit.ts';
import { KINDS } from '../chain.ts';
import type { Live } from '../live.ts';
import { Outside } from './outside.ts';
import { BEHIND } from './space.ts';

const FLASHES = 96, WAY = 201;
const COLORS = [KINDS[0].color, KINDS[1].color, KINDS[2].color, KINDS[3].color];

/** Every object the engine is moving, drawn between its last two answers. */
class Swarm {
  scene = new THREE.Scene();
  uniforms = { eye: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() }, u: { value: 0 }, h: { value: 0 }, now: { value: 0 }, rate: { value: 60 }, dotSize: { value: 2 }, colors: { value: COLORS.map((c) => new THREE.Color(c)) } };
  private lines = new THREE.InstancedBufferGeometry(); private dots = new THREE.InstancedBufferGeometry(); private at: Record<'p0' | 'v0' | 'p1' | 'v1', THREE.InstancedBufferAttribute>; private kind = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2);
  private flash = new THREE.BufferGeometry(); private lit = 0; private ways: THREE.Line[];

  constructor() {
    const make = () => new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.at = { p0: make(), v0: make(), p1: make(), v1: make() };
    this.lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3)); this.dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    for (const g of [this.lines, this.dots]) { for (const k of ['p0', 'v0', 'p1', 'v1'] as const) g.setAttribute(k, this.at[k]); g.setAttribute('kind', this.kind); g.instanceCount = 0; }
    const glow = { uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending };
    const material = (points: boolean) => new THREE.ShaderMaterial({
      ...glow,
      vertexShader: `attribute vec3 p0, v0, p1, v1; attribute vec2 kind; varying vec3 vC; uniform vec3 sun, colors[4]; uniform float u, h, now, rate, dotSize; ${BEHIND}
        void main(){
          gl_Position = vec4(9., 9., 9., 1.); vC = vec3(0.); ${points ? 'gl_PointSize = 1.;' : ''}
          if (dot(p0, p0) < 1. || dot(p1, p1) < 1.) return;
          float u2 = u * u, u3 = u2 * u; vec3 p = (2. * u3 - 3. * u2 + 1.) * p0 + (u3 - 2. * u2 + u) * h * v0 + (3. * u2 - 2. * u3) * p1 + (u3 - u2) * h * v1, v = mix(v0, v1, u);
          float r = length(p), k = position.x; p -= v * k * .032 * min(r, 45000.) / max(.5, length(v)); // a short tail, back along the way it came
          vec3 at = p - eye; if (behind(at)) return;
          float b = dot(p, sun), light = b > 0. ? 1. : smoothstep(6358., 6418., sqrt(max(0., dot(p, p) - b * b))), hot = kind.x > 2.5 ? exp(-max(0., now - kind.y) / max(90., rate * 2.5)) : 0.;
          vec3 c = colors[int(kind.x + .5)] * mix(.32, 1., light) * (kind.x > 2.5 ? 1.05 : .72) + vec3(1., .72, .4) * hot * 2.2;
          ${points ? 'gl_PointSize = dotSize * (1. + hot * .7) * clamp(15000. / length(at), .8, 2.6); vC = c * 2.6;' : 'vC = c * (1. - k) * (1. - k);'}
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.);
        }`,
      fragmentShader: points ? 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }' : 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
    });
    this.flash.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLASHES * 3), 3)).setAttribute('when', new THREE.BufferAttribute(new Float32Array(FLASHES * 2).fill(-1e9), 2));
    const flash = new THREE.Points(this.flash, new THREE.ShaderMaterial({
      ...glow,
      vertexShader: `attribute vec2 when; varying float vHot; uniform float now, rate, dotSize; ${BEHIND} void main(){ gl_Position = vec4(9., 9., 9., 1.); gl_PointSize = 1.; vHot = 0.; float s = (now - when.x) / max(20., rate); vec3 at = position - eye; if (s < 0. || s > 1.6 || behind(at)) return; vHot = when.y * exp(-3. * s); gl_PointSize = dotSize * (12. + 60. * when.y * (1. - exp(-6. * s))); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.); }`,
      fragmentShader: 'varying float vHot; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4((vec3(1., .82, .6) * exp(-r * r * 60.) * 40. + vec3(1., .5, .2) * pow(max(0., 1. - r), 3.) * 2.2) * vHot, 1.); }',
    }));
    // The way ahead of the chosen object, and the way it would go after the push being planned.
    this.ways = ['#e3ebec', '#ffb454'].map((color, i) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(WAY * 3), 3)).setAttribute('along', new THREE.BufferAttribute(Float32Array.from({ length: WAY }, (_, k) => k), 1));
      return new THREE.Line(g, new THREE.ShaderMaterial({ ...glow, uniforms: { eye: this.uniforms.eye, color: { value: new THREE.Color(color) } }, vertexShader: `attribute float along; varying float vK; varying float vHide; ${BEHIND} void main(){ vec3 at = position - eye; vK = along; vHide = behind(at) ? 1. : 0.; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.); }`, fragmentShader: `varying float vK, vHide; uniform vec3 color; void main(){ if (vHide > .5${i ? ' || fract(vK * .5) > .6' : ''}) discard; gl_FragColor = vec4(color * ${i ? '1.5' : '.75'}, 1.); }` }));
    });
    for (const o of [new THREE.LineSegments(this.lines, material(false)), new THREE.Points(this.dots, material(true)), flash, ...this.ways]) { o.frustumCulled = false; this.scene.add(o); }
    this.way(0, null); this.way(1, null);
  }

  private send(a: THREE.BufferAttribute, data: ArrayLike<number>) { (a.array as Float32Array).set(data); a.clearUpdateRanges(); a.addUpdateRange(0, data.length); a.needsUpdate = true; }
  /** The engine's last two answers. */
  frames({ a, b }: Live) { this.send(this.at.p0, a!.pos); this.send(this.at.v0, a!.vel); this.send(this.at.p1, b!.pos); this.send(this.at.v1, b!.vel); this.lines.instanceCount = this.dots.instanceCount = Math.min(a!.n, b!.n); }
  crowd({ type, born }: Live) { const d = this.kind.array as Float32Array; for (let i = 0; i < type.length; i++) { d[i * 2] = type[i]; d[i * 2 + 1] = born[i]; } this.kind.clearUpdateRanges(); this.kind.addUpdateRange(0, type.length * 2); this.kind.needsUpdate = true; }
  boom(h: Happening, seconds: number) { const i = this.lit++ % FLASHES, p = this.flash.attributes.position as THREE.BufferAttribute, w = this.flash.attributes.when as THREE.BufferAttribute; p.setXYZ(i, h.at[0], h.at[1], h.at[2]); w.setXY(i, seconds, h.kind === 'burn' ? 0.12 : Math.min(1, 0.4 + h.pieces / 2500)); p.needsUpdate = w.needsUpdate = true; }
  way(k: 0 | 1, pts: Float32Array | null) { const g = this.ways[k].geometry, p = g.attributes.position as THREE.BufferAttribute; this.ways[k].visible = !!pts; if (!pts) return; (p.array as Float32Array).set(pts); p.needsUpdate = true; g.setDrawRange(0, pts.length / 3); }
  dispose() { this.scene.traverse((o) => { if (o instanceof THREE.Line || o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}

/** The live world, seen from outside. Drag to turn, scroll to come closer, click something to choose it. */
export class LiveView extends Outside {
  /** The object the camera stays with, or -1. */
  follow = -1; chosen = -1; private swarm: Swarm; private seen = -1; private known = -1; private az = 0.9; private el = 0.35; private far = 23000; private at = [0, 0, 0]; private pointer: { x: number; y: number } | null = null; private hovered = -1; private looked = 0; private tags: HTMLDivElement[]; private visit: number[] | null = null;

  constructor(box: HTMLElement, private live: Live, onBeat: () => void, private onPick: (i: number) => void) {
    const swarm = new Swarm(), sun = sunKm(Date.now()); super(box, swarm, { length: Infinity, dayAt: (t) => t, timeAt: (d) => d }, onBeat); this.swarm = swarm; this.az = Math.atan2(sun.y, sun.x) + 0.75; // mostly the sunlit side
    this.tags = ['tag', 'tag tag-selected'].map((c) => { const d = document.createElement('div'); d.className = c; d.hidden = true; box.append(d); return d; });
    const c = this.canvas; let down = [0, 0];
    c.addEventListener('pointermove', (e) => { this.pointer = e.pointerType === 'touch' ? null : { x: e.offsetX, y: e.offsetY }; }); c.addEventListener('pointerleave', () => { this.pointer = null; });
    c.addEventListener('pointerdown', (e) => { down = [e.offsetX, e.offsetY]; });
    // The stage takes hold of the pointer, so where the release happened is worked out from the page.
    box.addEventListener('pointerup', (e) => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (Math.hypot(x - down[0], y - down[1]) > 5) return; const i = this.nearest(x, y, e.pointerType === 'touch' ? 26 : 12); if (i >= 0) this.onPick(i); });
  }

  /** Turns to a place and stays there, or lets go. */
  goTo(at: number[] | null) { this.visit = at; if (at) { this.follow = -1; this.look.toAz = this.look.toEl = 0; } }
  stay(i: number) { this.follow = i; this.visit = null; if (i >= 0) this.look.toAz = this.look.toEl = 0; }
  boom(h: Happening) { this.swarm.boom(h, (h.t - this.live.start) / 1000); }
  ways(a: Float32Array | null, b: Float32Array | null) { this.swarm.way(0, a); this.swarm.way(1, b); }
  /** Which way the camera looks from, in radians round the Earth. */
  get facing() { return this.az + this.look.az; }

  protected turn(dt: number) { this.live.beat(dt); const s = sunKm(this.live.t || Date.now()), t = new Date(this.live.t || Date.now()); this.sun.set(s.x, s.y, s.z).normalize(); this.clock = gstime(t) / 7.2921159e-5; }
  protected stand(_: number, dt: number) {
    this.idle = 0; // the camera stays put unless it follows something
    const on = this.follow >= 0 && this.live.place(this.follow, this.at) ? this.at : this.visit, z = this.look.zoom, r = on ? Math.hypot(on[0], on[1], on[2]) : 0;
    const az = on ? Math.atan2(on[1], on[0]) : this.az, el = on ? Math.asin(on[2] / r) * 0.96 : this.el, far = on ? r + 5200 * z * z : 23000 * z, pull = this.still ? 1 : 1 - Math.exp(-dt * 4), turn = Math.atan2(Math.sin(az - this.az), Math.cos(az - this.az));
    // Close behind a followed object, keep up with it exactly once the camera has caught it.
    this.az += turn * pull; this.el += (el - this.el) * pull; this.far += (far - this.far) * pull;
    return { far: 0, az: this.az, el: this.el, exact: on ? this.far : this.far / this.open };
  }

  protected paint(_day: number, _dt: number, eye: number[], px: number) {
    const { live, swarm } = this, u = swarm.uniforms, { h, u: part } = live.step; if (!live.a || !live.b) return;
    if (live.version !== this.seen) { this.seen = live.version; swarm.frames(live); } if (live.crowd !== this.known) { this.known = live.crowd; swarm.crowd(live); }
    u.eye.value.set(eye[0], eye[1], eye[2]); u.sun.value.copy(this.sun); u.u.value = part; u.h.value = h; u.now.value = (live.t - live.start) / 1000; u.rate.value = live.rate; u.dotSize.value = px * 2;
    if (this.pointer && performance.now() - this.looked > 120) { this.looked = performance.now(); this.hovered = this.nearest(this.pointer.x, this.pointer.y, 12); this.canvas.style.cursor = this.hovered >= 0 ? 'pointer' : ''; } else if (!this.pointer) this.hovered = -1;
    [this.hovered === this.chosen ? -1 : this.hovered, this.chosen].forEach((i, k) => { const tag = this.tags[k], p = i >= 0 && live.place(i, this.spot) ? this.project(this.spot) : null; tag.hidden = !p; if (!p) return; const name = live.type[i] === NEW ? 'New debris' : live.names[i]; if (tag.textContent !== name) tag.textContent = name; tag.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`; });
  }

  private spot = [0, 0, 0];
  private nearest(x: number, y: number, radius: number) { let best = -1, bd = radius * radius; const n = this.live.b?.n ?? 0; for (let i = 0; i < n; i++) { if (!this.live.place(i, this.spot)) continue; const p = this.project(this.spot); if (!p) continue; const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; }
}
