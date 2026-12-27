import { gstime, type SatRec } from 'satellite.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { cross, dot, minus, state, unit, type State } from '../../shared/encounter.ts';
import { hermite, sunKm } from '../../shared/orbit.ts';
import type { ObjectType, SpaceObject } from '../../shared/types.ts';
import { TYPES } from '../theme.ts';
import { gap } from '../ui/format.ts';
import { makeEarth, sharpen } from './earth.ts';

export const HALF = 60; // seconds shown either side of the closest moment
const NODES = 240, SPAN = (2 * HALF) / NODES;
const ink = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);

/** Slider position (-1 to 1) to seconds from the closest moment. The cube makes time crawl near the middle. */
export const toSeconds = (s: number) => HALF * (0.02 * s + 0.98 * s ** 3);

/** Simple stand-ins, one unit across. Real shapes are not in the catalog. */
function model(type: ObjectType) {
  const g = new THREE.Group(), color = ink(TYPES[type].color), add = (geo: THREE.BufferGeometry, tone = 1, x = 0) => { const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: color.clone().multiplyScalar(tone) })); m.position.x = x; g.add(m); };
  if (type === 'PAY') { add(new THREE.BoxGeometry(0.26, 0.26, 0.4), 1.7); add(new THREE.BoxGeometry(0.62, 0.02, 0.3), 1.2, 0.46); add(new THREE.BoxGeometry(0.62, 0.02, 0.3), 1.2, -0.46); }
  else if (type === 'R/B') add(new THREE.CylinderGeometry(0.17, 0.17, 1, 20), 1.2);
  else add(new THREE.TetrahedronGeometry(0.4, 0).scale(1, 0.45, 0.8), 1.5);
  return g;
}

/** Rides along with the first object, which stays at the centre. Everything is in km, relative to it, so metres stay sharp. */
export class EncounterScene {
  private renderer: THREE.WebGLRenderer;
  private back = new THREE.Scene();
  private front = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 1, 60000);
  private controls: OrbitControls;
  private earth = makeEarth(320);
  private a: THREE.Group; private b: THREE.Group;
  private pos = new Float32Array((NODES + 1) * 3); private vel = new Float32Array((NODES + 1) * 3);
  private trail: THREE.Line; private link: THREE.Line;
  private missLine: THREE.Line;
  private miss = [0, 0, 0];
  private tags: HTMLDivElement[];
  private light = new THREE.DirectionalLight(0xffffff, 3);
  private size = { w: 1, h: 1 };
  private zoom = 1;
  private side = 0; // width covered by the details panel
  private watch: ResizeObserver;

  constructor(private box: HTMLElement, pair: [SpaceObject, SpaceObject], private recs: [SatRec, SatRec], private t: number, missKm: number, private frameTime: () => number, private onGap: (km: number) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(ink('#26323a'));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    box.append(canvas);

    for (let k = 0; k <= NODES; k++) { const r = this.relative(-HALF + k * SPAN); this.pos.set(r.slice(0, 3), k * 3); this.vel.set(r.slice(3), k * 3); }
    this.miss = this.relative(0).slice(0, 3);
    const line = (data: Float32Array, color: string, opacity: number) => { const l = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3)), new THREE.LineBasicMaterial({ color: ink(color), transparent: true, opacity })); l.frustumCulled = false; this.front.add(l); return l; };
    line(this.pos, '#abbac0', 0.45);
    this.trail = line(this.pos.slice(), '#e3ebec', 1);
    this.link = line(new Float32Array(6), '#abbac0', 0.6);
    this.missLine = line(new Float32Array([0, 0, 0, ...this.miss]), '#e8302a', 1);
    this.a = model(pair[0].type); this.b = model(pair[1].type);
    this.front.add(this.a, this.b, this.light, new THREE.AmbientLight(0xffffff, 2.2));
    this.back.add(this.earth);
    sharpen(this.earth).catch(() => {}); // the coarse map stays if this can't load
    this.tags = [pair[0].name, pair[1].name, gap(missKm)].map((text, k) => { const d = document.createElement('div'); d.className = k === 2 ? 'tag tag-miss' : 'tag tag-pair'; d.textContent = text; box.append(d); return d; });

    // Look square on to the plane that holds both the path and the miss, tipped up enough to keep the Earth below.
    const at = state(recs[0], t)!, up = unit(at), v = unit(this.relative(0).slice(3)); let side = cross(v, this.miss);
    side = Math.hypot(...side) > 1e-9 ? unit(side) : cross(v, up);
    const sign = dot(side, up) < 0 ? -1 : 1, dir = new THREE.Vector3(...side.map((x, i) => x * sign + 0.35 * up[i] + 0.3 * v[i]));
    if (Math.abs(dot(dir.clone().normalize().toArray(), up)) > 0.9) dir.addScaledVector(new THREE.Vector3(...v), 0.6);
    this.cam.up.set(...up);
    this.cam.position.copy(dir.normalize());
    this.controls = new OrbitControls(this.cam, canvas);
    Object.assign(this.controls, { enablePan: false, enableZoom: false, enableDamping: true, dampingFactor: 0.09, maxPolarAngle: Math.PI * 0.55, minPolarAngle: 0.05 });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(4, Math.max(0.45, this.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    this.watch = new ResizeObserver(() => {
      this.size = { w: Math.max(1, box.clientWidth), h: Math.max(1, box.clientHeight) };
      this.renderer.setSize(this.size.w, this.size.h);
      this.cam.aspect = this.size.w / this.size.h;
      this.side = this.size.w > 760 ? 306 : 0;
      this.cam.setViewOffset(this.size.w, this.size.h, -this.side / 2, 0, this.size.w, this.size.h);
    });
    this.watch.observe(box);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** The second object as seen from the first, this many seconds from the closest moment. */
  private relative(sec: number): State {
    const ms = this.t + sec * 1000, a = state(this.recs[0], ms), b = state(this.recs[1], ms);
    if (!a || !b) throw new Error('orbit data does not reach this far');
    return minus(b, a);
  }

  private place(tag: HTMLElement, p: THREE.Vector3) {
    const v = p.clone().project(this.cam);
    tag.style.transform = `translate(${((v.x + 1) * 0.5 * this.size.w).toFixed(1)}px, ${((1 - v.y) * 0.5 * this.size.h).toFixed(1)}px)`;
  }

  private frame() {
    const sec = this.frameTime(), k = Math.min(NODES - 1, Math.max(0, Math.floor((sec + HALF) / SPAN))), u = (sec + HALF) / SPAN - k, n = k * 3;
    const p = [0, 1, 2].map((c) => hermite(this.pos.subarray(n), this.vel.subarray(n), this.pos.subarray(n + 3), this.vel.subarray(n + 3), c, u, SPAN));
    const b = new THREE.Vector3(...(p as [number, number, number])), far = b.length();
    this.onGap(far);

    // The view widens with the gap, so both objects always fit and the closing speed can be felt.
    const L = (far * 3.4 * this.zoom) / Math.min(1, (this.size.w - this.side) / this.size.h);
    this.controls.update();
    this.cam.position.setLength(L);
    this.a.scale.setScalar(L * 0.075); this.b.scale.setScalar(L * 0.075);
    this.b.position.copy(b);
    this.a.lookAt(new THREE.Vector3(...this.vel.subarray(n, n + 3)));
    this.b.lookAt(b.clone().add(new THREE.Vector3(...this.vel.subarray(n, n + 3))));

    const trail = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    (trail.array as Float32Array).set(this.pos);
    trail.setXYZ(k + 1, b.x, b.y, b.z); trail.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, k + 2);
    const link = this.link.geometry.attributes.position as THREE.BufferAttribute;
    link.setXYZ(1, b.x, b.y, b.z); link.needsUpdate = true;

    const ms = this.t + sec * 1000, at = state(this.recs[0], ms)!, s = sunKm(ms), sun = new THREE.Vector3(s.x, s.y, s.z).normalize();
    this.earth.position.set(-at[0], -at[1], -at[2]);
    this.earth.rotation.z = gstime(new Date(ms));
    this.earth.material.uniforms.sun.value.copy(sun);
    this.light.position.copy(sun).multiplyScalar(L);

    this.renderer.clear();
    this.cam.near = 5; this.cam.far = 60000; this.cam.updateProjectionMatrix();
    this.renderer.render(this.back, this.cam);
    this.renderer.clearDepth();
    this.cam.near = L * 0.02; this.cam.far = L * 400; this.cam.updateProjectionMatrix();
    this.renderer.render(this.front, this.cam);

    this.place(this.tags[0], new THREE.Vector3()); this.place(this.tags[1], b);
    const m = new THREE.Vector3(...(this.miss as [number, number, number])), clear = m.length() / L > 0.12;
    this.missLine.visible = m.length() / L > 0.02;
    this.tags[2].hidden = !clear;
    this.place(this.tags[2], m.multiplyScalar(0.5));
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.watch.disconnect(); this.controls.dispose();
    for (const s of [this.front, this.back]) s.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    this.earth.material.uniforms.map.value.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss(); // browsers allow only about 16 at once
    this.box.replaceChildren();
  }
}
