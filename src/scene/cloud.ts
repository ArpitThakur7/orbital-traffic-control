import * as THREE from 'three';
import { DAY } from '../../shared/decay.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import { TIMES, type Sim } from '../workers/breakup.ts';
import { BEHIND } from './space.ts';

const TAU = 2 * Math.PI, MU = 398600.4418;
/** The film's clock is stretched so that a thousandth of a second and fifty years both fit: t = 1 ms x sinh(s). */
export const T0 = 1e-3;
export const timeOf = (s: number) => T0 * Math.sinh(s);
export const markOf = (t: number) => Math.asinh(t / T0);

/**
 * Real time up to `until`, then a steady turn per step of the film's clock. Without this, a year per second would be a flicker.
 * Which orbits the pieces are on, and which have burned up, always follow real time.
 */
const eased = (until: number) => { const s0 = markOf(until); return (s: number, t: number) => (s < s0 ? t : until * (1 + s - s0)); };
const lap = eased(9000), drift = eased(4 * DAY), turn = eased(40 * DAY);

/** Every piece as a glowing head with a short trail, placed in double precision and measured from the camera. */
export class Cloud {
  scene = new THREE.Scene();
  up = 0;
  private pos: Float32Array; private info: Float32Array; private lines: THREE.LineSegments; private heads: THREE.Points; private geo = new THREE.BufferGeometry();
  uniforms = { eye: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() }, fade: { value: 0 }, dotSize: { value: 1 }, trail: { value: 1 } };

  constructor(private sim: Sim) {
    const n = sim.n;
    this.pos = new Float32Array(n * 6); this.info = new Float32Array(n * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)).setAttribute('info', new THREE.BufferAttribute(this.info, 3).setUsage(THREE.DynamicDrawUsage));
    const shared = (points: boolean) => new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      // info: which cloud, how bright, how far through burning up (0 when not burning)
      vertexShader: `attribute vec3 info; varying vec4 vC; uniform vec3 sun; uniform float fade, dotSize, trail; ${BEHIND}
        void main(){
          vec3 p = eye + position; float b = dot(p, sun), day = b > 0. ? 1. : smoothstep(${(EARTH_KM - 20).toFixed(1)}, ${(EARTH_KM + 40).toFixed(1)}, sqrt(max(0., dot(p, p) - b * b)));
          vec3 c = mix(vec3(1., .66, .3), vec3(.42, .72, 1.), info.x) * mix(.16, 1., day) * info.y;
          float hot = info.z; c = hot > 0. ? mix(vec3(1., .52, .16), vec3(1., .2, .04), hot) * 16. * (1. - hot) : c;
          vC = vec4(c * fade, 1.);
          ${points ? 'gl_PointSize = dotSize * (hot > 0. ? 2.6 : 1.) * (.8 + .45 * info.y); vC.rgb *= 3.2;' : 'if (gl_VertexID % 2 == 1) vC.rgb *= 0.; vC.rgb *= trail;'}
          gl_Position = behind(position) ? vec4(9., 9., 9., 1.) : projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        }`,
      fragmentShader: points ? 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vC.rgb * smoothstep(.5, .1, d), 1.); }' : 'varying vec4 vC; void main(){ gl_FragColor = vC; }',
    });
    this.lines = new THREE.LineSegments(this.geo, shared(false));
    // Heads are every other point of the same buffer.
    const heads = new THREE.BufferGeometry(); for (const k of ['position', 'info']) heads.setAttribute(k, this.geo.attributes[k]);
    heads.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i * 2), 1));
    this.heads = new THREE.Points(heads, shared(true));
    this.lines.frustumCulled = this.heads.frustumCulled = false;
    this.scene.add(this.lines, this.heads);
  }

  /** Where a piece's parent would be if nothing had happened: the point the camera rides along with. */
  static parentAt(sim: Sim, which: 0 | 1, s: number, t: number, out: Float64Array) {
    const p = sim.parents[which]; place(out, p.a, p.e, p.i, p.raan + p.raanRate * turn(s, t), p.argp + p.argpRate * turn(s, t), p.m + p.n * lap(s, t));
  }

  /** Where one piece is: position (km) and velocity (km/s). False once it has burned up. */
  where(i: number, s: number, t: number, idle: number, out: Float64Array) {
    const { sim } = this, K = TIMES.length; if (t >= sim.end[i]) return false;
    let k = 0; while (k < K - 2 && TIMES[k + 1] <= t) k++;
    const u = Math.min(1, Math.max(0, (t - TIMES[k]) / (TIMES[k + 1] - TIMES[k]))), at = i * K + k, p = sim.parents[sim.from[i]], slow = turn(s, t), lerp = (v: Float32Array) => v[at] + (v[at + 1] - v[at]) * u;
    place(out, lerp(sim.a), lerp(sim.e), sim.inc[i], sim.raan0[i] + lerp(sim.raan) + p.raanRate * slow, sim.argp0[i] + lerp(sim.argp) + p.argpRate * slow, sim.m0[i] + p.n * (lap(s, t) + idle) + (sim.n0[i] - p.n) * drift(s, t));
    return true;
  }
  /** The piece drawn nearest a point on screen. See Film.pick. */
  nearest(near: (x: number, y: number, z: number) => number, within: number) {
    let best = -1, least = within; for (let i = 0; i < this.sim.n; i++) { const j = i * 6; if (this.pos[j] > 1e8) continue; const d = near(this.pos[j], this.pos[j + 1], this.pos[j + 2]); if (d < least) { least = d; best = i; } } return best;
  }

  /** wide: 0 when the camera rides with the wreck, 1 when it looks at the whole Earth. reach: trail length in km when wide. */
  update(s: number, t: number, idle: number, eye: Float64Array, ride: Float64Array, wide: number, reach: number) {
    const { sim, pos, info } = this, K = TIMES.length, x = new Float64Array(6);
    let k = 0; while (k < K - 2 && TIMES[k + 1] <= t) k++;
    const u = Math.min(1, Math.max(0, (t - TIMES[k]) / (TIMES[k + 1] - TIMES[k]))), go = lap(s, t) + idle, spread = drift(s, t), slow = turn(s, t), local = 0.09 * t, far = reach / 7.5;
    this.up = 0;
    for (let i = 0; i < sim.n; i++) {
      const at = i * K + k, p = sim.parents[sim.from[i]], end = sim.end[i], j = i * 6;
      let burn = 0;
      if (t >= end) { burn = (s - markOf(end)) / 0.14; if (burn >= 1) { pos.fill(1e9, j, j + 6); info[j + 1] = info[j + 4] = 0; continue; } burn = Math.max(0.001, burn); } else this.up++;
      const lerp = (v: Float32Array) => v[at] + (v[at + 1] - v[at]) * u;
      let a = lerp(sim.a), e = lerp(sim.e);
      if (burn) { a = EARTH_KM + 105 - 50 * burn; e = 0; }
      place(x, a, e, sim.inc[i], sim.raan0[i] + lerp(sim.raan) + p.raanRate * slow, sim.argp0[i] + lerp(sim.argp) + p.argpRate * slow, sim.m0[i] + p.n * go + (sim.n0[i] - p.n) * spread);
      const back = burn ? 95 : (1 - wide) * local + wide * far, own = burn ? 0 : 1 - wide;
      for (let c = 0; c < 3; c++) { pos[j + c] = x[c] - eye[c]; pos[j + 3 + c] = pos[j + c] - (x[3 + c] - own * ride[3 + c]) * back; }
      // Bigger pieces catch more light, and tumbling makes each one wink.
      const wink = 0.55 + 0.75 * Math.abs(Math.sin(i * 1.7 + (s * 9 + idle * 0.004) * (0.4 + (i % 7) * 0.13))), glow = wink * Math.min(1.9, 0.5 + sim.size[i] * 2.2);
      info[j] = info[j + 3] = sim.from[i]; info[j + 1] = info[j + 4] = glow; info[j + 2] = info[j + 5] = burn;
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.info.needsUpdate = true;
  }

  dispose() { this.geo.dispose(); this.heads.geometry.dispose(); (this.lines.material as THREE.Material).dispose(); (this.heads.material as THREE.Material).dispose(); }
}

function place(out: Float64Array, a: number, e: number, i: number, raan: number, argp: number, m: number) {
  const M = m % TAU; let E = M + e * Math.sin(M);
  for (let k = 0; k < (e < 0.05 ? 2 : 5); k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const cE = Math.cos(E), sE = Math.sin(E), b = Math.sqrt(1 - e * e), X = a * (cE - e), Y = a * b * sE, w = Math.sqrt(MU / a) / (1 - e * cE), VX = -w * sE, VY = w * b * cE;
  const cr = Math.cos(raan), sr = Math.sin(raan), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(argp), sw = Math.sin(argp);
  const px = cr * cw - sr * sw * ci, py = sr * cw + cr * sw * ci, pz = sw * si, qx = -cr * sw - sr * cw * ci, qy = -sr * sw + cr * cw * ci, qz = cw * si;
  out[0] = X * px + Y * qx; out[1] = X * py + Y * qy; out[2] = X * pz + Y * qz; out[3] = VX * px + VY * qx; out[4] = VX * py + VY * qy; out[5] = VX * pz + VY * qz;
}
