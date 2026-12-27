import gsap from 'gsap';
import { gstime, propagate, type SatRec } from 'satellite.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EARTH_KM, sunKm } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';
import { clock } from '../clock.ts';
import { TYPES, TYPE_KEYS, calm } from '../theme.ts';
import { makeEarth } from './earth.ts';
import type { Feed } from './feed.ts';

const VERT = `
attribute vec3 p0, v0, p1, v1; attribute float kind, on;
uniform float u, h, px, rise; uniform vec3 colors[4]; varying vec3 vC;
void main() {
  float u2 = u*u, u3 = u2*u;
  vec3 p = (2.*u3-3.*u2+1.)*p0 + (u3-2.*u2+u)*h*v0 + (3.*u2-2.*u3)*p1 + (u3-u2)*h*v1;
  bool gone = on < .5 || dot(p0,p0) < 1. || dot(p1,p1) < 1.;
  p = mix(normalize(p) * ${EARTH_KM.toFixed(1)}, p, rise);
  vC = colors[int(kind)];
  vec4 m = modelViewMatrix * vec4(p, 1.);
  gl_Position = gone ? vec4(2., 2., 2., 1.) : projectionMatrix * m;
  gl_PointSize = px * clamp(52000. / -m.z, 1.9, 5.5);
}`;
const FRAG = 'varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(vC, smoothstep(.5,.32,d)); }';

export class Globe {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(38, 1, 50, 500000);
  private controls: OrbitControls;
  private earth = makeEarth();
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private orbit = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#e3ebec', transparent: true, opacity: 0.55 }));
  private seen = -1;
  private mask: Uint8Array;
  private selected = -1;
  private hovered = -1;
  private pointer: { x: number; y: number } | null = null;
  private orbitAt = 0;
  private tags: HTMLDivElement[];
  private size = { w: 1, h: 1 };
  private watch: ResizeObserver;
  private flight?: gsap.core.Tween;
  private tmp = [0, 0, 0];
  private v = new THREE.Vector3();

  constructor(private box: HTMLElement, private objects: SpaceObject[], private records: SatRec[], private feed: Feed, private onPick: (i: number) => void) {
    this.mask = new Uint8Array(objects.length).fill(1);
    const px = Math.min(devicePixelRatio, 2);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(px);
    this.renderer.setClearColor(new THREE.Color().setStyle('#26323a', THREE.LinearSRGBColorSpace));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the palette is used exactly as written
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    box.append(canvas);
    this.tags = ['tag', 'tag tag-selected'].map((c) => { const d = document.createElement('div'); d.className = c; d.hidden = true; box.append(d); return d; });

    this.cam.up.set(0, 0, 1);
    this.cam.position.set(17000, -15000, 10500);
    this.controls = new OrbitControls(this.cam, canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.09, minDistance: 7600, maxDistance: 160000 });
    this.controls.addEventListener('start', () => this.flight?.kill());

    const n = objects.length, attr = (name: string, size: number, usage: THREE.Usage) => this.geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(usage));
    for (const k of ['position', 'v0', 'p1', 'v1']) attr(k, 3, THREE.DynamicDrawUsage);
    this.geo.setAttribute('p0', this.geo.attributes.position);
    attr('kind', 1, THREE.StaticDrawUsage); attr('on', 1, THREE.DynamicDrawUsage);
    objects.forEach((o, i) => { this.geo.attributes.kind.array[i] = Math.max(0, TYPE_KEYS.indexOf(o.type)); });
    const color = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { u: { value: 0 }, h: { value: 1 }, px: { value: px }, rise: { value: calm() ? 1 : 0 }, colors: { value: TYPE_KEYS.map((t) => color(TYPES[t].color)) } } });
    const points = new THREE.Points(this.geo, this.mat);
    points.frustumCulled = this.orbit.frustumCulled = false;
    this.orbit.visible = false;
    this.scene.add(this.earth, points, this.orbit);

    canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') this.pointer = { x: e.offsetX, y: e.offsetY }; });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; });
    let down = [0, 0];
    canvas.addEventListener('pointerdown', (e) => { down = [e.offsetX, e.offsetY]; });
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.offsetX - down[0], e.offsetY - down[1]) > 5) return;
      const i = this.nearest(e.offsetX, e.offsetY, e.pointerType === 'touch' ? 24 : 10);
      if (i >= 0) this.onPick(i);
    });
    this.watch = new ResizeObserver(() => {
      this.size = { w: Math.max(1, box.clientWidth), h: Math.max(1, box.clientHeight) };
      this.renderer.setSize(this.size.w, this.size.h);
      this.cam.aspect = this.size.w / this.size.h;
      this.cam.fov = this.cam.aspect < 1 ? 38 / this.cam.aspect ** 0.8 : 38; // keep the whole Earth in view on tall screens
      this.cam.updateProjectionMatrix();
    });
    this.watch.observe(box);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setMask(mask: Uint8Array) {
    this.mask = mask;
    (this.geo.attributes.on.array as Float32Array).set(mask);
    this.geo.attributes.on.needsUpdate = true;
  }

  select(i: number, fly: boolean) {
    this.selected = i;
    this.orbitAt = 0;
    this.flight?.kill();
    if (i < 0 || !fly || !this.feed.position(i, this.tmp)) return;
    const from = this.cam.position.clone().normalize(), to = new THREE.Vector3(...(this.tmp as [number, number, number])), high = to.length();
    to.normalize();
    to.z = Math.max(-0.92, Math.min(0.92, to.z)); to.normalize(); // OrbitControls can't look straight down a pole
    const turn = new THREE.Quaternion().setFromUnitVectors(from, to), q = new THREE.Quaternion(), d0 = this.cam.position.length(), d1 = Math.max(high * 1.7, Math.min(d0, 26000));
    const s = { k: 0 };
    this.flight = gsap.to(s, { k: 1, duration: calm() ? 0 : 0.9, ease: 'power3.inOut', onUpdate: () => { this.cam.position.copy(from).applyQuaternion(q.identity().slerp(turn, s.k)).multiplyScalar(d0 + (d1 - d0) * s.k); } });
  }

  private project(i: number) {
    if (!this.feed.position(i, this.tmp)) return null;
    const [x, y, z] = this.tmp, c = this.cam.position, dx = x - c.x, dy = y - c.y, dz = z - c.z, len = Math.hypot(dx, dy, dz);
    // Hidden when the line of sight meets the Earth before it meets the object.
    const b = (c.x * dx + c.y * dy + c.z * dz) / len, disc = b * b - (c.lengthSq() - EARTH_KM ** 2), hidden = disc > 0 && -b - Math.sqrt(disc) < len && b < 0;
    this.v.set(x, y, z).project(this.cam);
    return this.v.z > 1 ? null : { x: (this.v.x + 1) * 0.5 * this.size.w, y: (1 - this.v.y) * 0.5 * this.size.h, hidden };
  }

  private nearest(x: number, y: number, radius: number) {
    let best = -1, bd = radius * radius;
    for (let i = 0; i < this.objects.length; i++) {
      if (!this.mask[i]) continue;
      const p = this.project(i);
      if (!p || p.hidden) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  private drawOrbit(t: number) {
    const rec = this.records[this.selected];
    this.orbit.visible = false;
    if (!rec) return;
    const period = ((2 * Math.PI) / rec.no) * 60e3, pts: number[] = [];
    for (let k = 0; k < 360; k++) { const s = propagate(rec, new Date(t + (k / 360) * period)); if (s) pts.push(s.position.x, s.position.y, s.position.z); }
    this.orbit.geometry.dispose();
    this.orbit.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.orbit.visible = pts.length > 3;
    this.orbitAt = t;
  }

  private frame() {
    const t = clock.now(), { feed, geo } = this, U = this.mat.uniforms;
    feed.update(t, clock.warp);
    if (feed.a && feed.b && feed.version !== this.seen) {
      if (this.seen < 0) gsap.to(U.rise, { value: 1, duration: calm() ? 0 : 1.6, ease: 'power3.out' });
      this.seen = feed.version;
      for (const [k, arr] of [['position', feed.a.pos], ['v0', feed.a.vel], ['p1', feed.b.pos], ['v1', feed.b.vel]] as const) { const at = geo.attributes[k] as THREE.BufferAttribute; at.array = arr; at.needsUpdate = true; }
    }
    U.u.value = feed.u; U.h.value = feed.gap;
    this.earth.rotation.z = gstime(new Date(t));
    const s = sunKm(t);
    (this.earth.material.uniforms.sun.value as THREE.Vector3).set(s.x, s.y, s.z).normalize();
    if (this.selected >= 0 && Math.abs(t - this.orbitAt) > 60e3) this.drawOrbit(t); else if (this.selected < 0) this.orbit.visible = false;
    this.controls.update();
    this.renderer.render(this.scene, this.cam);

    this.hovered = this.pointer ? this.nearest(this.pointer.x, this.pointer.y, 10) : -1;
    this.renderer.domElement.style.cursor = this.hovered >= 0 ? 'pointer' : 'grab';
    [this.hovered === this.selected ? -1 : this.hovered, this.selected].forEach((i, k) => {
      const tag = this.tags[k], p = i >= 0 ? this.project(i) : null;
      tag.hidden = !p || p.hidden;
      if (!p) return;
      if (tag.textContent !== this.objects[i].name) tag.textContent = this.objects[i].name;
      tag.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    });
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.flight?.kill();
    this.watch.disconnect();
    this.controls.dispose();
    this.geo.dispose(); this.mat.dispose(); this.orbit.geometry.dispose(); this.earth.geometry.dispose(); this.earth.material.uniforms.map.value.dispose(); this.earth.material.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.box.replaceChildren();
  }
}
