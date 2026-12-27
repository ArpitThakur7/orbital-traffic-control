import * as THREE from 'three';
import { EARTH_KM } from '../../shared/orbit.ts';
import { NO_ORBIT, type History } from '../../shared/history.ts';
import { TYPES, TYPE_KEYS } from '../theme.ts';
import { BEHIND } from './space.ts';

const TAU = 2 * Math.PI, SEGMENTS = 24;
/** Repeatable scatter: the same launch always gets the same plane. */
const spin = (n: number, salt: number) => { const x = Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453; return (x - Math.floor(x)) * TAU; };

/** Every tracked object since 1957. The graphics card works out who is up on a given day and where, so 71,000 of them cost almost nothing here. */
export class Swarm {
  scene = new THREE.Scene();
  uniforms = {
    eye: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() }, day: { value: 0 }, clock: { value: 0 }, rate: { value: 300 }, trail: { value: 0.1 }, segs: { value: 1 }, dotSize: { value: 2 }, gain: { value: 1 },
    hotA: { value: -1 }, hotB: { value: -1 }, heat: { value: 0 }, colors: { value: TYPE_KEYS.map((k) => new THREE.Color(TYPES[k].color)) },
  };
  private lines = new THREE.InstancedBufferGeometry(); private dots = new THREE.InstancedBufferGeometry(); private born: Uint16Array;

  constructor(h: History) {
    const order = Uint32Array.from(h.born.keys()).filter((i) => h.tilt[i] !== NO_ORBIT).sort((a, b) => h.born[a] - h.born[b]), n = order.length, km = (v: number) => (v < 60000 ? v : 60000 + (v - 60000) * 100);
    const size = (i: number) => EARTH_KM + (km(h.high[i]) + km(h.low[i])) / 2, group = (i: number) => h.launch[i] * 4 + h.type[i], sums = new Map<number, [number, number]>();
    for (const i of order) { const s = sums.get(group(i)) ?? [0, 0]; s[0] += size(i); s[1]++; sums.set(group(i), s); }
    const life = new Float32Array(n * 2), orbit = new Float32Array(n * 4), seat = new Float32Array(n * 4), who = new Float32Array(n * 2);
    order.forEach((i, j) => {
      const s = sums.get(group(i))!, mean = s[0] / s[1], own = size(i), pace = Math.abs(own / mean - 1) < 0.06 ? mean : own; // things launched together keep together at first
      life.set([h.born[i], h.gone[i]], j * 2);
      orbit.set([km(h.low[i]), km(h.high[i]), (h.tilt[i] * Math.PI) / 18000, 631.3482 / pace ** 1.5], j * 4); // radians a second
      seat.set([spin(h.launch[i], 1), spin(h.launch[i], 2), spin(i, 3), spin(i, 4)], j * 4);
      who.set([h.launch[i], h.type[i]], j * 2);
    });
    this.born = Uint16Array.from(order, (i) => h.born[i]);
    const steps = new Float32Array(SEGMENTS * 2 * 3); for (let k = 0; k < SEGMENTS; k++) { steps[k * 6] = k; steps[k * 6 + 3] = k + 1; }
    this.lines.setAttribute('position', new THREE.BufferAttribute(steps, 3)); this.dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    for (const [name, data, width] of [['life', life, 2], ['orbit', orbit, 4], ['seat', seat, 4], ['who', who, 2]] as const) { const a = new THREE.InstancedBufferAttribute(data, width); this.lines.setAttribute(name, a); this.dots.setAttribute(name, a); }
    const material = (points: boolean) => new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec2 life, who; attribute vec4 orbit, seat; varying vec3 vC; uniform vec3 sun, colors[4]; uniform float day, clock, rate, trail, segs, dotSize, gain, hotA, hotB, heat; ${BEHIND}
        const float R = ${EARTH_KM.toFixed(3)};
        void main(){
          gl_Position = vec4(9., 9., 9., 1.); vC = vec3(0.); ${points ? 'gl_PointSize = 1.;' : ''}
          float age = day - life.x, over = (day - life.y) / (rate * .55); // over: how far through burning up, 0 to 1
          if (age < 0. || over > 1.) return;
          bool burning = over > 0.;
          // SATCAT keeps only the last orbit of what has fallen, so its height comes from how long it still had left.
          float low = orbit.x, high = orbit.y;
          if (life.y < 65000.) { float x = log(max(0., life.y - day) + 1.), left = 173. + 36.5 * x + 1.93 * x * x; low = max(low, left * .97); high = max(high, left); }
          if (burning) low = high = 105. - 45. * over;
          float a = R + (low + high) * .5, e = (high - low) / (2. * a);
          // New arrivals start in a knot, string out along the orbit, then the planes turn apart.
          float along = smoothstep(0., 110., age), apart = who.y > 1.5 ? smoothstep(20., 1100., age) : .02;
          float node = seat.x + (seat.w - 3.14159) * apart, w = seat.w * along, k = position.x / segs;
          float M = seat.y - w + orbit.w * clock + (seat.z - 3.14159) * (.012 + along) - k * trail * (burning ? .5 : 1.);
          float E = M + e * sin(M); for (int i = 0; i < 5; i++) E -= (E - e * sin(E) - M) / (1. - e * cos(E));
          vec2 q = vec2(a * (cos(E) - e), a * sqrt(1. - e * e) * sin(E));
          q = mat2(cos(w), sin(w), -sin(w), cos(w)) * q;
          vec3 p = vec3(cos(node) * q.x - sin(node) * cos(orbit.z) * q.y, sin(node) * q.x + cos(node) * cos(orbit.z) * q.y, sin(orbit.z) * q.y);
          vec3 at = p - eye; if (behind(at)) return;
          float b = dot(p, sun), light = b > 0. ? 1. : smoothstep(R - 20., R + 40., sqrt(max(0., dot(p, p) - b * b)));
          float fresh = exp(-age / (rate * .45)), hot = heat * (abs(who.x - hotA) < .5 || abs(who.x - hotB) < .5 ? 1. : 0.) * (who.y > 1.5 ? 1. : 0.);
          vec3 c = colors[int(who.y + .5)] * mix(.3, 1., light) * gain * (.7 + .5 * fract(seat.z * 7.));
          c += vec3(1., .93, .8) * fresh * 2.6; c = mix(c, vec3(1., .58, .22) * 3.4, hot);
          if (burning) c = mix(vec3(1., .5, .15), vec3(1., .16, .03), over) * 9. * (1. - over);
          ${points ? 'gl_PointSize = dotSize * (burning ? 2. : 1. + fresh * 1.3 + hot * .35); vC = c * 2.6;' : 'vC = c * (1. - k) * (1. - k);'}
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * at, 1.);
        }`,
      fragmentShader: points ? 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }' : 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
    });
    const l = new THREE.LineSegments(this.lines, material(false)), d = new THREE.Points(this.dots, material(true)); l.frustumCulled = d.frustumCulled = false; this.scene.add(l, d);
  }

  /** up: how many are in orbit. Few objects get long curved trails and big heads; a crowd gets short ones. */
  set(day: number, up: number, px: number) {
    let lo = 0, hi = this.born.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.born[m] > day) hi = m; else lo = m + 1; }
    const crowd = Math.min(1, Math.log10(Math.max(1, up)) / 4.4), u = this.uniforms, segs = Math.max(1, Math.round(SEGMENTS * (1 - crowd) ** 1.2));
    u.day.value = day; u.trail.value = 1.5 * (1 - crowd) ** 1.6 + 0.045; u.segs.value = segs; u.dotSize.value = px * (6.5 - 4.6 * crowd); u.gain.value = 2.2 - 1.45 * crowd;
    this.lines.instanceCount = this.dots.instanceCount = lo; this.lines.setDrawRange(0, segs * 2);
  }

  dispose() { this.scene.traverse((o) => { if (o instanceof THREE.LineSegments || o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}
