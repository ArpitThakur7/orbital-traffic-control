import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EVENTS, pacing, type History } from '../../shared/history.ts';
import { calm } from '../theme.ts';
import { FINISH, flare, hold, type Look } from './film.ts';
import { Space } from './space.ts';
import { Swarm } from './swarm.ts';

const NEAR = 20500, FAR = 104000; // km from the Earth's centre
/** How much faster than life things circle. */
export const FAST = 260;

/** 1957 to today, seen from outside. */
export class Replay {
  T = 0;
  playing = true;
  /** Pixels hidden by the panel on the right and the timeline below, so the Earth centres itself in what is left. */
  covered = 0; below = 0;
  readonly pace: ReturnType<typeof pacing>;
  private renderer: THREE.WebGLRenderer; private composer: EffectComposer; private bloom: UnrealBloomPass; private finish: ShaderPass; private space: Space; private swarm: Swarm; private cam = new THREE.PerspectiveCamera(38, 1, 10, 1e6);
  private look: Look = { az: 0, el: 0, zoom: 1, toAz: 0, toEl: 0, toZoom: 1 }; private sun = new THREE.Vector3(0.93, 0, 0.37).normalize(); private clock = 0; private idle = 0; private away = 0; private shift = 0; private heat = 0;
  private last = 0; private slow = 0; private scale = 1; private still = calm(); private dead = false; private off = new AbortController(); private watch: ResizeObserver; private size = { w: 1, h: 1 };

  constructor(private box: HTMLElement, private history: History, private upOn: (day: number) => number, private onBeat: (day: number) => void) {
    const small = Math.min(innerWidth, innerHeight) < 700, r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.domElement.setAttribute('aria-hidden', 'true'); box.append(r.domElement);
    this.pace = pacing(history.today); this.space = new Space(small, r.capabilities.getMaxAnisotropy()); this.swarm = new Swarm(history); this.space.uniforms.haze.value = 0.17;
    const over = new RenderPass(this.swarm.scene, this.cam); over.clear = false;
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4 }));
    this.composer.addPass(new RenderPass(this.space.scene, this.cam)); this.composer.addPass(over);
    this.composer.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.7, 6))); this.composer.addPass((this.finish = new ShaderPass(FINISH))); this.finish.uniforms.exposure.value = 0.38;
    hold(box, r.domElement, this.look, this.off.signal);
    this.watch = new ResizeObserver(() => this.resize()); this.watch.observe(box); this.resize();
  }

  async start() {
    await this.space.load();
    if (this.dead) return;
    this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame());
  }
  seek(day: number) { this.T = this.pace.timeAt(day); this.playing = false; }
  play(on: boolean) { if (on && this.T >= this.pace.length) this.T = 0; this.playing = on; }

  /** 0 close in, 1 far enough out to see the ring where satellites seem to hang still. */
  private stand(T: number) {
    const at = (e: { day: number }) => this.pace.timeAt(e.day); let out = 0;
    for (const e of EVENTS) if (e.view === 'far') out = Math.max(out, THREE.MathUtils.smoothstep(T, at(e) - 3.5, at(e)) * (1 - THREE.MathUtils.smoothstep(T, at(e) + 5, at(e) + 9)));
    return Math.max(out, 0.42 * THREE.MathUtils.smoothstep(T, this.pace.length - 8, this.pace.length));
  }

  private frame() {
    const now = performance.now(), wait = now - this.last, dt = Math.min(0.1, wait / 1000), k = this.look, u = this.swarm.uniforms; this.last = now;
    this.slow = wait > 45 && wait < 400 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.8; this.slow = 0; this.resize(); }
    if (this.playing) { this.T += dt; if (this.T >= this.pace.length) { this.T = this.pace.length; this.playing = false; } }
    if (!this.still || this.playing) { this.clock += dt * FAST; this.idle += dt; }
    const day = this.pace.dayAt(this.T), ease = 1 - Math.exp(-dt * 6);
    k.az += (k.toAz - k.az) * ease; k.el += (k.toEl - k.el) * ease; k.zoom *= (k.toZoom / k.zoom) ** ease;
    this.shift += (this.covered - this.shift) * (this.still ? 1 : 1 - Math.exp(-dt * 5)); this.away += (this.stand(this.T) - this.away) * (this.still ? 1 : 1 - Math.exp(-dt * 2.2));

    const { w, h } = this.size, open = Math.min(1, (w - this.shift) / (h - this.below)) * (1 - this.below / h), D = (NEAR * (FAR / NEAR) ** this.away * k.zoom) / open, el = Math.min(1.45, Math.max(-1.45, 0.3 + k.el)), az = 0.9 + k.az + this.T * 0.0075 + (this.still ? 0 : this.idle * 0.0025);
    this.cam.setViewOffset(w, h, this.shift / 2, this.below / 2, w, h);
    const eye = [Math.cos(az) * Math.cos(el) * D, Math.sin(az) * Math.cos(el) * D, Math.sin(el) * D];
    this.cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(...eye), new THREE.Vector3(), new THREE.Vector3(0, 0, 1))); this.cam.updateMatrixWorld();
    this.space.set(eye, this.sun, 7.2921159e-5 * this.clock); this.space.uniforms.grainSeed.value = now % 97;
    const px = this.renderer.getPixelRatio(); if (this.space.stars) (this.space.stars.material as THREE.ShaderMaterial).uniforms.scale.value = px;

    // The breakup being told right now glows until the story moves on.
    const e = [...EVENTS].reverse().find((e) => e.day <= day + 0.5), told = e?.launch && this.T - this.pace.timeAt(e.day) < 5.5;
    this.heat += ((told ? 1 : 0) - this.heat) * (this.still ? 1 : 1 - Math.exp(-dt * 3)); u.heat.value = this.heat;
    if (told) { u.hotA.value = this.history.pieces[e.launch![0]][1]; u.hotB.value = e.launch![1] ? this.history.pieces[e.launch![1]][1] : -1; }
    u.eye.value.set(eye[0], eye[1], eye[2]); u.sun.value.copy(this.sun); u.clock.value = this.clock; u.rate.value = Math.max(8, this.pace.dayAt(this.T + 0.05) - this.pace.dayAt(this.T - 0.05)) * 10;
    this.swarm.set(day, this.upOn(day), px * (1 - 0.5 * this.away));
    flare(this.finish.uniforms, this.cam, this.sun, eye);
    this.composer.render(); this.onBeat(day);
  }

  private resize() {
    const w = Math.max(1, this.box.clientWidth), h = Math.max(1, this.box.clientHeight), ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.4e6 / (w * h))) * this.scale;
    this.size = { w, h }; this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h); this.composer.setPixelRatio(ratio); this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  dispose() {
    this.dead = true; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.off.abort(); this.swarm.dispose(); this.space.dispose();
    this.composer.passes.forEach((p) => p.dispose()); this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.box.replaceChildren();
  }
}
