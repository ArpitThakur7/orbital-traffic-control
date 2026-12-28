import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { pacing } from '../../shared/history.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import { calm } from '../theme.ts';
import { FINISH, flare, hold, type Look } from './film.ts';
import { Space } from './space.ts';

/** How much faster than life things circle. */
export const FAST = 260;

/** The whole Earth seen from outside, with a crowd drawn over it and a film that can be moved to any day. */
export abstract class Outside {
  T = 0;
  playing = true;
  /** Pixels hidden by the panel on the right and the timeline below, so the Earth centres itself in what is left. */
  covered = 0; below = 0;
  protected space: Space; protected clock = 0; protected still = calm(); protected sun = new THREE.Vector3(0.93, 0, 0.37).normalize(); protected idle = 0;
  private renderer: THREE.WebGLRenderer; private composer: EffectComposer; private bloom: UnrealBloomPass; private finish: ShaderPass; protected cam = new THREE.PerspectiveCamera(38, 1, 10, 1e6);
  protected look: Look = { az: 0, el: 0, zoom: 1, toAz: 0, toEl: 0, toZoom: 1 }; private shift = 0;
  private last = 0; private slow = 0; private scale = 1; private dead = false; private off = new AbortController(); private watch: ResizeObserver; private size = { w: 1, h: 1 }; private eye = [0, 0, 0]; private v = new THREE.Vector3(); /** How much of the picture's height the panels leave free, 0 to 1. */ protected open = 1;

  constructor(private box: HTMLElement, private crowd: { scene: THREE.Scene; dispose(): void }, readonly pace: ReturnType<typeof pacing>, private onBeat: (day: number) => void) {
    const small = Math.min(innerWidth, innerHeight) < 700, r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.domElement.setAttribute('aria-hidden', 'true'); box.append(r.domElement);
    this.space = new Space(small, r.capabilities.getMaxAnisotropy()); this.space.uniforms.haze.value = 0.17;
    const over = new RenderPass(crowd.scene, this.cam); over.clear = false;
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

  /** How far out the camera is (km from the Earth's centre), which way it looks from, and its height above the equator, all in radians. exact: a distance that zoom and panels don't change. */
  protected abstract stand(day: number, dt: number): { far: number; az: number; el: number; exact?: number };
  protected get canvas() { return this.renderer.domElement; }
  /** Where a place (km) is on screen, or null when it is behind the Earth or the camera. */
  protected project(p: ArrayLike<number>) {
    const e = this.eye, x = p[0] - e[0], y = p[1] - e[1], z = p[2] - e[2], far = Math.hypot(x, y, z), b = -(e[0] * x + e[1] * y + e[2] * z) / far; if (b > 0 && far > b && e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - b * b < EARTH_KM ** 2) return null;
    this.v.set(x, y, z).project(this.cam); return this.v.z > 1 ? null : { x: (this.v.x + 1) * 0.5 * this.size.w, y: (1 - this.v.y) * 0.5 * this.size.h };
  }
  /** Sets up the crowd for this moment. */
  protected abstract paint(day: number, dt: number, eye: number[], px: number, rate: number): void;
  /** Moves the circling on. Overridden where it has to match the film exactly. */
  protected turn(dt: number) { if (!this.still || this.playing) this.clock += dt * FAST; }

  private frame() {
    const now = performance.now(), wait = now - this.last, dt = Math.min(0.1, wait / 1000), k = this.look; this.last = now;
    this.slow = wait > 45 && wait < 400 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.8; this.slow = 0; this.resize(); }
    if (this.playing) { this.T += dt; if (this.T >= this.pace.length) { this.T = this.pace.length; this.playing = false; } }
    this.turn(dt); if (!this.still || this.playing) this.idle += dt;
    const day = this.pace.dayAt(this.T), ease = 1 - Math.exp(-dt * 6);
    k.az += (k.toAz - k.az) * ease; k.el += (k.toEl - k.el) * ease; k.zoom *= (k.toZoom / k.zoom) ** ease;
    this.shift += (this.covered - this.shift) * (this.still ? 1 : 1 - Math.exp(-dt * 5));

    const { w, h } = this.size; this.open = Math.min(1, (w - this.shift) / (h - this.below)) * (1 - this.below / h); const { far, az: from, el: up, exact } = this.stand(day, dt), D = exact ?? (far * k.zoom) / this.open, el = Math.min(1.45, Math.max(-1.45, up + k.el)), az = from + k.az + (this.still ? 0 : this.idle * 0.0025);
    this.cam.setViewOffset(w, h, this.shift / 2, this.below / 2, w, h);
    const eye = [Math.cos(az) * Math.cos(el) * D, Math.sin(az) * Math.cos(el) * D, Math.sin(el) * D]; this.eye = eye;
    this.cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(...eye), new THREE.Vector3(), new THREE.Vector3(0, 0, 1))); this.cam.updateMatrixWorld();
    this.space.set(eye, this.sun, 7.2921159e-5 * this.clock); this.space.uniforms.grainSeed.value = now % 97;
    const px = this.renderer.getPixelRatio(); if (this.space.stars) (this.space.stars.material as THREE.ShaderMaterial).uniforms.scale.value = px;
    this.paint(day, dt, eye, px, (this.pace.dayAt(this.T + 0.05) - this.pace.dayAt(this.T - 0.05)) * 10);
    flare(this.finish.uniforms, this.cam, this.sun, eye);
    this.composer.render(); this.onBeat(day);
  }

  private resize() {
    const w = Math.max(1, this.box.clientWidth), h = Math.max(1, this.box.clientHeight), ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.4e6 / (w * h))) * this.scale;
    this.size = { w, h }; this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h); this.composer.setPixelRatio(ratio); this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  dispose() {
    this.dead = true; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.off.abort(); this.crowd.dispose(); this.space.dispose();
    this.composer.passes.forEach((p) => p.dispose()); this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.box.replaceChildren();
  }
}
