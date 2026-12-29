import * as THREE from 'three';
import type { Orb, V3 } from '../../../shared/sim.ts';
import { SUN } from '../space.ts';

/** A planet as the picture needs it. An Orb fits as it is; at is its centre in the scene's own metres. */
export type Planet = Pick<Orb, 'id' | 'gm' | 'radius' | 'at' | 'air' | 'sea'> & { /** The lowest its ground can be, in metres from the radius (relief() knows). Until tiles are there a plain ball of that size is drawn, so it never stands up behind real valleys. */ low?: number; /** Colour of the bare ground, 0 to 1. */ tint?: V3 };

/** What one planet's air does to light. Every tau is how much a ray straight down loses, in red, green and blue. */
export interface Look {
  /** Metres: the planet, then the height over which air and haze thin out by 2.7. */ R: number; tall: number; haze: number; /** Where the air ends for the picture. 0: no air. */ top: number;
  tauR: V3; tauH: V3; tauO: V3; /** Share of light that haze passes on instead of swallowing. */ keep: V3; /** How strongly haze throws light forward. */ lean: V3; soil: V3;
}

// Light scattered by one molecule of our air, in m2, for red, green and blue. Other gases scatter this many times more or less, by kg per mole:
// hydrogen, helium, methane, steam, nitrogen, oxygen, carbon dioxide, sulphur dioxide. A mix is read off between its neighbours.
const MOLECULE: V3 = [1.93e-31, 4.5e-31, 1.1e-30], GAS = [[0.002, 0.23], [0.004, 0.015], [0.016, 2.3], [0.018, 0.73], [0.028, 1.04], [0.032, 0.86], [0.044, 2.5], [0.064, 6]];
const each = (f: (i: number) => number): V3 => [f(0), f(1), f(2)], { abs, exp, max, min, sqrt } = Math;

export function airOf(p: Planet): Look {
  const R = p.radius, soil = p.tint ?? [0.3, 0.3, 0.3], none: V3 = [0, 0, 0];
  if (!p.air) return { R, tall: R * 1e-6, haze: R * 1e-6, top: 0, tauR: none, tauH: none, tauO: none, keep: none, lean: none, soil };
  const { pascal, kelvin, gas } = p.air, g = p.gm / (R * R), tall = (8.314 * kelvin) / (gas * g), many = (pascal / (g * gas)) * 6.022e23;
  let i = 1; while (i < GAS.length - 1 && GAS[i][0] < gas) i++;
  const [[a, x], [b, y]] = [GAS[i - 1], GAS[i]], times = x + (y - x) * min(1, max(0, (gas - a) / (b - a))), dry = !p.sea, most = max(...soil, 1e-3);
  return {
    R, tall, haze: dry ? tall : tall * 0.15, top: tall * 12, tauR: each((c) => many * MOLECULE[c] * times), soil,
    // Where there is a sea, a thin white haze lies low, thickest at the water. A dry world has dust of its own colour, stirred as high as the air goes.
    tauH: each(() => (dry ? 0.35 * min(1, pascal / 300) : 0.035 * min(1, pascal / 1e5) * exp(min(0, (p.sea!.level - R) / (0.15 * tall))))), keep: each((c) => (dry ? 0.97 * (0.75 + (0.25 * soil[c]) / most) : 0.95)), lean: dry ? [0.6, 0.66, 0.75] : [0.76, 0.76, 0.76],
    tauO: p.id === 'earth' ? [0.00975, 0.0282, 0.0013] : none, // ozone, between 10 and 40 km up
  };
}

/** Air along a slanted ray over air straight up (Chapman's function). x: distance from the planet's centre in scale heights. Within 1%. */
const bend = (x: number, mu: number) => sqrt(x) / (0.661 * sqrt(x) * mu + 0.339 * sqrt(x * mu * mu + 5.51));
// Ozone counts as one thin shell, 25 km up, or a seventh of the way to its top at 40 km when the ray starts inside it: exact for a level ray through the upper half.
function upward(k: Look, h: number, mu: number): V3 {
  const r = k.R + h, above = h < 1e4 ? 1 : h < 2.5e4 ? 1 - (h - 1e4) ** 2 / 4.5e8 : h < 4e4 ? (4e4 - h) ** 2 / 4.5e8 : 0, side = r / (k.R + max(2.5e4, 0.86 * h + 5.6e3));
  return [exp(min(40, -h / k.tall)) * bend(r / k.tall, mu), exp(min(40, -h / k.haze)) * bend(r / k.haze, mu), above / sqrt(max(1e-5, 1 - side * side * (1 - mu * mu)))];
}
/** Lowest height of the ray toward the Sun. Below zero the ground is in the way. For a Sun above the horizon it only has to be positive and smooth. */
const dip = (k: Look, h: number, mu: number) => h + ((k.R + h) * mu * abs(mu)) / (1 + sqrt(max(0, 1 - mu * mu)));
/** Air, haze and ozone from height h to space, toward something whose height above the horizon has the sine mu. 1 is all there is straight above the ground. */
export function across(k: Look, h: number, mu: number): V3 {
  if (mu >= 0) return upward(k, h, mu);
  const a = upward(k, max(dip(k, h, mu), -0.9 * k.R), 0), b = upward(k, h, -mu); return each((i) => 2 * a[i] - b[i]);
}

/**
 * Light at height h, as a share of sunlight above the air: straight from the Sun, and on level ground facing up and down.
 * Light that bounces is Eddington's two-stream answer. For an average Sun (mu 2/3) over dark ground that is 1 / (1 + 0.75 x depth).
 */
export function lightAt(k: Look, h: number, mu: number, disc = 0.00465) {
  const w = across(k, h, mu), thick = (tall: number) => exp(min(40, -h / tall)), m = max(1e-6, h < 60 * k.tall ? thick(k.tall) / w[0] : mu), soft = disc * (k.R + h) * abs(mu) + 1, lit = min(1, max(0, (dip(k, h, mu) + soft) / (2 * soft)));
  const parts = [0, 1, 2].map((c) => {
    const spread = k.keep[c] * (1 - k.lean[c]) * k.tauH[c], T = k.tauR[c] + spread, A = k.soil[c], clear = exp(-(k.tauR[c] * w[0] + spread * w[1])), flux = m * exp(-((1 - k.keep[c]) * k.tauH[c] * w[1] + k.tauO[c] * w[2]));
    const f = ((1 - A) * (0.5 + 0.75 * m + (0.5 - 0.75 * m) * exp(-T / m))) / (1 + 0.75 * T * (1 - A)), over = k.tauR[c] * thick(k.tall) + spread * thick(k.haze);
    const j = 0.5 * (1 - f) - 0.75 * f * over + 0.75 * m * (1 - clear), n = 0.5 * (f - clear);
    return [lit > 0 ? lit * exp(-(k.tauR[c] * w[0] + k.tauH[c] * w[1] + k.tauO[c] * w[2])) : 0, flux * max(0, j + n), flux * max(0, j - n)];
  });
  return { sun: each((c) => parts[c][0]), down: each((c) => parts[c][1]), up: each((c) => parts[c][2]) };
}

/** The same formulas for the graphics card. Heights are worked out from cG, (r - R)(r + R) of the camera, which is exact near the ground. */
const AIR = `
  struct Air { vec3 eye, sun, light, tauR, tauH, tauO, keep, lean, soil; float R, tall, haze, top, cG, disc, ball, cB; };
  uniform Air air;
  float bend(float x, float mu){ return sqrt(x) / (.661 * sqrt(x) * mu + .339 * sqrt(x * mu * mu + 5.51)); }
  vec3 upward(float h, float mu){
    float r = air.R + h, a = h - 1e4, z = 4e4 - h, above = h < 1e4 ? 1. : h < 2.5e4 ? 1. - a * a / 4.5e8 : h < 4e4 ? z * z / 4.5e8 : 0., side = r / (air.R + max(2.5e4, .86 * h + 5.6e3));
    return vec3(exp(min(40., -h / air.tall)) * bend(r / air.tall, mu), exp(min(40., -h / air.haze)) * bend(r / air.haze, mu), above / sqrt(max(1e-5, 1. - side * side * (1. - mu * mu))));
  }
  float dip(float h, float mu){ return h + (air.R + h) * mu * abs(mu) / (1. + sqrt(max(0., 1. - mu * mu))); }
  vec3 across(float h, float mu){ return mu >= 0. ? upward(h, mu) : 2. * upward(max(dip(h, mu), -.9 * air.R), 0.) - upward(h, -mu); }
  // Share of the Sun that is not behind the ground, averaged between two places on a ray, so no step shows in the sky.
  float lit(float a, float z, float h, float mu){ float soft = air.disc * (air.R + h) * abs(mu) + 1.; return clamp((max(a, z) + soft) / (abs(a - z) + 2. * soft), 0., 1.); }
  // As lightAt() in air.ts. round: light coming from all sides, per unit of solid angle.
  void lightAt(float h, float mu, out vec3 beam, out vec3 round, out vec3 down, out vec3 up){
    vec3 w = across(h, mu), spread = air.keep * (1. - air.lean) * air.tauH, T = air.tauR + spread, clear = exp(-(air.tauR * w.x + spread * w.y));
    float m = max(1e-6, h < 60. * air.tall ? exp(-h / air.tall) / w.x : mu); vec3 flux = m * exp(-((1. - air.keep) * air.tauH * w.y + air.tauO * w.z));
    vec3 f = (1. - air.soil) * (.5 + .75 * m + (.5 - .75 * m) * exp(-T / m)) / (1. + .75 * T * (1. - air.soil)), over = air.tauR * exp(-h / air.tall) + spread * exp(-h / air.haze);
    vec3 j = .5 * (1. - f) - .75 * f * over + .75 * m * (1. - clear), n = .5 * (f - clear);
    beam = exp(-(air.tauR * w.x + air.tauH * w.y + air.tauO * w.z)); round = flux * max(j, 0.) * .3183099; down = flux * max(j + n, 0.); up = flux * max(j - n, 0.);
  }
  // Height above the ground after t metres along a ray. b: dot(place it starts, way). A pixel on the planet's rim also looks through the planet, where air would be endlessly thick: hence the floor.
  float high(float cG, float b, float t){ float q = cG + t * (2. * b + t); return max(q / (sqrt(max(0., air.R * air.R + q)) + air.R), -air.tall); }`;

/** Makes a MeshStandardMaterial's shader take its light from the air at each point instead of at the camera. For ground seen from far away. */
export function patch(fragment: string) {
  const swap = (s: string, a: string, b: string) => { if (!s.includes(a)) throw new Error(`three.js changed: ${a}`); return s.replace(a, b); };
  const begin = swap(swap(swap(THREE.ShaderChunk.lights_fragment_begin,
    'vec3 geometryNormal = normal;', `vec3 geometryNormal = normal, beam, round, over, under;
      vec3 away = (vec4(-vViewPosition, 0.) * viewMatrix).xyz; float far = length(away), h = high(air.cG, dot(air.eye, away / far), far), mu = dot(air.eye + away, air.sun) / (air.R + h);
      lightAt(h, mu, beam, round, over, under); beam *= lit(dip(h, mu), dip(h, mu), h, mu) * air.light; over *= air.light; under *= air.light;`),
    'getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color = beam;'),
    'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', 'irradiance += mix(under, over, .5 + .5 * dot(geometryNormal, mat3(viewMatrix) * (air.eye + away) / (air.R + h)));');
  return swap(swap(fragment, '#include <common>', `#include <common>\n${AIR}`), '#include <lights_fragment_begin>', begin);
}

/** Read inside the triangle, not at the pixel's middle: far ground is thinner than a pixel, and three.js would guess past its ends. */
const inside = (side: 'in' | 'out') => `#undef varying\n#define varying centroid ${side}\n`;

const PASS = `
  varying vec3 vDir; uniform sampler2D near, depth, milky; uniform vec2 edge; uniform float haze; uniform int steps;
  ${AIR}
  #ifdef USE_REVERSED_DEPTH_BUFFER
    bool empty(float d){ return d <= 0.; }
    float away(float d){ return edge.x * edge.y / (d * (edge.y - edge.x) + edge.x); }
    float back(float z){ return edge.x * (edge.y - z) / (z * (edge.y - edge.x)); }
  #else
    bool empty(float d){ return d >= 1.; }
    float away(float d){ return exp2(d * log2(edge.y + 1.)) - 1.; }
    float back(float z){ return log2(z + 1.) / log2(edge.y + 1.); }
  #endif
  vec3 airAt(float h){ return vec3(exp(-h / air.tall), exp(-h / air.haze), max(0., 1. - abs(h - 2.5e4) / 1.5e4)); }
  // Light picked up between the camera and end, metres away (below zero: all the way out). gone: what the air takes from anything behind it.
  vec3 march(vec3 rd, float b, vec3 side, float end, out vec3 gone){
    vec3 sum = vec3(0.); gone = vec3(0.); float edgeG = air.top * (2. * air.R + air.top), cG = air.cG, c = dot(rd, air.sun), up = dot(air.eye, air.sun), start = 0.;
    bool outside = cG > edgeG; float dA = outside ? (air.R + air.top) * (air.R + air.top) - dot(side, side) : b * b - cG + edgeG;
    if (air.top <= 0. || dA <= 0. || (outside && b > 0.)) return sum;
    float root = sqrt(dA), stop = root - b;
    if (outside) { start = -b - root; up += start * c; cG = edgeG; b = -root; stop = 2. * root; } // begin where the ray enters the air: exact from any distance
    if (end >= 0.) stop = min(stop, end - start);
    if (stop <= 0.) return sum;
    float low = clamp(-b, 0., stop), a = -sqrt(low), z = sqrt(stop - low), t = 0., h = high(cG, b, 0.), shade = dip(h, up / (air.R + h)); vec3 here = airAt(h), g = air.lean, beam, round, beamA, roundA, x, y;
    vec3 phase = .0795775 * (1. - g * g) / pow(1. + g * g - 2. * g * c, vec3(1.5)); float phaseR = .0596831 * (1. + c * c);
    for (int i = 1; i <= steps; i++) { // steps are shortest around the lowest point of the ray
      float u = mix(a, z, float(i) / float(steps)), next = low + u * abs(u), dt = next - t, m = t + .5 * dt, hm = high(cG, b, m), hn = high(cG, b, next), mu = (up + m * c) / (air.R + hm), shadeN = dip(hn, (up + next * c) / (air.R + hn));
      vec3 then = airAt(hn), much = (here + 4. * airAt(hm) + then) * dt / 6., dR = air.tauR * much.x / air.tall, dH = air.tauH * much.y / air.haze, d = dR + dH + air.tauO * much.z / 1.5e4, e = exp(-d);
      lightAt(hm, mu, beam, round, x, y);
      if (max(d.r, d.b) > .1) { // in thick air what we see comes from the near part of the step, not its middle
        lightAt(h, (up + t * c) / (air.R + h), beamA, roundA, x, y); vec3 k = clamp(2. / max(d, .01) - 2. * e / max(1. - e, .01), 0., 1.); beam = mix(beamA, beam, k); round = mix(roundA, round, k); }
      sum += exp(-gone) * (dR * (phaseR * beam * lit(shade, shadeN, hm, mu) + round) + air.keep * dH * (phase * beam * lit(shade, shadeN, hm, mu) + round)) * mix((1. - e) / max(d, 1e-6), 1. - .5 * d, lessThan(d, vec3(.01)));
      gone += d; t = next; h = hn; here = then; shade = shadeN;
    }
    return sum * air.light;
  }
  ivec2 beside(ivec2 at, int i){ return clamp(at + ivec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5), ivec2(0), textureSize(depth, 0) - 1); }
  void main(){
    float slant = length(vDir); vec3 rd = vDir / slant; ivec2 at = ivec2(gl_FragCoord.xy); vec4 solid = texelFetch(near, at, 0); float d = texelFetch(depth, at, 0).r, z[5], z1 = 1e20, z2 = 0.;
    // A pixel on an edge holds two things at two distances. Its neighbours say which, so each gets the air that belongs to it.
    // shortcut: colour tells how much of the pixel each fills, so two equally dark things in bright haze keep a slightly rough edge, average a depth of our own in alpha when that shows
    z[4] = empty(d) ? 0. : away(d); if (z[4] > 0.) z1 = z2 = z[4];
    if (solid.a > 0.) for (int i = 0; i < 4; i++) { float e = texelFetch(depth, beside(at, i), 0).r; z[i] = empty(e) ? 0. : away(e); if (z[i] > 0.) { z1 = min(z1, z[i]); z2 = max(z2, z[i]); } }
    float part = 1.; vec3 one = solid.rgb / max(solid.a, 1e-3), two = one;
    if (solid.a >= 1. && z2 > 1.1 * z1) {
      vec4 a = vec4(0.), c = vec4(0.); float mid = sqrt(z1 * z2);
      for (int i = 0; i < 4; i++) if (z[i] > 0.) { vec4 q = vec4(texelFetch(near, beside(at, i), 0).rgb, 1.); if (z[i] < mid) a += q; else c += q; }
      one = a.a > 0. ? a.rgb / a.a : solid.rgb; two = c.a > 0. ? c.rgb / c.a : solid.rgb; vec3 split = one - two; float s = dot(split, split); part = s > 1e-6 ? clamp(dot(solid.rgb - two, split) / s, 0., 1.) : step(z[4], mid);
      vec3 rest = solid.rgb - mix(two, one, part); one += rest; two += rest;
    } else if (solid.a >= 1.) z1 = z[4];
    // The planet as a plain ball, for wherever no ground has been made yet.
    float b = dot(air.eye, rd); vec3 side = air.eye - rd * b; float dG = air.cB > air.ball * air.ball ? air.ball * air.ball - dot(side, side) : b * b - air.cB, blur = fwidth(dG), pixel = length(fwidth(rd)) * .6, off = length(rd - air.sun);
    float ball = air.R > 0. && b < 0. && air.cB > 0. ? clamp(.5 + dG / max(blur, 1e-9 * air.R), 0., 1.) : 0., tBall = air.cB / (-b + sqrt(max(dG, 0.))), stars = 0.; vec3 color = vec3(0.);
    for (int k = 0; k < 4; k++) { // the nearer thing, the farther one, the ball, the sky. Only a pixel on an edge needs more than one
      float share = k == 0 ? solid.a * part : k == 1 ? solid.a * (1. - part) : (1. - solid.a) * (k == 2 ? ball : 1. - ball); if (share < .004) continue;
      vec3 gone, behind, glow = march(rd, b, side, k == 0 ? z1 * slant : k == 1 ? z2 * slant : k == 2 ? tBall : -1., gone), through = exp(-gone);
      if (k < 2) behind = k == 0 ? one : two;
      else if (k == 2) {
        float mu = (dot(air.eye, air.sun) + tBall * dot(rd, air.sun)) / air.ball, low = dip(0., mu); vec3 beam, round, down, up; lightAt(0., mu, beam, round, down, up);
        behind = air.soil * .3183099 * air.light * (beam * lit(low, low, 0., mu) * max(mu, 0.) + down);
      } else {
        float bright = dot(glow, vec3(.2, .7, .1)) * 1500., fade = 1. / (1. + bright * bright), rim = off / air.disc; stars = share * fade * dot(through, vec3(.33)); // the eye loses faint stars in a bright sky long before the air hides them
        vec3 m = pow(textureLod(milky, vec2(.5 - atan(rd.y, rd.x) / 6.2831853, asin(clamp(rd.z, -1., 1.)) / 3.14159265 + .5), 0.).rgb, vec3(2.2));
        behind = mix(m, vec3(dot(m, vec3(.3, .5, .2))) * vec3(.9, .97, 1.1), .45) * haze * fade + air.light * ${(900 / SUN).toFixed(1)} * (.4 + .6 * sqrt(max(0., 1. - rim * rim))) * smoothstep(air.disc + pixel, air.disc - pixel, off);
      }
      color += share * (behind * through + glow);
    }
    gl_FragColor = vec4(min(color, 2000.), stars); gl_FragDepth = empty(d) && ball > .5 ? back(tBall / slant) : d;
  }`;

const NOWHERE = airOf({ id: '', gm: 1, radius: 1, at: [0, 0, 0], air: null, sea: null, tint: [0, 0, 0] });

/** The air pass: takes the picture and depth of the solid things, puts the planet's ball, the sky and the Sun behind them and air in front. Its alpha says how much of a star shows through. */
export class Air {
  private air = { value: { eye: [0, 0, 0] as V3, sun: [1, 0, 0] as V3, light: [0, 0, 0] as V3, cG: 1, disc: 0.00465, ball: 0, cB: 1, ...NOWHERE } };
  uniforms = { air: this.air, near: { value: null as THREE.Texture | null }, depth: { value: null as THREE.Texture | null }, milky: { value: null as THREE.Texture | null }, edge: { value: new THREE.Vector2() }, haze: { value: 0.17 }, steps: { value: 16 }, turn: { value: new THREE.Matrix3() }, lens: { value: new THREE.Matrix4() } };
  material = new THREE.ShaderMaterial({
    uniforms: this.uniforms, depthFunc: THREE.AlwaysDepth, fragmentShader: PASS,
    vertexShader: 'varying vec3 vDir; uniform mat3 turn; uniform mat4 lens; void main(){ vDir = turn * vec3((position.x + lens[2][0]) / lens[0][0], (position.y + lens[2][1]) / lens[1][1], -1.); gl_Position = vec4(position.xy, 0., 1.); }',
  });

  /** Everything big is worked out here in 64-bit; the graphics card only gets differences. Returns the light at the camera. */
  set(cam: THREE.PerspectiveCamera, p: Planet | null, sun: { way: V3; tint: V3; strength: number; size: number }) {
    const v = this.air.value, u = this.uniforms, light = each((c) => sun.tint[c] * sun.strength), e = cam.matrixWorld.elements;
    u.turn.value.setFromMatrix4(cam.matrixWorld); u.lens.value.copy(cam.projectionMatrix); u.edge.value.set(cam.near, cam.far);
    Object.assign(v, { sun: sun.way, light, disc: sun.size });
    if (!p) { Object.assign(v, NOWHERE, { R: 0, eye: each((c) => sun.way[c] * 1e12), cG: 1e24, ball: 0, cB: 1e24 }); return { up: [0, 0, 1] as V3, sun: light, down: [0, 0, 0] as V3, under: [0, 0, 0] as V3 }; }
    const eye = each((c) => e[12 + c] - p.at[c]), r = Math.hypot(...eye), up = each((c) => eye[c] / r), mu = up[0] * sun.way[0] + up[1] * sun.way[1] + up[2] * sun.way[2], look = airOf(p), h = r - p.radius, ball = p.radius + (p.low ?? 0);
    Object.assign(v, look, { eye, cG: h * (r + p.radius), ball, cB: (r - ball) * (r + ball) });
    const here = lightAt(look, h, mu, sun.size), ground = lightAt(look, min(h, look.top), mu, sun.size), wide = min(1, (p.radius / r) ** 2); // the planet lights things above it less the smaller it looks
    return { up, sun: each((c) => here.sun[c] * light[c]), down: each((c) => here.down[c] * light[c]), under: each((c) => ground.up[c] * light[c] * wide) };
  }
  /** For the material of ground tiles, before it is first drawn. */
  light(m: THREE.MeshStandardMaterial) { const first = m.onBeforeCompile, key = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => { first.call(m, s, r); s.uniforms.air = this.air; s.fragmentShader = inside('in') + patch(s.fragmentShader); s.vertexShader = inside('out') + s.vertexShader; }; m.customProgramCacheKey = () => `air ${key}`; return m; }
  dispose() { this.material.dispose(); this.uniforms.milky.value?.dispose(); }
}
