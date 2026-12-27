import * as THREE from 'three';
import { BURNED, pace as lap, type Run } from '../../shared/chain.ts';
import { MU } from '../../shared/decay.ts';
import { pacing } from '../../shared/history.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import { KINDS, chapters } from '../chain.ts';
import { FAST, Outside } from './outside.ts';
import { BEHIND } from './space.ts';

const NEAR = 21000, HOLD = 4.4; // km from the Earth's centre; seconds the story stays with a crash
/** How fast the Earth's bulge swings an orbit round, in radians a day. */
const swing = (a: number, e: number, tilt: number) => (-1.5 * 1.08262668e-3 * Math.sqrt(MU / a ** 3) * (EARTH_KM / (a * (1 - e * e))) ** 2) * Math.cos(tilt) * 86400;

/** Every object of one possible future. The graphics card works out who is up on a given day and where. */
class Flock {
  scene = new THREE.Scene();
  uniforms = { eye: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() }, day: { value: 0 }, days: { value: 1 }, clock: { value: 0 }, rate: { value: 400 }, dotSize: { value: 2 }, gain: { value: 1 }, colors: { value: KINDS.map((k) => new THREE.Color(k.color)) } };
  private lines = new THREE.InstancedBufferGeometry(); private dots = new THREE.InstancedBufferGeometry(); private born: Float32Array;

  constructor({ record: r, crashes }: Run, days: number, timeAt: (day: number) => number) {
    const n = r.n, life = new Float32Array(n * 4), orbit = new Float32Array(n * 4), seat = new Float32Array(n * 4), who = new Float32Array(n * 4), size = (i: number) => EARTH_KM + (r.low[i] + r.high[i]) / 2, shape = (i: number) => (r.high[i] - r.low[i]) / (2 * size(i));
    this.uniforms.days.value = days; this.born = r.born;
    for (let i = 0; i < n; i++) {
      const w = lap(size(i)), made = r.crash[i] >= 0, parent = made ? crashes[r.crash[i]].a : i, far = (km: number) => Math.min(km, 60000);
      life.set([r.born[i], Math.min(r.gone[i], 1e7), Math.min(r.loose[i], 1e7), +(r.endLow[i] === BURNED)], i * 4); orbit.set([far(r.low[i]), far(r.high[i]), far(r.endLow[i]), far(r.endHigh[i])], i * 4);
      // Pieces have to be where the crash is when it happens, so wind their place back by how far they will have gone round by then.
      seat.set([r.node[i], r.argp[i], (r.m[i] - (made ? ((w * timeAt(r.born[i]) * FAST) % (2 * Math.PI)) : 0)), w], i * 4);
      // A cloud's planes fan out because each piece swings round at its own rate. The rate they share is left out.
      who.set([r.type[i], made ? swing(size(i), shape(i), r.tilt[i]) - swing(size(parent), shape(parent), r.tilt[parent]) : 0, r.tilt[i], (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) + (made ? 0 : 2)], i * 4);
    }
    this.lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3)); this.dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    for (const [name, data] of [['life', life], ['orbit', orbit], ['seat', seat], ['who', who]] as const) { const a = new THREE.InstancedBufferAttribute(data, 4); this.lines.setAttribute(name, a); this.dots.setAttribute(name, a); }
    const material = (points: boolean) => new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 life, orbit, seat, who; varying vec3 vC; uniform vec3 sun, colors[4]; uniform float day, days, clock, rate, dotSize, gain; ${BEHIND}
        const float R = ${EARTH_KM.toFixed(3)};
        void main(){
          gl_Position = vec4(9., 9., 9., 1.); vC = vec3(0.); ${points ? 'gl_PointSize = 1.;' : ''}
          float age = day - life.x, over = (day - life.y) / (rate * .5); // over: how far through burning up, 0 to 1
          bool burnt = life.w > .5, made = who.w < 1.5, adrift = day >= life.z;
          if (age < 0. || over > (burnt ? 1. : 0.)) return;
          // Height between the start and the end of its fall. The air is e times thicker every 60 km or so, so most of the fall comes last.
          float f = adrift ? clamp((day - life.z) / max(1., min(life.y, days) - life.z), 0., 1.) : 0., low = mix(orbit.x, orbit.z, f), high = mix(orbit.y, orbit.w, f);
          if (burnt) { low = 120. + 60. * log(1. + (1. - f) * (exp(min(60., (orbit.x - 120.) / 60.)) - 1.)); high = low + (orbit.y - orbit.x) * (1. - f); }
          if (over > 0.) low = high = 105. - 45. * over;
          float a = R + (low + high) * .5, e = (high - low) / (2. * a), k = position.x;
          // New pieces start in a knot, string out along the orbit within weeks, then the planes turn apart over months.
          float along = made ? (who.w - .5) * 6.28319 * smoothstep(0., 45., age) : 0., node = seat.x + who.y * age;
          float M = seat.z + seat.w * clock + along - k * (made ? .05 : .035);
          float E = M + e * sin(M); for (int i = 0; i < 5; i++) E -= (E - e * sin(E) - M) / (1. - e * cos(E));
          vec2 q = vec2(a * (cos(E) - e), a * sqrt(1. - e * e) * sin(E));
          q = mat2(cos(seat.y), sin(seat.y), -sin(seat.y), cos(seat.y)) * q;
          vec3 p = vec3(cos(node) * q.x - sin(node) * cos(who.z) * q.y, sin(node) * q.x + cos(node) * cos(who.z) * q.y, sin(who.z) * q.y);
          vec3 at = p - eye; if (behind(at)) return;
          float b = dot(p, sun), light = b > 0. ? 1. : smoothstep(R - 20., R + 40., sqrt(max(0., dot(p, p) - b * b)));
          bool fresh = who.x > 2.5; float hot = fresh ? exp(-age / (rate * .8)) : 0.;
          vec3 c = colors[fresh ? 3 : who.x > 1.5 ? 2 : adrift || who.x > .5 ? 1 : 0] * mix(.32, 1., light) * gain * (.7 + .5 * fract(who.w * 7.)) * (fresh ? 1.5 : 1.);
          c += vec3(1., .72, .4) * hot * 3.;
          if (over > 0.) c = mix(vec3(1., .5, .15), vec3(1., .16, .03), over) * 7. * (1. - over);
          ${points ? 'gl_PointSize = dotSize * (over > 0. ? 1.8 : 1. + hot * .8); vC = c * 2.6;' : 'vC = c * (1. - k) * (1. - k);'}
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.);
        }`,
      fragmentShader: points ? 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }' : 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
    });
    const l = new THREE.LineSegments(this.lines, material(false)), d = new THREE.Points(this.dots, material(true));
    // A flash where each crash happens.
    const flash = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(crashes.flatMap((c) => c.at)), 3)).setAttribute('when', new THREE.BufferAttribute(Float32Array.from(crashes.flatMap((c) => [c.day, Math.min(1, 0.35 + c.pieces / 2500)])), 2));
    const f = new THREE.Points(flash, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec2 when; varying float vHot; uniform float day, rate, dotSize; ${BEHIND} void main(){ gl_Position = vec4(9., 9., 9., 1.); gl_PointSize = 1.; vHot = 0.; float s = (day - when.x) / rate; vec3 at = position - eye; if (s < 0. || s > 1.4 || behind(at)) return; vHot = when.y * exp(-3.4 * s); gl_PointSize = dotSize * (10. + 46. * when.y * (1. - exp(-7. * s))); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.); }`,
      fragmentShader: 'varying float vHot; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4((vec3(1., .82, .6) * exp(-r * r * 60.) * 40. + vec3(1., .5, .2) * pow(max(0., 1. - r), 3.) * 2.2) * vHot, 1.); }',
    }));
    for (const o of [l, d, f]) { o.frustumCulled = false; this.scene.add(o); }
  }

  set(day: number, px: number) {
    let lo = 0, hi = this.born.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.born[m] > day) hi = m; else lo = m + 1; }
    this.uniforms.day.value = day; this.uniforms.dotSize.value = px * 2; this.uniforms.gain.value = 0.72; this.lines.instanceCount = this.dots.instanceCount = lo;
  }
  dispose() { this.scene.traverse((o) => { if (o instanceof THREE.LineSegments || o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}

/** A hundred years of one possible future, seen from outside. */
export class Cascade extends Outside {
  readonly chapters: number[]; private flock: Flock; private tail = 0; private az = NaN; private el = 0.3; private near = 0;
  constructor(box: HTMLElement, private run: Run, days: number, onBeat: (day: number) => void) {
    const told = chapters(run), tempo = pacing(days, told.map((i) => run.crashes[i].day), 0.55, 3.4, 55), flock = new Flock(run, days, tempo.timeAt);
    super(box, flock, tempo, onBeat); this.flock = flock; this.chapters = told;
  }

  /** Places follow the film's own clock, so that pieces start where the crash is. Once the film is over, things keep circling. */
  protected turn(dt: number) { if (!this.playing && !this.still && this.T >= this.pace.length) this.tail += dt; else if (this.T < this.pace.length) this.tail = 0; this.clock = (this.T + this.tail) * FAST; }

  /** Turns to face each crash the story stops at, and moves in. */
  protected stand(_: number, dt: number) {
    let az = 0.9 + this.T * 0.0075, el = 0.3, near = 0; const drift = az;
    for (const i of this.chapters) { const c = this.run.crashes[i], t = this.T - this.pace.timeAt(c.day), g = THREE.MathUtils.smoothstep(t, -2.2, -0.6) * (1 - THREE.MathUtils.smoothstep(t, HOLD - 1.4, HOLD)); if (g > near) { near = g; az = Math.atan2(c.at[1], c.at[0]) + 0.3; el = Math.asin(c.at[2] / Math.hypot(...c.at)) * 0.75 + 0.08; } }
    if (near < 0.05 && !Number.isNaN(this.az)) az = this.az + 0.0075 * dt; // stay where the last one left us
    if (Number.isNaN(this.az)) this.az = drift;
    const pull = this.still ? 1 : 1 - Math.exp(-dt * 2.4); this.az += Math.atan2(Math.sin(az - this.az), Math.cos(az - this.az)) * pull; this.el += (el - this.el) * pull; this.near += (near - this.near) * pull;
    return { far: NEAR * (1 - 0.2 * this.near), az: this.az, el: this.el };
  }

  protected paint(day: number, _: number, eye: number[], px: number, rate: number) {
    const u = this.flock.uniforms; u.eye.value.set(eye[0], eye[1], eye[2]); u.sun.value.copy(this.sun); u.clock.value = this.clock; u.rate.value = Math.max(8, rate); this.flock.set(day, px);
  }
}
