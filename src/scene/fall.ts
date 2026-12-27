import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { dice, type Fragment } from '../../shared/breakup.ts';
import { ROW, airDensity, apart, frame, heightOf, toXYZ, type Fall } from '../../shared/entry.ts';
import { cross, type V3 } from '../../shared/encounter.ts';
import type { Zone } from '../../shared/impact.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import type { Scene } from '../impact.ts';
import { calm } from '../theme.ts';
import { makePiece, makeWreck, type Wreck } from './craft.ts';
import { FINISH, curve, flare, hold, type Look } from './film.ts';
import { SUN, Space } from './space.ts';
import { groundPicture, makeCloud, makeGlow, makeRock, makeSheath, makeShell, makeSpray, makeTrail, strikeUniforms } from './strike.ts';

const smooth = THREE.MathUtils.smoothstep, mix = THREE.MathUtils.lerp, V = (p: ArrayLike<number>) => new THREE.Vector3(p[0], p[1], p[2]);
/** Damage rings, from worst to mildest. */
export const HARM: Record<Zone['key'], string> = { crater: '#ffffff', flat: '#d0406a', homes: '#e8694a', burns: '#f39a4a', glass: '#f4c65a', rattle: '#efe3ae' };
const SOUND = 0.34; // km/s
export interface Beat { T: number; /** Seconds from the strike, or from when a falling object comes apart. */ t: number; km: number; kms: number; /** Distance the blast has reached over the ground, km. */ wave: number; act: string }

interface Shot { eye: THREE.Vector3; at: THREE.Vector3; up: THREE.Vector3 }
const between = (a: Shot, b: Shot, k: number, kEye = k): Shot => ({ eye: a.eye.clone().lerp(b.eye, kEye), at: a.at.clone().lerp(b.at, k), up: a.up.clone().lerp(b.up, k).normalize() });

/** One film of something falling to Earth: an asteroid, or a satellite and its parts. */
export class Drop {
  T = 0; playing = true; covered = 0; readonly length: number; readonly stops: [T: number, label: string][];
  private renderer: THREE.WebGLRenderer; private composer: EffectComposer; private bloom: UnrealBloomPass; private finish: ShaderPass; private space: Space; private hit = strikeUniforms();
  private stage = new THREE.Scene(); private local = new THREE.Group(); private cam = new THREE.PerspectiveCamera(38, 1, 0.001, 1e6); private sunLight = new THREE.DirectionalLight(0xfff1e0, SUN); private sun = new THREE.Vector3();
  private gz: THREE.Vector3; private E: THREE.Vector3; private N: THREE.Vector3; private U: THREE.Vector3; private way: THREE.Vector3; private side: THREE.Vector3;
  private look: Look = { az: 0, el: 0, zoom: 1, toAz: 0, toEl: 0, toZoom: 1 }; private last = 0; private slow = 0; private scale = 1; private shift = 0; private idle = 0; private still = calm(); private dead = false; private off = new AbortController(); private watch: ResizeObserver; private size = { w: 1, h: 1 };
  private play1: (T: number, dt: number) => { shot: Shot; beat: Beat; near: number; map: number }; private tags: { el: HTMLElement; at: THREE.Vector3 }[] = []; private wreck?: Wreck; private marks: { i: number; at: THREE.Vector3 }[] = []; private chosen: { at: THREE.Vector3; since: number } | null = null; private lastShot?: Shot; private mapOn = 0; private flash = 0;

  constructor(private box: HTMLElement, private scene: Scene, private onBeat: (b: Beat) => void, private onPick: (part: number) => void) {
    const small = Math.min(innerWidth, innerHeight) < 700, r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.domElement.setAttribute('aria-hidden', 'true'); box.append(r.domElement);
    this.space = new Space(small, r.capabilities.getMaxAnisotropy(), this.hit);
    const f = frame(scene.lat, scene.lon), h = scene.kind === 'rock' ? (scene.heading * Math.PI) / 180 : 0; this.E = V(f.east); this.N = V(f.north); this.U = V(f.up); this.gz = this.U.clone().multiplyScalar(EARTH_KM);
    this.way = scene.kind === 'rock' ? this.E.clone().multiplyScalar(Math.sin(h)).addScaledVector(this.N, Math.cos(h)) : V(scene.entry.broke.v).normalize();
    if (scene.kind === 'fall') this.way.addScaledVector(this.U, -this.way.dot(this.U)).normalize();
    this.side = V(cross(this.way.toArray(), this.U.toArray()));
    const u = this.hit; u.east.value.copy(this.E); u.north.value.copy(this.N); u.up0.value.copy(this.U); u.home.value.set(Math.sin((scene.lat * Math.PI) / 180), Math.cos((scene.lat * Math.PI) / 180));
    this.local.matrixAutoUpdate = false; this.sunLight.target.position.set(0, 0, 0); this.stage.add(this.local, this.sunLight, this.sunLight.target, new THREE.HemisphereLight(0x9ab8e0, 0x2a3a50, 1.4));
    const film = scene.kind === 'rock' ? this.rock(scene) : this.object(scene); this.play1 = film.step; this.length = film.length; this.stops = film.stops;

    const over = new RenderPass(this.stage, this.cam); over.clear = false; over.clearDepth = true;
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4 }));
    this.composer.addPass(new RenderPass(this.space.scene, this.cam)); this.composer.addPass(over); this.composer.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.75, 5))); this.composer.addPass((this.finish = new ShaderPass(FINISH)));
    hold(box, r.domElement, this.look, this.off.signal);
    let down: [number, number] | null = null;
    box.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }, { signal: this.off.signal });
    box.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || e.target !== r.domElement) return; const b = box.getBoundingClientRect(), hitAt = this.nearest(e.clientX - b.left, e.clientY - b.top); if (hitAt !== null) this.onPick(hitAt); }, { signal: this.off.signal });
    this.watch = new ResizeObserver(() => this.resize()); this.watch.observe(box); this.resize();
  }

  async start() {
    await this.space.load(); if (this.dead) return;
    const s = this.scene, wide = s.kind === 'rock' ? Math.min(2600, Math.max(140, this.reach * 9)) : Math.min(2600, Math.max(500, this.reach * 1.5)), close = s.kind === 'rock' ? Math.min(300, Math.max(9, this.reach * 1.5)) : 0;
    void this.picture('wide', s.lat, s.lon, wide); if (close && this.reach < 400) void this.picture('close', s.lat, s.lon, close);
    // Draw a moment of each act now, behind the curtain, or the film would stall while the graphics card gets each one ready.
    for (const T of [13.6, 15, 20]) { this.T = T; this.frame(); } this.T = 0;
    this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame());
  }
  private async picture(which: 'wide' | 'close', lat: number, lon: number, half: number) {
    const p = await groundPicture(lat, lon, half, which, this.off.signal); if (!p) return; if (this.dead) { p.texture.dispose(); return; }
    // Boxes are measured from the strike point.
    p.box.x += ((lon - this.scene.lon) * Math.PI) / 180; p.box.y += ((lat - this.scene.lat) * Math.PI) / 180;
    this.hit[which].value?.dispose(); this.hit[which].value = p.texture; this.hit[which === 'wide' ? 'wideBox' : 'closeBox'].value.copy(p.box); this.have[which] = 1;
  }

  seek(T: number) { this.T = Math.min(this.length, Math.max(0, T)); this.playing = false; this.chosen = null; }
  play(on: boolean) { if (on && this.T >= this.length) this.T = 0; this.playing = on; if (on) this.chosen = null; }
  /** Moves to where one part came down. */
  visit(lat: number, lon: number) {
    this.T = this.length; this.playing = false; this.look.toZoom = 1; this.chosen = { at: V(toXYZ(lat, lon, EARTH_KM)), since: performance.now() };
    void this.picture('close', lat, lon, 14);
  }

  private reach = 10; // km: how wide the main action is
  private tag(text: string, at: THREE.Vector3, color?: string) { const el = document.createElement('div'); el.className = 'tag'; el.textContent = text; if (color) el.style.borderLeft = `4px solid ${color}`; el.hidden = true; this.box.append(el); this.tags.push({ el, at }); }
  /** A spot on the ground this far and in this direction (radians, counter-clockwise from east) from the strike. */
  private spot(km: number, a: number) { const f = km / EARTH_KM; return this.U.clone().multiplyScalar(Math.cos(f)).addScaledVector(this.E, Math.sin(f) * Math.cos(a)).addScaledVector(this.N, Math.sin(f) * Math.sin(a)).multiplyScalar(EARTH_KM); }
  private above(half: number, at = this.gz): Shot { const up = at.clone().normalize(), n = this.N.clone(); return { eye: at.clone().addScaledVector(up, half * 3.1).addScaledVector(n, -half * 0.7), at, up: n }; }

  // ---- An asteroid -------------------------------------------------------------------------------------------------

  private rock(s: Extract<Scene, { kind: 'rock' }>) {
    const { hit, rock } = s, a = (rock.angle * Math.PI) / 180, fly = this.way.clone().multiplyScalar(Math.cos(a)).addScaledVector(this.U, -Math.sin(a)).normalize(), end = this.gz.clone().addScaledVector(this.U, hit.burst), wide = rock.wide / 1000, homes = s.zones.find((z) => z.key === 'homes')?.km ?? 0;
    const reach = (this.reach = Math.max(hit.burst * 1.15, Math.min(homes, hit.crater ? hit.crater * 5 : 1e9), hit.crater * 2.2, 6)), dug = hit.crater > 0;
    // Seconds before the strike at each distance back up the path. Slows down as the air gets thick.
    const back: [number, number, number][] = [[0, 0, hit.hits]], step = Math.max(0.02, 130 / Math.sin(a) / 700); for (let d = step, t = 0; d < 130 / Math.sin(a); d += step) { const v = Math.max(0.2, hit.at(hit.burst + d * Math.sin(a)).kms); t += step / v; back.push([t, d, v]); }
    const [tAir, dAir] = back.at(-1)!, where = (t: number) => { if (t <= -tAir) return { d: dAir + (-t - tAir) * rock.kms, v: rock.kms }; let lo = 0, hi = back.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (back[m][0] <= -t) lo = m; else hi = m; } const u = (-t - back[lo][0]) / (back[hi][0] - back[lo][0] || 1); return { d: mix(back[lo][1], back[hi][1], u), v: mix(back[lo][2], back[hi][2], u) }; };
    const T0 = 13, T1 = 27, T2 = dug && !hit.sea ? 34 : T1, T3 = T2 + 6, farWave = Math.min(16000, Math.max(reach * 2.4, (s.zones.find((z) => z.key === 'glass') ?? s.zones.at(-1))?.km ?? 0)), away = Math.min(3200, 40 * tAir * rock.kms) / rock.kms, clock = curve([[0, -tAir - away], [4, -tAir - away * 0.28], [6.2, -tAir * 0.95], [T0, 0]]);
    const tEnd = farWave / SOUND, t = (T: number) => (T <= T0 ? Math.min(0, clock(T)) : tEnd * Math.min(1, (T - T0) / (T1 - T0)) ** 1.7);
    // What there is to see.
    const { mesh, hot, front } = makeRock(rock), body = new THREE.Group(), sheath = makeSheath(), glow = makeGlow(), F = dug ? Math.max(hit.fireball, hit.crater * 0.7) : Math.max(hit.fireball * 1.3, reach * 0.09), toLocal = (p: THREE.Vector3) => { const q = p.clone().sub(this.gz); return new THREE.Vector3(q.dot(this.E), q.dot(this.N), q.dot(this.U)); };
    mesh.scale.setScalar(wide / 2); sheath.mesh.scale.setScalar(wide / 2); body.add(mesh, sheath.mesh, glow.points); this.stage.add(body); sheath.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), fly);
    const strongest = Math.max(...back.map(([, d, v]) => airDensity(hit.burst + d * Math.sin(a)) * v ** 3)), power = (d: number, v: number) => Math.min(1, (airDensity(hit.burst + d * Math.sin(a)) * v ** 3) / strongest) ** 0.3;
    const puffs = Array.from({ length: 900 }, (_, i) => { const u = (i / 900) ** 1.25 * Math.min(1, 95 / 130), row = back[Math.floor(u * (back.length - 1))]; return { at: toLocal(end.clone().addScaledVector(fly, -row[1])), t: -row[0], power: power(row[1], row[2]) * smooth(95 - hit.burst - row[1] * Math.sin(a), 0, 30) }; }).filter((p) => p.power > 0.02);
    const trail = makeTrail(puffs, reach * 0.011), sunL = new THREE.Vector3(), cloud = makeCloud(sunL), shell = makeShell(), spray = dug ? makeSpray(hit.fireball > 40 ? 9000 : Math.max(hit.crater * 5, hit.fireball * 6), hit.crater * 0.5, (s.heading * Math.PI) / 180) : null, low = !dug && hit.burst < 11 ? 1 : 0;
    trail.uniforms.cool.value = tEnd * 0.09; shell.uniforms.ground.value = -hit.burst; shell.uniforms.globe.value = EARTH_KM; cloud.mesh.scale.setScalar(F); cloud.mesh.position.z = hit.burst; cloud.uniforms.globe.value = EARTH_KM / F; cloud.uniforms.ground.value = -hit.burst / F; shell.mesh.position.z = hit.burst;
    this.local.add(trail.points, cloud.mesh, shell.mesh); if (spray) this.local.add(spray.lines);
    // Damage rings, worst first.
    const bearings = [1.3, -0.35, 0.5, -0.95, 0.95, -1.4]; s.zones.forEach((z, i) => { const c = new THREE.Color(HARM[z.key]); this.hit.ring.value[i] = z.km; this.hit.ringC.value[i].set(c.r, c.g, c.b).multiplyScalar(2.6); this.tag(`${z.label}, ${z.km < 10 ? z.km.toFixed(1) : Math.round(z.km).toLocaleString('en')} km`, this.spot(Math.min(z.km, 15000), bearings[i]), HARM[z.key]); });
    if (!dug) this.tag('Under the burst', this.gz);
    const u = this.hit, most = Math.max(...s.zones.filter((z) => z.key !== 'rattle').map((z) => z.km), 0) || s.zones.at(-1)?.km || reach, flat = s.zones.find((z) => z.key === 'flat')?.km ?? homes;
    u.atSea.value = cloud.uniforms.steam.value = hit.sea ? 1 : 0; u.holeDeep.value = Math.min(0.75, Math.max(0.34, (2 * hit.depth) / (hit.crater / 2 || 1)));
    const D = wide * 2.5, ground = (k: number): Shot => ({ eye: this.gz.clone().addScaledVector(this.side, reach * 2.5 * k).addScaledVector(this.way, reach * 1.1 * k).addScaledVector(this.U, reach * (dug ? 0.7 : 0.55) * k), at: this.gz.clone().addScaledVector(this.U, dug ? reach * 0.16 : hit.burst * 0.72), up: this.U }), map = this.above(Math.min(9000, most * 1.25));
    const pit: Shot = { eye: this.gz.clone().addScaledVector(this.side, hit.crater * 1.5).addScaledVector(this.way, hit.crater * 0.7).addScaledVector(this.U, hit.crater * 1.05), at: this.gz.clone(), up: this.U };
    const step1 = (T: number, dt: number) => {
      const now = t(T), { d, v } = where(Math.min(0, now)), at = end.clone().addScaledVector(fly, -d), high = hit.burst + d * Math.sin(a), x = T - T0, p = power(d, v) * smooth(130 - high, 0, 50), glowing = Math.min(1, (airDensity(high) * v ** 3) / 0.35) ** 0.38, round = smooth(T, 3.6, 7.4);
      const ride: Shot = { eye: at.clone().addScaledVector(fly, D * mix(-0.95, 0.5, round)).addScaledVector(this.side, D * mix(0.75, 1.15, round)).addScaledVector(this.U, D * 0.3), at: at.clone().addScaledVector(fly, D * mix(0.25, -0.3, round)), up: this.U };
      const w = smooth(T, 8.4, 12.2), wm = smooth(T, T2, T2 + 3.4), wp = T2 > T1 ? smooth(T, T1 - 1, T1 + 4) : 0; const from = ground(0.62 + 0.38 * smooth(T, T0, T1)); from.at.lerp(at, 1 - smooth(T, T0 - 2, T0)); let shot = between(ride, from, smooth(T, 8.4, 9.6), w ** 2.4); if (wp) shot = between(shot, pit, wp ** 0.7, 1 - (1 - wp) ** 1.6); if (wm) shot = between(shot, map, wm);
      body.visible = x < 0; mesh.rotation.set(T * 0.21, T * 0.33, 0.4); hot.value = glowing * 0.8; front.value.copy(fly).transformDirection(this.cam.matrixWorldInverse); sheath.uniforms.power.value = glowing; sheath.uniforms.clock.value = T; sheath.mesh.visible = glowing > 0.01; sheath.mesh.scale.setScalar((wide / 2) * hit.at(high).spread ** 0.8);
      const px = this.size.h * this.renderer.getPixelRatio(); glow.uniforms.power.value = p * 5 * smooth(w, 0.02, 0.4); glow.uniforms.px.value = Math.min(700, px * (0.02 + 0.2 * p * p)); body.userData.at = at;
      const tu = trail.uniforms; tu.t.value = now; tu.px.value = px / (2 * Math.tan((this.cam.fov * Math.PI) / 360)); tu.smoke.value = (1 - wm) * (1 - smooth(wp, 0, 0.4)); tu.light.value = 0.5 + 0.5 * smooth(T, T0, T1); trail.points.visible = w > 0.05 && wm < 1 && wp < 0.4; if (x > 0) tu.cool.value = tEnd * 0.09 + now * 0.05;
      const c = cloud.uniforms, on = x > 0 && wm < 1; cloud.mesh.visible = on;
      if (on) { c.age.value = x * 1.3; c.heat.value = Math.exp(-x / 3.4); c.size.value = 0.12 + 1.02 * (1 - Math.exp(-x * 1.5)) + x * 0.035; c.morph.value = smooth(x, 1.6, 6.5) * (dug || low ? 1 : 0.55); c.rise.value = (dug ? 0.25 : 0) + 3.1 * (1 - Math.exp(-x / 6)) * (dug || low ? 1 : 0.35); c.stem.value = dug || low ? smooth(x, 1.2, 4) : 0; c.skirt.value = dug ? 3.4 * (1 - Math.exp(-x / 2.4)) : 0; c.dim.value = 0.45 + 0.55 * smooth(T, T0, T1); c.fade.value = (1 - wm) * (1 - smooth(wp, 0.3, 0.85)); }
      const blast = Math.max(0, now) * SOUND + (x > 0 ? F * 0.5 * Math.min(1, x) : 0), wave = Math.sqrt(Math.max(0, blast * blast - hit.burst ** 2)); shell.mesh.visible = x > 0 && wp + wm < 0.5; shell.mesh.scale.setScalar(Math.max(1e-6, blast)); shell.uniforms.power.value = 2.6 * Math.exp(-blast / (reach * 1.1));
      if (spray) { spray.uniforms.x.value = x; spray.uniforms.power.value = 1 - wm; spray.lines.visible = x > 0 && x < 13; }
      u.wave.value = wave; u.waveOn.value = wave > 0 ? 1 : 0; u.hole.value = dug && x > 0 ? (hit.crater / 2) * Math.min(1, 0.2 + x * 0.5) : 0; u.molten.value = dug && x > 0 ? Math.exp(-x / 9) * Math.min(1, x) : 0; u.scar.value.set(dug || flat ? 1 : 0, Math.max(flat, hit.crater), 0, 0); u.lamp.value.set((x > 0 ? 60 * Math.exp(-x * 1.1) : 5 * p * w), Math.max(F * 0.6, x > 0 ? hit.burst : high), reach * 0.45); u.ringOn.value = u.clear.value = wm; u.wideOn.value = this.have.wide * smooth(w, 0.35, 0.9) * (most > 1500 ? 1 - wm : 1); u.closeOn.value = this.have.close * smooth(w, 0.35, 0.9);
      this.flash = x > 0 && !this.still ? 1.25 * Math.exp(-x * 2.6) : 0; this.sunAt(mix(mix(13, 27, wp), 48, wm), dt); sunL.set(this.sun.dot(this.E), this.sun.dot(this.N), this.sun.dot(this.U));
      const act = x < 0 ? (high > 130 ? 'space' : high > hit.cracks ? 'air' : 'cracks') : T < T1 - 0.5 ? (x < 2.5 ? 'hit' : 'blast') : T < T2 ? 'pit' : 'map';
      return { shot, near: x < 0 ? mix(D, reach, w ** 2.4) * 0.02 : reach * 0.004, map: wm, beat: { T, t: now, km: x < 0 ? high : 0, kms: x < 0 ? v : 0, wave, act } };
    };
    const stops: [number, string][] = [[0, 'In space'], [7.6, 'Hits the air'], [T0 + 0.35, dug ? 'Impact' : 'Burst'], [T0 + 7, 'Blast wave'], ...(T2 > T1 ? [[T1 + 5, 'Crater'] as [number, string]] : []), [T3, 'Damage map']];
    return { step: step1, length: T3, stops };
  }

  // ---- A satellite, a rocket or a loose piece ----------------------------------------------------------------------

  private object(s: Extract<Scene, { kind: 'fall' }>) {
    const { entry } = s, whole = entry.whole, drawn = (p: ArrayLike<number>) => { const r = Math.hypot(p[0], p[1], p[2]); return V(p).multiplyScalar((EARTH_KM + Math.max(0, heightOf(p))) / r); }, seat = { i: 0 };
    const on = (f: Fall, t: number) => { let i = Math.min(seat.i, f.steps - 2); if (f.path[i * ROW] > t) i = 0; while (i < f.steps - 2 && f.path[(i + 1) * ROW] <= t) i++; seat.i = i; const a = i * ROW, u = Math.min(1, Math.max(0, (t - f.path[a]) / (f.path[a + ROW] - f.path[a] || 1))), g = (k: number) => f.path[a + k] + (f.path[a + ROW + k] - f.path[a + k]) * u; return { p: [g(1), g(2), g(3)] as V3, v: g(4), T: g(5), kg: g(6) }; };
    const lead = [...entry.parts].sort((a, b) => b.kg - a.kg || b.seconds - a.seconds)[0], single = entry.parts.length === 1, down = entry.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.kg > 0), before = entry.broke.t, longest = Math.max(...entry.parts.map((p) => p.seconds)), spread = Math.max(40, ...down.map(({ p }) => apart(p, s)));
    this.reach = spread;
    const T0 = 9, T1 = 27, T2 = 33, clock = curve([[0, -before], [6, -before * 0.16], [T0, 0], [13, 5], [19, 45], [24, 150], [T1, Math.min(420, longest)], [T2, longest + 1]]);
    // Copies of a part drift apart as they fall. Real ones do too, pushed by winds this model leaves out.
    const d = dice(5), bits = entry.parts.flatMap((f, part) => Array.from({ length: Math.min(f.part.count, this.still ? 4 : 10) }, () => ({ f, part, x: d.normal(0, 1), y: d.normal(0, 1), z: d.normal(0, 1) }))), SEG = 14, lines = new LineSegmentsGeometry(), P = new Float32Array(bits.length * SEG * 6), C = new Float32Array(bits.length * SEG * 6);
    const paint = new LineMaterial({ vertexColors: true, linewidth: 1.8, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }), streaks = new LineSegments2(lines, paint); streaks.frustumCulled = false; this.stage.add(streaks); lines.setPositions(P); lines.setColors(C);
    const heads = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(bits.length * 3), 3)).setAttribute('color', new THREE.BufferAttribute(new Float32Array(bits.length * 3), 3)), dots = new THREE.Points(heads, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { px: { value: 1 } }, vertexShader: 'attribute vec3 color; varying vec3 vC; uniform float px; void main(){ vC = color; gl_PointSize = px * (3. + 5. * min(1.6, length(color) * .1)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * (exp(-r * r * 7.) * 1.6), 1.); }' })); dots.frustumCulled = false; this.stage.add(dots);
    const HOT = { aluminium: [1, 0.62, 0.34], titanium: [0.95, 0.88, 1], steel: [1, 0.5, 0.18], composite: [1, 0.42, 0.14], glass: [0.62, 1, 0.72] } as const;
    // The craft itself, until it comes apart: the same models the crash film uses.
    const kick = dice(8), shards: Fragment[] = Array.from({ length: 300 }, () => { const w = kick.direction(), k = 0.004 + 0.03 * kick.next(); return { size: 0.3, kg: 1, am: 0.1, dv: [w[0] * k, w[1] * k, w[2] * k], from: 0 }; }), wreck = (this.wreck = s.piece ? loose(s.piece) : makeWreck(s.craft, shards, (x) => x, 1, 0)), craft = new THREE.Group(), sheath = makeSheath(), glow = makeGlow(), radius = wreck.radius / 1000;
    wreck.group.scale.setScalar(0.001); wreck.group.traverse((o) => { o.castShadow = o.receiveShadow = false; }); sheath.mesh.scale.setScalar(radius * 0.8); sheath.uniforms.reach.value = 6; craft.add(wreck.group, sheath.mesh, glow.points); this.stage.add(craft); const turned = new THREE.Quaternion();
    this.marks = down.map(({ p, i }) => ({ i, at: V(toXYZ(p.lat, p.lon, EARTH_KM)) })); const rings = this.hit.ring.value; void rings;
    // Name the heaviest few, spaced out enough to read.
    const named: { lat: number; lon: number }[] = []; for (const { p } of [...down].sort((a, b) => b.p.kg - a.p.kg)) { if (named.length > 5 || named.some((q) => apart(p, q) < spread * 0.13)) continue; named.push(p); this.tag(p.part.count > 1 ? `${p.part.count} × ${p.part.name.toLowerCase()}` : p.part.name, V(toXYZ(p.lat, p.lon, EARTH_KM))); }
    const pins = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.marks.length * 3), 3)), spots = new THREE.Points(pins, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { px: { value: 1 }, on: { value: 0 }, clock: { value: 0 } }, vertexShader: 'uniform float px; void main(){ gl_PointSize = px * 26.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float on, clock; void main(){ float r = length(gl_PointCoord - .5) * 2., w = fract(clock * .5), core = smoothstep(.34, .22, r), rim = smoothstep(.1, .0, abs(r - w)) * (1. - w); gl_FragColor = vec4(vec3(2.6, 2.5, 2.2) * on, on * max(core, rim * .8)); }' })); spots.frustumCulled = false; this.stage.add(spots);
    const meet = drawn(on(lead, 0).p).sub(drawn(entry.broke.p)), map = this.above(spread * 1.25), D = radius * 3.4, up = V(entry.broke.p).normalize(), landing = this.gz;
    const step1 = (T: number, dt: number) => {
      const now = clock(T), x = T - T0, h = on(whole, Math.max(0, before + Math.min(0, now))), chase = on(lead, Math.max(0, now)), mid = drawn(chase.p), at = now < 0 ? drawn(h.p).add(meet) : mid.clone(), high = heightOf(h.p), heat = Math.min(1, (airDensity(high) * h.v ** 3) / 0.012) ** 0.5;
      const far = 0.004 + 46 * smooth(Math.log(Math.max(0, now) + 1), 1.1, 4.6), U2 = mid.clone().normalize();
      const ride: Shot = { eye: at.clone().addScaledVector(this.way, -D * 0.5).addScaledVector(this.side, D * 0.85).addScaledVector(up, D * 0.38), at: at.clone().addScaledVector(this.way, -radius * 0.4), up }, follow: Shot = { eye: mid.clone().addScaledVector(this.side, D * 0.9 + far).addScaledVector(this.way, -D * 0.5 + far * 0.55).addScaledVector(U2, D * 0.35 + far * 0.3), at: mid.clone().addScaledVector(this.way, -far * 0.22), up: U2 };
      const wm = smooth(T, T1 - 3.4, T1 + 2.6), wf = smooth(T, T0 - 0.2, T0 + 1.4); let shot = between(ride, follow, wf); if (wm) shot = between(shot, map, wm);
      craft.visible = x < (s.piece && !down.length ? 1 : 5); craft.userData.at = at; wreck.uT.value = x > 0 ? Math.min(6, now * 1.1 + 1e-4) : -1; craft.quaternion.copy(turned.setFromRotationMatrix(new THREE.Matrix4().makeBasis(this.way, this.side.clone().negate(), up))); wreck.group.rotation.set(T * 0.12, 0.25 + T * 0.09, T * 0.05);
      sheath.uniforms.power.value = heat * (1 - smooth(x, 0, 1.4)); sheath.uniforms.clock.value = T; sheath.mesh.visible = x < 1.4; const px = this.renderer.getPixelRatio(); glow.uniforms.power.value = x > -0.4 && x < 2 ? 2.4 * Math.exp(-Math.abs(x) * 2.4) : heat * 0.25; glow.uniforms.px.value = 260 * px;
      // Each part's streak: the last few seconds of its own path.
      const tail = Math.min(7, 0.06 + far / 13), pos = heads.attributes.position as THREE.BufferAttribute, col = heads.attributes.color as THREE.BufferAttribute, show = x > 0 ? smooth(x, 0.1, 0.9) * (1 - wm * 0.85) : 0; streaks.visible = dots.visible = show > 0; this.stage.userData.eye = shot.eye;
      if (show > 0) bits.forEach(({ f, x: j, y: k, z: m, part }, b) => {
        const drift = single ? 0 : Math.min(0.03 * now, far * 0.045), over = now > f.seconds + 0.2, c = HOT[f.part.of]; let prev: THREE.Vector3 | null = null; void part;
        for (let q = 0; q <= SEG; q++) {
          const tt = Math.max(0, now - (tail * q) / SEG), o = on(f, tt), w = drawn(o.p).addScaledVector(this.side, j * drift).addScaledVector(this.way, k * drift * 1.6).addScaledVector(up, m * drift * 0.3).sub(shot.eye), burn = over && f.gone > 0 ? 0 : Math.min(1.4, (airDensity(heightOf(o.p)) * o.v ** 3) / 0.02) ** 0.62 * (f.part.kg > 0.5 ? 1 : 0.5), e = show * burn * (1 - q / SEG) ** 1.7;
          if (q === 0) { pos.setXYZ(b, w.x, w.y, w.z); const cold = over ? 0 : 0.55 * show; col.setXYZ(b, c[0] * burn * show * 5 + cold, c[1] * burn * show * 5 + cold, c[2] * burn * show * 5 + cold); }
          else { const n = (b * SEG + q - 1) * 6; P.set([prev!.x, prev!.y, prev!.z, w.x, w.y, w.z], n); C.set([c[0] * e * 1.7, c[1] * e * 1.7, c[2] * e * 1.7, c[0] * e * 1.3, c[1] * e * 1.3, c[2] * e * 1.3], n); }
          prev = w;
        }
      });
      if (show > 0) { pos.needsUpdate = col.needsUpdate = true; (lines.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.array.set(P); (lines.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true; (lines.attributes.instanceColorStart as THREE.InterleavedBufferAttribute).data.array.set(C); (lines.attributes.instanceColorStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true; }
      (dots.material as THREE.ShaderMaterial).uniforms.px.value = px; const su = (spots.material as THREE.ShaderMaterial).uniforms; su.px.value = px; su.on.value = wm; su.clock.value = performance.now() / 1000; spots.visible = wm > 0; spots.userData.pins = true; this.hit.clear.value = wm; this.hit.wideOn.value = this.have.wide * smooth(Math.max(wf, wm), 0.2, 1); this.hit.closeOn.value = this.have.close;
      this.flash = x > 0 && !this.still ? 0.35 * Math.exp(-x * 4) : 0; this.sunAt(mix(7, 46, wm), dt); void landing;
      const v = x < 0 ? h.v : chase.v, act = x < 0 ? (high > 90 ? 'high' : 'glow') : now < 6 ? 'break' : wm > 0.6 ? 'map' : chase.v > 2.5 ? 'burn' : 'dark';
      return { shot, near: Math.min(20, mix(D * 0.05, 20, wm) + far * 0.02), map: wm, beat: { T, t: now, km: x < 0 ? high : Math.max(0, heightOf(chase.p)), kms: v, wave: 0, act } };
    };
    this.pins = { pins, spots };
    return { step: step1, length: T2, stops: [[0, 'In orbit'], [6.4, 'Hits the air'], [T0 + 0.6, s.entry.parts.length > 1 ? 'Breaks up' : 'Glows'], [16, 'Burns'], [T2, 'Landing map']] as [number, string][] };
  }
  private have = { wide: 0, close: 0 }; // which close-up pictures have arrived
  private pins?: { pins: THREE.BufferGeometry; spots: THREE.Points };

  /** The Sun this many degrees above the strike, off to one side so the ground shows its shape. Placed for the picture, not for the real time of day. */
  private sunAt(deg: number, _dt: number) { const e = (deg * Math.PI) / 180, flat = this.way.clone().multiplyScalar(-0.75).addScaledVector(this.side, 0.66).normalize(); this.sun.copy(flat.multiplyScalar(Math.cos(e))).addScaledVector(this.U, Math.sin(e)).normalize(); }

  private frame() {
    const now = performance.now(), wait = now - this.last, dt = Math.min(0.1, wait / 1000), k = this.look; this.last = now;
    this.slow = wait > 45 && wait < 400 ? this.slow + 1 : Math.max(0, this.slow - 2); if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.8; this.slow = 0; this.resize(); }
    if (this.playing) { this.T += dt; if (this.T >= this.length) { this.T = this.length; this.playing = false; } }
    const { shot: s0, beat, near, map } = this.play1(this.T, dt); let shot = s0;
    if (this.chosen) { const u = this.still ? 1 : smooth((now - this.chosen.since) / 1000, 0, 2.2); shot = between(this.lastShot ?? shot, this.above(5, this.chosen.at), u, 1 - (1 - u) ** 2); } else this.lastShot = shot;
    // The viewer's own turn and zoom, around whatever is being looked at.
    const ease = 1 - Math.exp(-dt * 6); k.az += (k.toAz - k.az) * ease; k.el += (k.toEl - k.el) * ease; k.zoom *= (k.toZoom / k.zoom) ** ease; this.shift += (this.covered - this.shift) * (this.still ? 1 : 1 - Math.exp(-dt * 5));
    const pole = shot.at.clone().normalize(), arm = shot.eye.clone().sub(shot.at), { w, h } = this.size, open = Math.min(1, ((w - this.shift) / h) * 0.85); arm.applyAxisAngle(pole, k.az); const right = pole.clone().cross(arm).normalize(), tall = arm.angleTo(pole), to = Math.min(1.52, Math.max(0.02, tall - k.el)); if (Math.abs(to - tall) > 1e-4 && right.lengthSq() > 0) arm.applyAxisAngle(right, to - tall);
    arm.multiplyScalar(k.zoom / (map > 0.01 ? mix(1, open, map) : 1)); const eye = shot.at.clone().add(arm), up = shot.up.clone().applyAxisAngle(pole, map > 0.5 ? k.az : 0), floor = EARTH_KM + Math.min(4, arm.length() * 0.05); if (eye.length() < floor) eye.setLength(floor);
    this.cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, shot.at, up)); this.cam.near = Math.max(1e-4, Math.min(near, arm.length() * 0.2)); this.cam.setViewOffset(w, h, this.shift / 2, 0, w, h); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    this.space.set(eye.toArray(), this.sun, 0); this.space.uniforms.grainSeed.value = now % 97; if (this.space.stars) (this.space.stars.material as THREE.ShaderMaterial).uniforms.scale.value = this.renderer.getPixelRatio();
    const rel = eye.clone().sub(this.gz); this.hit.rel.value.copy(rel); this.local.matrix.makeBasis(this.E, this.N, this.U).setPosition(rel.clone().negate()); this.local.matrixWorldNeedsUpdate = true;
    this.local.children.forEach((c) => { const ro = (c as THREE.Mesh).material && ((c as THREE.Mesh).material as THREE.ShaderMaterial).uniforms?.ro; if (ro) ro.value.set(rel.dot(this.E), rel.dot(this.N), rel.dot(this.U)).sub(c.position).divideScalar(c.scale.x); });
    for (const o of this.stage.children) { if (o.userData.at) o.position.copy(o.userData.at).sub(eye); else if (o.type === 'LineSegments2' || (o instanceof THREE.Points && !o.userData.pins)) { o.position.copy(this.stage.userData.eye ?? eye).sub(eye); } }
    if (this.pins) { const p = this.pins.pins.attributes.position as THREE.BufferAttribute; this.marks.forEach(({ at }, i) => p.setXYZ(i, at.x - eye.x, at.y - eye.y, at.z - eye.z)); p.needsUpdate = true; }
    this.sunLight.position.copy(this.sun).multiplyScalar(10);
    const f = this.finish.uniforms; flare(f, this.cam, this.sun, eye.toArray()); f.flash.value = this.flash; f.exposure.value = mix(0.36, 0.62, map); this.eye = eye; this.mapOn = map;
    const seen = map > 0.97; for (const { el, at } of this.tags) { const q = seen ? this.screen(at) : null, show = !!q && q[0] > 0 && q[0] < w - this.shift && q[1] > 0 && q[1] < h; if (el.hidden === show) el.hidden = !show; if (show) el.style.transform = `translate(${Math.round(Math.max(0, Math.min(q[0], w - this.shift - el.offsetWidth - 14)))}px, ${Math.round(q[1])}px)`; }
    this.composer.render(); this.onBeat(beat);
  }
  private eye = new THREE.Vector3();
  /** Where a place on the ground is on screen, or null when it is behind the Earth. */
  private screen(at: THREE.Vector3): [number, number] | null { const v = at.clone().sub(this.eye); if (v.dot(at) > 0) return null; v.project(this.cam); return v.z > 1 ? null : [((v.x + 1) / 2) * this.size.w, ((1 - v.y) / 2) * this.size.h]; }
  private nearest(x: number, y: number) { if (this.mapOn < 0.9) return null; let best: number | null = null, near = 22; for (const { i, at } of this.marks) { const q = this.screen(at), d = q ? Math.hypot(q[0] - x, q[1] - y) : 1e9; if (d < near) { near = d; best = i; } } return best; }

  private resize() {
    const w = Math.max(1, this.box.clientWidth), h = Math.max(1, this.box.clientHeight), ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.4e6 / (w * h))) * this.scale;
    this.size = { w, h }; this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h); this.composer.setPixelRatio(ratio); this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  dispose() {
    this.dead = true; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.off.abort(); this.wreck?.dispose(); this.space.dispose(); this.hit.wide.value?.dispose(); this.hit.close.value?.dispose();
    this.stage.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    this.composer.passes.forEach((p) => p.dispose()); this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.box.replaceChildren();
  }
}

/** One loose piece, in the same form as a whole craft. It has nothing to break into. */
function loose({ size, am }: { size: number; am: number }): Wreck { const p = makePiece(size, am, Math.round(size * 1000)), group = new THREE.Group(); group.add(p.mesh); return { group, radius: size / 2, uT: { value: -1 }, dispose: p.dispose }; }
