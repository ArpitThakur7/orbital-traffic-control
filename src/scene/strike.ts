import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { dice } from '../../shared/breakup.ts';
import type { Rock } from '../../shared/impact.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import { NOISE } from './space.ts';

/** The things that burn, burst and fly in the impact film. Lengths are km, measured from the strike: x east, y north, z up. */

const R = EARTH_KM.toFixed(3), LAYER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const; // light adds, smoke covers
const small = () => Math.min(innerWidth, innerHeight) < 700;

// ---- The rock ------------------------------------------------------------------------------------------------------

/** Smooth random lumps in 3D, 0 to 1. */
function lump(v: THREE.Vector3, f: number) {
  const x = v.x * f + 17, y = v.y * f + 31, z = v.z * f + 47, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number) => t * t * (3 - 2 * t), u = e(x - i), w = e(y - j), q = e(z - k), at = (a: number, b: number, c: number) => { let n = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647 - 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }, m = THREE.MathUtils.lerp;
  return m(m(m(at(i, j, k), at(i + 1, j, k), u), m(at(i, j + 1, k), at(i + 1, j + 1, k), u), w), m(m(at(i, j, k + 1), at(i + 1, j, k + 1), u), m(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), w), q);
}

/** A lumpy, cratered boulder one unit across its widest radius. Drawn: no asteroid this small has been photographed before it fell. */
export function makeRock({ density }: Rock) {
  const d = dice(Math.round(density)), g = mergeVertices(new THREE.IcosahedronGeometry(1, small() ? 40 : 76).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position, v = new THREE.Vector3(), iron = density > 6000, ice = density < 1500;
  const pits = Array.from({ length: iron ? 120 : 90 }, () => ({ c: new THREE.Vector3(...d.direction()), r: 0.035 + 0.4 * d.next() ** 5 })), tint = new Float32Array(p.count * 3), color = new THREE.Color(iron ? 0x716a64 : ice ? 0x4c5056 : 0x6b645c);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); let h = 1, dark = 1;
    for (let k = 0, f = 1.15, a = 0.42; k < 7; k++, f *= 2.05, a *= 0.47) h += a * (k < 3 ? lump(v, f) - 0.5 : 0.5 - Math.abs(lump(v, f) * 2 - 1)); // big lumps, then sharp broken edges
    for (const { c, r } of pits) { const x = v.distanceTo(c) / r; if (x < 1.5) { h += r * 0.32 * (x < 1 ? x * x - 0.82 : 0.18 * (1 - (x - 1) * 2)); if (x < 0.9) dark *= 0.86; } }
    const shade = dark * (0.6 + 0.7 * lump(v, 5) * (0.6 + 0.8 * lump(v, 31))); tint.set([color.r * shade, color.g * shade, color.b * shade], i * 3);
    p.setXYZ(i, v.x * h, v.y * h * 0.8, v.z * h * 0.72);
  }
  g.setAttribute('color', new THREE.BufferAttribute(tint, 3)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: iron ? 0.45 : 0.95, metalness: iron ? 0.75 : 0.02 }), hot = { value: 0 }, front = { value: new THREE.Vector3() };
  m.onBeforeCompile = (s) => {
    s.uniforms.hot = hot; s.uniforms.front = front;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; uniform float hot; uniform vec3 front; ${NOISE}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nvec3 e = vec3(.004, 0., 0.); float n0 = noise(vAt * 22.) + .6 * noise(vAt * 60.) + .35 * noise(vAt * 150.); normal = normalize(normal + .5 * (vec3(noise(vAt * 22. + 9.), noise(vAt * 60. + 5.), noise(vAt * 150. + 2.)) - .5) * (.6 + .5 * n0));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .3, .06) * hot * pow(max(0., dot(normal, front) * .8 + .2), 2.5) * (6. + 22. * noise(vAt * 7.));');
  };
  return { mesh: new THREE.Mesh(g, m), hot, /** Which way it flies, as the camera sees it: that side glows. */ front };
}

// ---- Glowing air ---------------------------------------------------------------------------------------------------

/** The sheath of glowing air around something falling fast. Points along +x, one unit wide at the shoulder. */
export function makeSheath() {
  const g = new THREE.LatheGeometry(Array.from({ length: 60 }, (_, i) => { const u = i / 59; return new THREE.Vector2(1.25 * Math.sqrt(u) * (1 - 0.35 * u) + 0.001, u); }), 48).rotateZ(Math.PI / 2), uniforms = { power: { value: 0 }, clock: { value: 0 }, reach: { value: 8 } };
  const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float reach, power; varying vec3 vP; varying float vU, vEdge; void main(){ vU = -position.x; float l = reach * (.35 + .65 * power); vP = vec3(1.25 - vU * l, position.yz); vec4 q = modelViewMatrix * vec4(vP, 1.); vec3 n = vec3(.62 / (sqrt(vU) + .04) / l, normalize(position.yz + 1e-5)); vEdge = abs(dot(normalize(normalMatrix * n), normalize(q.xyz))); gl_Position = projectionMatrix * q; }',
    fragmentShader: `varying vec3 vP; varying float vU, vEdge; uniform float power, clock; ${NOISE}
      void main(){ // thin at the edges and torn into streaks, like flame
        float back = clamp(1. - vU, 0., 1.); vec2 r = normalize(vP.yz + 1e-5); vec3 q = vec3(vP.x * .35 + clock * 7., r * 3.2); float n = noise(q) * .5 + noise(vec3(q.x * 2.1, r * 9.)) * .32 + noise(vec3(q.x * 5., r * 21.)) * .18;
        float nose = exp(-vU * 14.), a = pow(clamp(vEdge, 0., 1.), 1.7) * pow(back, 2.2) * smoothstep(.36, .8, n + .3 * nose) * .75 + nose * .5;
        gl_FragColor = vec4(mix(vec3(1., .26, .1), vec3(1., .74, .5), nose + .4 * back * n) * a * power * power * 3.4, 1.); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return { mesh, uniforms };
}

/** What a falling rock leaves hanging in the sky: first glowing, then smoke. Each puff knows when it was made. */
export function makeTrail(puffs: { at: THREE.Vector3; t: number; power: number }[], size: number) {
  const n = puffs.length, d = dice(3), pos = new Float32Array(n * 3), k = new Float32Array(n * 3), uniforms = { t: { value: -1e9 }, px: { value: 1000 }, size: { value: size }, cool: { value: 1 }, smoke: { value: 1 }, light: { value: 1 } };
  puffs.forEach((p, i) => { pos.set(p.at.toArray(), i * 3); k.set([p.t, p.power, d.next()], i * 3); });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('k', new THREE.BufferAttribute(k, 3));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({ ...LAYER, depthTest: false, uniforms,
    vertexShader: `attribute vec3 k; uniform float t, px, size, cool, smoke, light; varying vec4 vC; varying float vK;
      void main(){ float age = (t - k.x) / cool; vK = k.z; vec4 p = modelViewMatrix * vec4(position, 1.); float w = size * (.35 + k.y) * (1. + 2.2 * sqrt(max(0., age))) * (.7 + .6 * k.z); gl_PointSize = clamp(px * w / max(1e-6, -p.z), 1.4, 420.);
        float hot = exp(-age * 5.) * k.y, a = age < 0. ? 0. : smoke * .3 * k.y * exp(-age * .22); vC = age < 0. ? vec4(0.) : vec4(vec3(1., .5, .2) * hot * 9. + vec3(1.) * hot * hot * 14. + vec3(.62, .56, .52) * 3.2 * light * a, a); gl_Position = age < 0. ? vec4(9., 9., 9., 1.) : projectionMatrix * p; }`,
    fragmentShader: `varying vec4 vC; varying float vK; ${NOISE} void main(){ vec2 q = gl_PointCoord - .5; float r = length(q) * 2.; if (r > 1.) discard; float n = noise(vec3(q * 5. + vK * 50., vK * 9.)) * .6 + noise(vec3(q * 11. + vK * 20., 1.)) * .4; gl_FragColor = vC * smoothstep(1., .1, r) * (.35 + 1.2 * n); }` }));
  points.frustumCulled = false; return { points, uniforms };
}

// ---- The burst -----------------------------------------------------------------------------------------------------

/** A fireball that rolls up into a cloud, worked out inside a box, ray by ray. One unit is the fireball's radius. */
export function makeCloud(sun: THREE.Vector3) {
  const uniforms = { ro: { value: new THREE.Vector3() }, sunL: { value: sun }, age: { value: 0 }, heat: { value: 1 }, morph: { value: 0 }, rise: { value: 0 }, size: { value: 0.1 }, stem: { value: 0 }, skirt: { value: 0 }, ground: { value: -1e3 }, globe: { value: 1e4 }, fade: { value: 0 }, dim: { value: 1 }, /** 1 over the sea: steam and spray, not dust. */ steam: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(9, 9, 9), new THREE.ShaderMaterial({ ...LAYER, uniforms, side: THREE.BackSide, depthTest: false, defines: { N: small() ? 22 : 46 },
    vertexShader: 'varying vec3 vP; uniform float rise; void main(){ vP = position + vec3(0., 0., rise * .5); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }',
    fragmentShader: `precision highp float; varying vec3 vP; uniform vec3 ro, sunL; uniform float age, heat, morph, rise, size, stem, skirt, ground, globe, fade, dim, steam; ${NOISE}
      float smin(float a, float b, float k){ float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
      float thick(vec3 p, out float n){
        float z = p.z - rise, r = length(p.xy), d = mix(length(vec3(p.xy, z * 1.08)) - size, length(vec2(r - size * .6, z * 1.2)) - size * .52, morph);
        if (stem > .01) { float up = max(0., p.z - ground); d = smin(d, max(r - size * (.27 + .3 * exp(-up * 2.4)), p.z - rise) + (1. - stem) * 3., .3); }
        if (skirt > .01) d = smin(d, length(vec2(max(0., r - skirt * .55) * .5, (p.z - ground) * 1.9)) - .3 * min(1., skirt), .22);
        if (d > size * .8) { n = .5; return 0.; }
        float a = atan(z, r - size * .6) * morph; vec3 q = p * 1.9 / max(.5, sqrt(size)) + vec3(0., 0., -age * .42) + vec3(cos(a), sin(a), 0.) * .3 * morph;
        n = noise(q) * .48 + noise(q * 2.2 + 3.) * .27 + noise(q * 4.7 + 7.) * .16 + noise(q * 9.6) * .09;
        return clamp(-(d + (n - .5) * size * 1.15) / (size * .16), 0., 1.);
      }
      void main(){
        vec3 rd = normalize(vP - ro), lo = vec3(-4.5, -4.5, -4.5 + rise * .5), hi = vec3(4.5, 4.5, 4.5 + rise * .5), a = (lo - ro) / rd, b = (hi - ro) / rd, mn = min(a, b), mx = max(a, b); float t0 = max(0., max(mn.x, max(mn.y, mn.z))), t1 = min(mx.x, min(mx.y, mx.z));
        vec3 o = ro + vec3(0., 0., globe - ground); float B = dot(o, rd), C = dot(o, o) - globe * globe, D = B * B - C; if (D > 0. && -B - sqrt(D) > 0.) t1 = min(t1, -B - sqrt(D)); // stop at the ground
        if (t1 <= t0) discard;
        float ds = (t1 - t0) / float(N), jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453), T = 1.; vec3 sum = vec3(0.);
        for (int i = 0; i < N; i++) {
          vec3 p = ro + rd * (t0 + ds * (float(i) + jitter)); float n, m, k = thick(p, n); if (k <= .002) continue;
          float shade = exp(-1.6 * thick(p + sunL * size * .3, m) - 1.1 * thick(p + sunL * size * .8, m)), glow = heat * smoothstep(.72, .22, n - .34 * heat), low = clamp((p.z - ground) / max(.5, rise), 0., 1.);
          vec3 smoke = mix(mix(vec3(.3, .235, .185), vec3(.36, .33, .31), low), vec3(.44, .47, .5), steam) * dim * (vec3(1., .86, .7) * 4.4 * shade + vec3(.32, .42, .6) * .8), fire = mix(vec3(1.6, .2, .02), vec3(17., 9.5, 4.4), glow * glow) * glow * 2.6;
          float cut = 1. - exp(-k * ds * 5.5 / max(.35, size)); sum += T * cut * (smoke * (1. - .8 * glow) + fire); T *= 1. - cut; if (T < .01) break;
        }
        gl_FragColor = vec4(sum, 1. - T) * fade;
      }` }));
  mesh.frustumCulled = false; return { mesh, uniforms };
}

/** The blast wave in the air: a thin shell, seen only where you look along it. */
export function makeShell() {
  const uniforms = { power: { value: 0 }, ground: { value: 0 }, globe: { value: 1e4 } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vL; varying float vF; void main(){ vL = position; vec4 p = modelViewMatrix * vec4(position, 1.); vF = 1. - abs(dot(normalize(normalMatrix * position), normalize(p.xyz))); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec3 vL; varying float vF; uniform float power, ground, globe; void main(){ if (vL.z < ground - dot(vL.xy, vL.xy) / (2. * globe)) discard; gl_FragColor = vec4(vec3(.75, .86, 1.) * power * pow(vF, 5.), 1.); }' }));
  mesh.frustumCulled = false; return { mesh, uniforms };
}

/** Rock thrown from the crater, each lump on its own arc over the round Earth. far: the farthest it lands, in km. */
export function makeSpray(far: number, near: number, heading: number) {
  const n = small() ? 2500 : 9000, d = dice(12), a = new Float32Array(n * 8), e = new Float32Array(n * 2), uniforms = { x: { value: -1 }, far: { value: far }, power: { value: 1 } };
  for (let i = 0; i < n; i++) {
    // Slanting impacts throw more forward.
    let way = d.next() * 6.283; if (d.next() < 0.35) way = Math.PI / 2 - heading + d.normal(0, 0.7);
    const reach = near + (far - near) * d.next() ** 3.2, heat = d.next(), late = d.next() * 0.25;
    for (const k of [0, 1]) { a.set([way, reach, heat, late], i * 8 + k * 4); e[i * 2 + k] = k; }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)).setAttribute('a', new THREE.BufferAttribute(a, 4)).setAttribute('e', new THREE.BufferAttribute(e, 1));
  const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 a; attribute float e; uniform float x, far, power; varying vec3 vC;
      void main(){ float u = (x - a.w) / (1.1 + 7.5 * sqrt(a.y / far)) - e * .035, r = a.y, h = r * u * (1. - u), f = r * u / ${R}; bool gone = u <= 0. || u >= 1.;
        vec3 p = vec3((${R} + h) * sin(f) * vec2(cos(a.x), sin(a.x)), h - 2. * (${R} + h) * pow(sin(f * .5), 2.)); vC = mix(vec3(1., .3, .05), vec3(1., .75, .4), a.z) * (1. - e) * power * (.4 + 5. * exp(-u * 4.) + (far > 2000. ? 2.5 * smoothstep(.82, .98, u) : 0.));
        gl_Position = gone ? vec4(9., 9., 9., 1.) : projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }' }));
  lines.frustumCulled = false; return { lines, uniforms };
}

/** A single point of light, sized on screen. */
export function makeGlow() {
  const uniforms = { px: { value: 20 }, color: { value: new THREE.Color(1, 0.8, 0.6) }, power: { value: 0 } };
  const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float px; void main(){ gl_PointSize = px; gl_Position = projectionMatrix * modelViewMatrix * vec4(0., 0., 0., 1.); }',
    fragmentShader: 'uniform vec3 color; uniform float power; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(power * (vec3(1.) * exp(-r * 14.) * 3. + color * exp(-r * 4.5)) * smoothstep(1., .6, r), 1.); }' }));
  points.frustumCulled = false; return { points, uniforms };
}

// ---- Close-up pictures of the ground -------------------------------------------------------------------------------

const TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/', LAYERS = { wide: ['BlueMarble_ShadedRelief_Bathymetry/default/500m', 7], close: ['Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/2000-12-01/31.25m', 11] } as const;
/** Joins NASA map tiles covering at least `half` km around a place. Missing tiles stay black, and the shader falls back to the coarser map there. box: west and south edges from the place in radians, then one over its size. */
export async function groundPicture(lat: number, lon: number, half: number, layer: keyof typeof LAYERS, signal: AbortSignal) {
  const [path, deepest] = LAYERS[layer], deg = (half / EARTH_KM / Math.PI) * 180, z = Math.min(deepest, Math.max(3, Math.floor(Math.log2(288 / (deg / (small() ? 1 : 2)))))), d = 288 / 2 ** z, wide = Math.min(small() ? 2.5 * d : 4.5 * d, deg / Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const r0 = Math.max(0, Math.floor((90 - lat - deg) / d)), r1 = Math.min(Math.ceil(180 / d) - 1, Math.floor((90 - lat + deg) / d)), c0 = Math.floor((lon + 180 - wide) / d), c1 = Math.floor((lon + 180 + wide) / d), turn = Math.round(360 / d), canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
  canvas.width = (c1 - c0 + 1) * 512; canvas.height = (r1 - r0 + 1) * 512; g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height); let got = 0;
  await Promise.all(Array.from({ length: (r1 - r0 + 1) * (c1 - c0 + 1) }, async (_, k) => {
    const r = r0 + Math.floor(k / (c1 - c0 + 1)), c = c0 + (k % (c1 - c0 + 1));
    try { const res = await fetch(`${TILES}${path}/${z}/${r}/${((c % turn) + turn) % turn}.jpeg`, { signal, referrerPolicy: 'no-referrer' }); if (!res.ok) return; g.drawImage(await createImageBitmap(await res.blob()), (c - c0) * 512, (r - r0) * 512); got++; } catch { /* offline or no picture here: keep the coarser map */ }
  }));
  if (!got || signal.aborted) return null;
  const t = new THREE.CanvasTexture(canvas), rad = Math.PI / 180; t.anisotropy = 8;
  return { texture: t, box: new THREE.Vector4((c0 * d - 180 - lon) * rad, (90 - (r1 + 1) * d - lat) * rad, 1 / ((c1 - c0 + 1) * d * rad), 1 / ((r1 - r0 + 1) * d * rad)) };
}

/** The uniforms the Earth's shader needs to be hit. */
export const strikeUniforms = () => ({
  rel: { value: new THREE.Vector3() }, east: { value: new THREE.Vector3() }, north: { value: new THREE.Vector3() }, up0: { value: new THREE.Vector3() }, home: { value: new THREE.Vector2() }, lamp: { value: new THREE.Vector3(0, 1, 1) }, wide: { value: null as THREE.Texture | null }, close: { value: null as THREE.Texture | null },
  wideBox: { value: new THREE.Vector4(9, 9, 1, 1) }, closeBox: { value: new THREE.Vector4(9, 9, 1, 1) }, wideOn: { value: 0 }, closeOn: { value: 0 }, scar: { value: new THREE.Vector4() }, wave: { value: 0 }, waveOn: { value: 0 }, hole: { value: 0 }, holeDeep: { value: 0.6 }, molten: { value: 0 }, atSea: { value: 0 }, ringOn: { value: 0 }, clear: { value: 0 }, ring: { value: [0, 0, 0, 0, 0, 0] }, ringC: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
});
