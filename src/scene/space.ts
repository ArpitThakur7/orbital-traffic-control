import * as THREE from 'three';
import { EARTH_KM } from '../../shared/orbit.ts';

/** Sunlight strength used by every material in the film, so Earth, air and metal are lit alike. */
export const SUN = 14;

const AIR = `
  const float R = ${EARTH_KM.toFixed(3)}, TOP = R + 100.;
  const vec3 RAY = vec3(5.8e-3, 13.5e-3, 33.1e-3), OZONE = vec3(.65e-3, 1.88e-3, .085e-3);
  const float MIE = 3.2e-3;
  vec3 airAt(float h){ return vec3(exp(-max(h, 0.) / 8.), exp(-max(h, 0.) / 1.2), max(0., 1. - abs(h - 25.) / 15.)); }
  vec3 loss(vec3 depth){ return RAY * depth.x + vec3(MIE * 1.1) * depth.y + OZONE * depth.z; }
  // How much air sunlight crosses to reach p.
  vec3 toSun(vec3 p, vec3 sun){
    float b = dot(p, sun), far = -b + sqrt(max(0., b * b - dot(p, p) + TOP * TOP)), ds = far / float(LIGHT);
    vec3 sum = vec3(0.);
    for (int i = 0; i < LIGHT; i++) sum += airAt(length(p + sun * ds * (float(i) + .5)) - R) * ds;
    return sum;
  }
  // 0 in the Earth's shadow, with the soft edge that the Sun's width gives it.
  float lit(vec3 p, vec3 sun){ float b = dot(p, sun); return b > 0. ? 1. : smoothstep(-12., 12., sqrt(max(0., dot(p, p) - b * b)) - R); }`;

export const NOISE = `
  float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

/** The whole background in one shader: stars' haze, Sun, Earth's real surface, and light scattered by the air, per pixel. */
const SKY = `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 eye, sun; uniform float spin, cG, cA, disc, grainSeed, near, haze;
  uniform sampler2D day, night, milky;
  ${AIR}
  #ifdef STRIKE
  uniform vec3 rel, east, north, up0, lamp; uniform vec2 home; uniform sampler2D wide, close; uniform vec4 wideBox, closeBox, scar; uniform float clear, wideOn, closeOn, wave, waveOn, hole, holeDeep, molten, atSea, ringOn, ring[6]; uniform vec3 ringC[6];
  #endif
  ${NOISE}
  vec2 mapAt(vec3 n){ return vec2(atan(n.y, n.x) / 6.2831853 + .5, asin(clamp(n.z, -1., 1.)) / 3.14159265 + .5); }
  vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }

  void main(){
    vec3 rd = normalize(vDir), color = vec3(0.); vec4 paint = vec4(0.);
    float b = dot(eye, rd), dG = b * b - cG, dA = b * b - cA, tGround = dG > 0. ? -b - sqrt(dG) : -1.;
    bool ground = tGround > 0.;
    if (!ground) {
      vec3 m = lin(texture2D(milky, vec2(.5 - atan(rd.y, rd.x) / 6.2831853, asin(clamp(rd.z, -1., 1.)) / 3.14159265 + .5)).rgb);
      color = mix(m, vec3(dot(m, vec3(.3, .5, .2))) * vec3(.9, .97, 1.1), .45) * haze;
      float a = acos(clamp(dot(rd, sun), -1., 1.));
      color += disc * vec3(1., .93, .84) * (900. * smoothstep(.0056, .0044, a) + 2.2 * exp(-a * 34.) + .28 * exp(-a * 7.));
    }
    if (dA > 0. && -b + sqrt(dA) > 0.) {
      float t0 = max(0., -b - sqrt(dA)), t1 = ground ? tGround : -b + sqrt(dA), ds = (t1 - t0) / float(STEPS), jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + grainSeed) * 43758.5453);
      vec3 depth = vec3(0.), sumR = vec3(0.), sumM = vec3(0.);
      for (int i = 0; i < STEPS; i++) {
        vec3 p = eye + rd * (t0 + ds * (float(i) + jitter)), air = airAt(length(p) - R) * ds;
        depth += air;
        vec3 through = exp(-loss(depth + toSun(p, sun))) * lit(p, sun);
        sumR += through * air.x; sumM += through * air.y;
      }
      float c = dot(rd, sun), g = .78;
      vec3 glow = ${SUN.toFixed(1)} * (sumR * RAY * .0596831 * (1. + c * c) + sumM * MIE * .0795775 * (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5));
      vec3 through = exp(-loss(depth));

      if (ground) {
        vec3 p = eye + rd * tGround, n = normalize(p), e = vec3(cos(spin) * n.x + sin(spin) * n.y, -sin(spin) * n.x + cos(spin) * n.y, n.z);
        vec2 uv = mapAt(e), dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5); // no seam at the date line
        vec3 s = lin(textureGrad(day, uv, dx, dy).rgb);
        float cover = 0.;
        #ifdef STRIKE
        // Measured from the strike itself, so close-ups stay sharp. ll: how far north and east in radians, exactly.
        vec3 q = rel + rd * tGround; vec2 l = vec2(dot(q, east), dot(q, north)); float chord = length(q), h2 = min(1., chord / (2. * R)), arc = h2 < .1 ? chord * (1. + h2 * h2 / 6. + .075 * h2 * h2 * h2 * h2) : 2. * R * asin(h2); // graphics cards get asin wrong for tiny angles
        float X = home.y * (R + dot(q, up0)) - home.x * l.y, rho = sqrt(X * X + l.x * l.x); vec2 tiny = vec2(l.x / X, (l.y - l.x * l.x / max(1e-3, rho + X) * home.x) / (R + dot(q, up0))), ll = X > 0. && max(abs(tiny.x), abs(tiny.y)) < .1 ? tiny * (1. - tiny * tiny / 3.) : vec2(atan(l.x, X), atan(tiny.y * (R + dot(q, up0)), R + dot(q, up0)));
        vec2 a = (ll - wideBox.xy) * wideBox.zw, c2 = (ll - closeBox.xy) * closeBox.zw, ea = smoothstep(vec2(0.), vec2(.1), a) * smoothstep(vec2(0.), vec2(.1), 1. - a), ec = smoothstep(vec2(0.), vec2(.3), c2) * smoothstep(vec2(0.), vec2(.3), 1. - c2);
        cover = wideOn * ea.x * ea.y; s = mix(s, max(vec3(.004, .017, .042), lin(textureGrad(wide, a, dFdx(a), dFdy(a)).rgb) * 1.6), cover); // deep sea is almost black in the picture
        vec3 fine = lin(textureGrad(close, c2, dFdx(c2), dFdy(c2)).rgb); float has = closeOn * ec.x * ec.y * smoothstep(.0008, .004, max(fine.r, max(fine.g, fine.b)));
        s = mix(s, fine * .8, has); cover = max(cover, has);
        #endif
        float white = smoothstep(.12, .75, min(s.r, min(s.g, s.b))) * (1. - cover);
        // Relief: brighter where the cloud rises toward the Sun, darker behind it.
        vec3 toward = normalize(sun - n * dot(sun, n) + 1e-5), e2 = normalize(n + toward * .0022);
        e2 = vec3(cos(spin) * e2.x + sin(spin) * e2.y, -sin(spin) * e2.x + cos(spin) * e2.y, e2.z);
        vec3 s2 = lin(textureGrad(day, mapAt(e2), dx, dy).rgb);
        float relief = clamp(1. + (white - smoothstep(.12, .75, min(s2.r, min(s2.g, s2.b)))) * 1.1 * (1. - smoothstep(.25, .9, dot(n, sun))) * (1. - cover), .35, 1.7);
        // The photo has 5 km pixels. Close up, add finer texture to clouds so they don't look smeared.
        if (near > .01) { float f = noise(e * 900.) * .5 + noise(e * 2100.) * .3 + noise(e * 5200.) * .2; s *= mix(1., .91 + .18 * f, near * (.25 + .75 * white) * (1. - cover)); }
        float up = dot(n, sun), light = up; vec3 after = vec3(0.);
        #ifdef STRIKE
        { // The photo has 30 m pixels at best. Add grain below that so the ground doesn't smear.
          float w = fwidth(length(q)); for (float f = 4.; f < 300.; f *= 3.1) s *= 1. + .5 * cover * (noise(vec3(l * f, f)) - .5) * (1. - smoothstep(.12, .45, w * f)) * smoothstep(.0, .2, 1. - atSea);
        }
        {
          vec2 way = l / max(1e-6, length(l)); vec3 outward = normalize(east * way.x + north * way.y); float px = fwidth(arc), rag = noise(vec3(way * 3., 1.)) * .6 + noise(vec3(way * 9., 4.)) * .4;
          float passed = waveOn * (1. - smoothstep(wave * .97, wave, arc)), burnt = scar.x * smoothstep(scar.y * 1.15, scar.y * .25, arc * (.8 + .4 * rag)) * passed;
          s = mix(s, vec3(.03, .025, .021) * (.7 + .6 * noise(vec3(l / max(.01, scar.y) * 40., 2.))), burnt * .86 * (1. - atSea));
          if (hole > .001) {
            float x = arc / (hole * (1. + .1 * (rag - .5))), slope = x < 1. ? 2. * x * holeDeep : -.9 * holeDeep * pow(x, -4.);
            if (x < 1. && hole > 2.) slope += holeDeep * .55 * sin(x * 21. + rag * 5.) * smoothstep(.35, .6, x) - holeDeep * 2.4 * smoothstep(.22, .1, x) * smoothstep(0., .06, x); // terraces and a central peak
            light = dot(normalize(n - outward * slope * (1. - atSea * .7)), sun);
            if (x < 1.) { // the wall's own shadow
              vec2 flatSun = vec2(dot(sun, east), dot(sun, north)); float low = length(flatSun), c = dot(way, flatSun / low) * x, far = -c + sqrt(max(0., c * c + 1. - x * x)); light *= mix(1., smoothstep(-.06, .06, up / low - holeDeep * (1.12 - x * x) / max(.02, far)), .85 * (1. - atSea)); light = max(light, .06 * up);
            }
            float rays = smoothstep(.42, .95, noise(vec3(way * 11., 7.)) * .7 + noise(vec3(way * 27., 3.)) * .3 + .25 * exp((1. - x) * 1.2)) * (.15 + .85 * noise(vec3(l / hole * 2.6, 9.))) * exp(-max(0., x - 1.) * .8) * step(1., x);
            s = mix(s, vec3(.36, .315, .27), (1. - atSea) * max(rays * .8, exp(-max(0., x - 1.) * 2.6) * .8));
            s = mix(s, mix(vec3(.15, .118, .095), vec3(.02, .06, .11), atSea) * (.75 + .5 * noise(vec3(l / hole * 14., 5.))), smoothstep(1.03, .97, x));
            float crack = noise(vec3(l / hole * 9., 1.)) * .6 + noise(vec3(l / hole * 26., 2.)) * .4;
            after += molten * vec3(9., 1.9, .28) * smoothstep(1.05, .3, x) * smoothstep(.62 - .4 * molten, .75, crack + .25 * molten) * (1. - atSea);
          }
          if (atSea > .5 && waveOn > 0.) { float w = wave * .35; light += .22 * sin((arc - w) * 26. / max(.5, w)) * exp(-pow((arc - w) / (.5 * w + .01), 2.)); }
          float high = max(.05, lamp.y); after += s * vec3(1., .78, .52) * lamp.x * high * lamp.z * lamp.z / pow(arc * arc + high * high, 1.5);
          float front = waveOn * (1. - clear) * exp(-pow((arc - wave) / (px * 1.2 + wave * .012), 2.)), dust = waveOn * (1. - clear) * smoothstep(wave * .55, wave, arc) * step(arc, wave);
          s = mix(s, vec3(.5, .46, .41), (front * .75 + dust * .16) * (1. - atSea * .5));
          for (int i = 5; i >= 0; i--) { float r = ring[i]; if (r <= 0.) continue; float line = smoothstep(px * 2.4, px, abs(arc - r)), fill = (1. - smoothstep(r - px, r + px, arc)) * .16; paint = mix(paint, vec4(ringC[i], 1.), max(line, fill) * ringOn); }
        }
        #endif
        float sea = (1. - white) * smoothstep(-.004, .012, s.b - s.r) * (1. - smoothstep(.02, .1, s.g));
        vec3 warm = exp(-loss(toSun(p + n * .5, sun))) * smoothstep(-.02, .06, up), h = normalize(sun - rd);
        vec3 land = s * (${(SUN / Math.PI).toFixed(4)} * max(light, 0.) * warm * relief + vec3(.16, .3, .62) * smoothstep(-.12, .5, up));
        float spec = pow(max(dot(n, h), 0.), 90.) * 2.2 + pow(max(dot(n, h), 0.), 14.) * .1;
        land += sea * spec * ${SUN.toFixed(1)} * .12 * warm * (.02 + .98 * pow(1. - max(dot(h, -rd), 0.), 5.) + .25);
        float dark = 1. - smoothstep(-.14, .02, up);
        land += lin(textureGrad(night, uv, dx, dy).rgb) * dark * (1. - .75 * white) * 5. + s * dark * vec3(.018, .027, .045);
        color = land + after;
        #ifdef STRIKE
        glow *= 1. - .45 * cover - .55 * clear; // thin the haze a little over the target, as map makers do
        #endif
      }
      color = color * pow(through, vec3(.72)) + glow * vec3(.8, 1.3, 1.25); // light scattered more than once puts some back
    }
    gl_FragColor = vec4(min(mix(color, paint.rgb, paint.a), vec3(2000.)), 1.);
  }`;

/** Hides anything the Earth is in front of. p is measured from the camera; eye is the camera measured from the Earth's centre. */
export const BEHIND = `
  uniform vec3 eye;
  bool behind(vec3 p){ float far = length(p); vec3 d = p / far; float b = -dot(eye, d); return b > 0. && far > b && dot(eye, eye) - b * b < ${(EARTH_KM * EARTH_KM).toFixed(1)}; }`;

export class Space {
  scene = new THREE.Scene();
  uniforms = {
    eye: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3(1, 0, 0) }, spin: { value: 0 }, cG: { value: 1 }, cA: { value: 1 }, disc: { value: 1 }, grainSeed: { value: 0 }, near: { value: 0 }, haze: { value: 0.36 },
    day: { value: null as THREE.Texture | null }, night: { value: null as THREE.Texture | null }, milky: { value: null as THREE.Texture | null },
  };
  stars?: THREE.Points;

  /** strike: what is about to hit this Earth, if anything (see fall.ts). */
  constructor(private small: boolean, private anisotropy: number, strike?: Record<string, THREE.IUniform>) {
    const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, ...strike }, side: THREE.BackSide, depthTest: false, depthWrite: false, defines: { STEPS: small ? 9 : 16, LIGHT: small ? 3 : 5, ...(strike && { STRIKE: 1 }) },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 1000., 1.); }',
      fragmentShader: SKY,
    }));
    sky.frustumCulled = false; sky.renderOrder = -1;
    this.scene.add(sky);
  }

  async load() {
    const loader = new THREE.TextureLoader(), get = async (f: string) => { const t = await loader.loadAsync(`sky/${f}.webp`); t.wrapS = THREE.RepeatWrapping; t.anisotropy = this.anisotropy; return t; };
    const [day, night, milky, stars] = await Promise.all([get(this.small ? 'day-small' : 'day'), get('night'), get('milkyway'), fetch('sky/stars.bin').then((r) => { if (!r.ok) throw new Error('stars'); return r.arrayBuffer(); })]);
    milky.minFilter = THREE.LinearFilter; // its wrap seam would show with mipmaps
    Object.assign(this.uniforms.day, { value: day }); Object.assign(this.uniforms.night, { value: night }); Object.assign(this.uniforms.milky, { value: milky });
    this.addStars(new Float32Array(stars));
  }

  /** The 9,096 naked-eye stars, where they really are, in their real colours. */
  private addStars(s: Float32Array) {
    const n = s.length / 4, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), glow = new Float32Array(n), c = new THREE.Color(), rad = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const [ra, dec, mag, bv] = s.subarray(i * 4, i * 4 + 4), k = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), x = Math.min(1, Math.max(0, (k - 3000) / 9000));
      pos.set([Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad)], i * 3);
      c.setRGB(1.15 - 0.45 * x, 0.86 + 0.06 * x, 0.62 + 0.6 * x); tint.set([c.r, c.g, c.b], i * 3);
      glow[i] = 10 ** (-0.4 * mag * 0.8);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('tint', new THREE.BufferAttribute(tint, 3)).setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    this.stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { eye: this.uniforms.eye, scale: { value: 1 } }, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
      vertexShader: `attribute vec3 tint; attribute float glow; varying vec3 vC; uniform float scale; ${BEHIND} void main(){ vC = tint * min(14., 7. * glow + .5); gl_PointSize = scale * clamp(1.8 + 1.8 * sqrt(glow), 1.9, 4.8); gl_Position = behind(position * 1e6) ? vec4(9., 9., 9., 1.) : projectionMatrix * vec4(mat3(viewMatrix) * position * 1000., 1.); }`,
      fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vC * smoothstep(.5, .08, d), 1.); }',
    }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  /** Camera position (km from the Earth's centre), Sun direction, and how far the Earth has turned. */
  set(eye: ArrayLike<number>, sun: THREE.Vector3, spin: number) {
    const r = Math.hypot(eye[0], eye[1], eye[2]), u = this.uniforms;
    u.eye.value.set(eye[0], eye[1], eye[2]); u.sun.value.copy(sun); u.spin.value = spin % (2 * Math.PI);
    u.cG.value = (r - EARTH_KM) * (r + EARTH_KM); u.cA.value = (r - EARTH_KM - 100) * (r + EARTH_KM + 100);
    u.near.value = THREE.MathUtils.smoothstep(6000 - (r - EARTH_KM), 0, 5000);
  }

  dispose() {
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    for (const k of ['day', 'night', 'milky'] as const) this.uniforms[k].value?.dispose();
  }
}
