import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { V3 } from '../../shared/sim.ts';
import { FINISH } from './film.ts';
import { SUN } from './space.ts';
import { Air, type Planet } from './world/air.ts';

/** The only renderer of the new screens. Metres; the camera stays near zero and the world moves around it. Axes are J2000, as the stars are. */
export class Stage {
  /** Opaque things. They keep their depth and get air in front of them. */ solid = new THREE.Scene();
  /** Flames, trails, lines: see-through, drawn after the air, hidden by solid things and the planet. */ glow = new THREE.Scene();
  /** Smaller far planes don't help: both depth kinds stay sharp out to here. */ camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1e9);
  /** way: toward the Sun. size: its radius in the sky, in radians. */ sun = { way: [1, 0, 0] as V3, tint: [1, 1, 1] as V3, strength: SUN, size: 0.00465 };
  /** The planet whose air we are in or nearest to. */ planet: Planet | null = null;
  exposure = 0.38;
  /** Runs before each picture. dt in seconds. */ onFrame = (_dt: number) => {};
  /** The graphics card was lost (sleep, a driver restart) and is back, but empty: throw this stage away and make a new one. */ onLost = () => {};
  air = new Air();
  readonly depth: 'reversed' | 'logarithmic';
  /** Open for measuring only: full is the picture before the film pass. */ readonly renderer: THREE.WebGLRenderer; readonly full: THREE.WebGLRenderTarget; private near: THREE.WebGLRenderTarget; private quad: FullScreenQuad; private bloom: UnrealBloomPass; private finish: ShaderPass; private stars: THREE.Points | null = null;
  private light = new THREE.DirectionalLight(); private sky = new THREE.HemisphereLight(); private last = 0; private slow = 0; private scale = 1; private dead = false; private watch: ResizeObserver;

  /** log: use the logarithmic depth even where the reversed one works, for tests. */
  constructor(private box: HTMLElement, log = false) {
    const small = Math.min(innerWidth, innerHeight) < 700, r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: !log, logarithmicDepthBuffer: true }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.domElement.setAttribute('aria-hidden', 'true'); box.append(r.domElement); r.domElement.addEventListener('webglcontextrestored', () => this.onLost()); r.setClearColor(0, 0);
    this.depth = r.capabilities.reversedDepthBuffer ? 'reversed' : 'logarithmic';
    const target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) });
    this.near = target(); this.full = target();
    this.air.uniforms.near.value = this.near.texture; this.air.uniforms.depth.value = this.near.depthTexture; if (small) this.air.uniforms.steps.value = 10;
    this.quad = new FullScreenQuad(this.air.material); this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.7, 6); this.finish = new ShaderPass(FINISH); this.finish.renderToScreen = true;
    // shortcut: things cast shadows only within 60 m of the camera, add wider steps when hills and big ships need them
    r.shadowMap.enabled = this.light.castShadow = !small; const s = this.light.shadow, c = s.camera; s.mapSize.set(2048, 2048); s.normalBias = 0.05; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 1; c.far = 1000;
    this.solid.add(this.light, this.light.target, this.sky);
    this.watch = new ResizeObserver(() => this.resize()); this.watch.observe(box); this.resize();
  }

  /** Loads the stars, then draws until dispose(). */
  async start() {
    const [milky, stars] = await Promise.all([new THREE.TextureLoader().loadAsync('sky/milkyway.webp'), fetch('sky/stars.bin').then((r) => { if (!r.ok) throw new Error('stars'); return r.arrayBuffer(); })]);
    if (this.dead) { milky.dispose(); return; }
    milky.wrapS = THREE.RepeatWrapping; milky.minFilter = THREE.LinearFilter; this.air.uniforms.milky.value = milky; this.addStars(new Float32Array(stars));
    this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame());
  }

  /** As in space.ts, but how much of a star shows was already worked out by the air pass and waits in the picture's alpha. */
  private addStars(s: Float32Array) {
    const n = s.length / 4, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), glow = new Float32Array(n), rad = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const [ra, dec, mag, bv] = s.subarray(i * 4, i * 4 + 4), k = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), x = Math.min(1, Math.max(0, (k - 3000) / 9000));
      pos.set([Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad)], i * 3); tint.set([1.15 - 0.45 * x, 0.86 + 0.06 * x, 0.62 + 0.6 * x], i * 3); glow[i] = 10 ** (-0.32 * mag);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('tint', new THREE.BufferAttribute(tint, 3)).setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    this.stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { scale: { value: this.renderer.getPixelRatio() } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec3 tint; attribute float glow; varying vec3 vC; uniform float scale; void main(){ vC = tint * min(14., 7. * glow + .5); gl_PointSize = scale * clamp(1.8 + 1.8 * sqrt(glow), 1.9, 4.8); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 1000., 1.); }',
      fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC * smoothstep(.5, .08, length(gl_PointCoord - .5)), 1.); }',
    }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -1; this.glow.add(this.stars);
  }

  private frame() {
    const now = performance.now(), wait = now - this.last; this.last = now;
    this.slow = wait > 45 && wait < 400 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.8; this.slow = 0; this.resize(); }
    this.onFrame(Math.min(0.1, wait / 1000)); this.draw();
  }

  /** Draws one picture now. around: wraps each part, for timing. */
  draw(around = (_part: 'solid' | 'air' | 'glow' | 'film', run: () => void) => run()) {
    const r = this.renderer, { camera, sun } = this; camera.updateMatrixWorld();
    const l = this.air.set(camera, this.planet, sun), f = this.finish.uniforms, strong = Math.max(...l.sun, 1e-9);
    this.light.color.setRGB(l.sun[0] / strong, l.sun[1] / strong, l.sun[2] / strong); this.light.intensity = strong; this.light.target.position.copy(camera.position); this.light.position.set(...sun.way).multiplyScalar(500).add(camera.position);
    this.sky.color.setRGB(...l.down); this.sky.groundColor.setRGB(...l.under); this.sky.position.set(...l.up);
    f.exposure.value = this.exposure; this.bloom.threshold = 2.3 / this.exposure; f.seed.value = performance.now() % 113; f.aspect.value = camera.aspect;
    around('solid', () => { r.setRenderTarget(this.near); r.render(this.solid, camera); });
    around('air', () => { r.setRenderTarget(this.full); this.quad.render(r); });
    around('glow', () => { r.autoClear = false; r.render(this.glow, camera); r.autoClear = true; });
    around('film', () => { this.bloom.render(r, this.full, this.full, 0, false); this.finish.render(r, this.full, this.full, 0, false); });
  }

  /** Fills its box. Sizes can be given for tests. */
  resize(w = Math.max(1, this.box.clientWidth), h = Math.max(1, this.box.clientHeight), ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.4e6 / (w * h))) * this.scale) {
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h); const W = Math.floor(w * ratio), H = Math.floor(h * ratio);
    this.near.setSize(W, H); this.full.setSize(W, H); this.bloom.setSize(W, H); if (this.stars) (this.stars.material as THREE.ShaderMaterial).uniforms.scale.value = ratio;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Frees everything of its own. What others put into solid and glow is theirs to free. */
  dispose() {
    this.dead = true; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.stars?.geometry.dispose(); (this.stars?.material as THREE.Material | undefined)?.dispose(); this.light.dispose(); this.sky.dispose();
    for (const t of [this.near, this.full]) { t.depthTexture?.dispose(); t.dispose(); } this.air.dispose(); this.bloom.dispose(); this.finish.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove();
  }
}
