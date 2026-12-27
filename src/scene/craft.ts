import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dice, type Fragment } from '../../shared/breakup.ts';

export type Craft = 'iridium' | 'strela' | 'starlink' | 'telescope' | 'cubesat' | 'satellite' | 'rocket' | 'junk';
type Skin = 'gold' | 'silver' | 'solar' | 'metal' | 'dark' | 'white';

// ---- Surfaces, drawn once in code -------------------------------------------------------------------------------

function canvas(size: number, draw: (g: CanvasRenderingContext2D) => void) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }

const painted = (size: number, draw: (g: CanvasRenderingContext2D) => void) => { const t = canvas(size, draw); t.colorSpace = THREE.SRGBColorSpace; return t; };

/** Crumpled foil: small flat facets, each tilted its own way, at two sizes. Wraps at the edges. */
function crumple(size = 256) {
  const d = dice(11), facets = ([[60, 0.42], [260, 0.24]] as const).map(([n, tilt]) => Array.from({ length: n }, () => ({ x: d.next(), y: d.next(), tx: d.normal(0, tilt), ty: d.normal(0, tilt) })));
  return canvas(size, (g) => {
    const im = g.createImageData(size, size), n = new THREE.Vector3();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      n.set(0, 0, 1);
      for (const list of facets) { let f = list[0], near = 9; for (const c of list) { let dx = Math.abs(x / size - c.x), dy = Math.abs(y / size - c.y); if (dx > 0.5) dx = 1 - dx; if (dy > 0.5) dy = 1 - dy; const q = dx * dx + dy * dy; if (q < near) { near = q; f = c; } } n.x += f.tx; n.y += f.ty; }
      n.normalize(); im.data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * size + x) * 4);
    }
    g.putImageData(im, 0, 0);
  });
}

const cells = () => painted(256, (g) => {
  g.fillStyle = '#9aa3ad'; g.fillRect(0, 0, 256, 256);
  const d = dice(5);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = d.next() * 10; g.fillStyle = `rgb(${10 + v * 0.5},${18 + v},${52 + v * 2.4})`; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    g.fillStyle = 'rgba(170,185,205,.28)'; for (let k = 1; k < 8; k++) g.fillRect(x * 64 + 2, y * 64 + k * 8, 60, 0.8);
    g.fillRect(x * 64 + 20, y * 64 + 2, 1.6, 60); g.fillRect(x * 64 + 42, y * 64 + 2, 1.6, 60);
  }
});

const plates = () => painted(512, (g) => {
  g.fillStyle = '#cfd2d2'; g.fillRect(0, 0, 512, 512);
  const d = dice(9);
  for (let k = 0; k < 70; k++) { const v = 185 + d.next() * 50; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.floor(d.next() * 8) * 64, Math.floor(d.next() * 8) * 64, 64 * Math.ceil(d.next() * 3), 64 * Math.ceil(d.next() * 2)); }
  g.strokeStyle = 'rgba(40,44,48,.5)'; g.lineWidth = 1.5; for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64, 512); g.moveTo(0, k * 64); g.lineTo(512, k * 64); g.stroke(); }
  g.fillStyle = 'rgba(40,44,48,.55)'; for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (x % 4 === 0 || y % 4 === 0) g.fillRect(x * 16 + 3, y * 16 + 3, 1.6, 1.6);
});

function skins(): Record<Skin, THREE.MeshStandardMaterial> {
  const foil = crumple(), m = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o });
  foil.repeat.set(3, 3);
  return {
    gold: m({ color: 0xd9a441, metalness: 1, roughness: 0.36, normalMap: foil, normalScale: new THREE.Vector2(0.8, 0.8) }),
    silver: m({ color: 0xc9ced2, metalness: 1, roughness: 0.34, normalMap: foil, normalScale: new THREE.Vector2(0.16, 0.16) }),
    solar: m({ map: cells(), metalness: 0.55, roughness: 0.2 }),
    metal: m({ color: 0x8d9296, metalness: 0.9, roughness: 0.42 }),
    dark: m({ color: 0x1b1d20, metalness: 0.3, roughness: 0.6 }),
    white: m({ map: plates(), metalness: 0.1, roughness: 0.55 }),
  };
}

// ---- Shapes, in metres. x: direction of travel, z: away from the Earth ------------------------------------------

type Part = [Skin, THREE.BufferGeometry];
interface Pose { at?: [number, number, number]; turn?: [number, number, number] }

function shapes(cell: number) {
  const put = (g: THREE.BufferGeometry, { at = [0, 0, 0], turn = [0, 0, 0] }: Pose) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1)));
  const cut = (x: number) => Math.min(40, Math.max(1, Math.round(x / cell))), rescale = (g: THREE.BufferGeometry, f: (i: number) => [number, number]) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const [u, v] = f(i); uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); } return g; };
  return {
    box(skin: Skin, w: number, d: number, h: number, pose: Pose = {}, tile = 1): Part {
      const g = new THREE.BoxGeometry(w, d, h, cut(w), cut(d), cut(h)), n = g.attributes.normal;
      rescale(g, (i) => (Math.abs(n.getX(i)) > 0.5 ? [h / tile, d / tile] : Math.abs(n.getY(i)) > 0.5 ? [w / tile, h / tile] : [w / tile, d / tile]));
      return [skin, put(g, pose)];
    },
    tube(skin: Skin, r0: number, r1: number, h: number, pose: Pose = {}, open = false, tile = 1, sides = 32): Part {
      return [skin, put(rescale(new THREE.CylinderGeometry(r0, r1, h, sides, cut(h), open), () => [Math.max(1, Math.round((r0 * 6.28) / tile)), h / tile]).rotateX(Math.PI / 2), pose)];
    },
    dish(r: number, pose: Pose = {}): Part { return ['white', put(new THREE.SphereGeometry(r * 1.3, 28, 8, 0, Math.PI * 2, 0, 0.88).translate(0, -r * 1.3, 0).rotateX(-Math.PI / 2), pose)]; },
  };
}

function build(kind: Craft, size: number, tilt: number): Part[] {
  const { box, tube, dish } = shapes(size / 22), d = dice(21), H = Math.PI / 2;
  // Boxes, brackets and sensors scattered over a surface: the small stuff that makes a machine look real.
  const clutter = (n: number, w: number, dd: number, h: number, scale: number): Part[] => Array.from({ length: n }, () => {
    const f = Math.floor(d.next() * 4), a = (d.next() - 0.5) * 0.85, b = (d.next() - 0.5) * 0.9, s = () => scale * (0.3 + d.next()), at: [number, number, number] = f < 2 ? [(f ? 1 : -1) * w / 2, a * dd, b * h] : [a * w, (f === 2 ? 1 : -1) * dd / 2, b * h];
    return box((['metal', 'dark', 'white', 'silver'] as const)[Math.floor(d.next() * 4)], s(), s(), s(), { at }, 0.5);
  });
  const wing = (sideY: number, start: number, len: number, wide: number, panels: number): Part[] => [
    tube('metal', 0.03 * wide, 0.03 * wide, len, { at: [0, sideY * (start + len / 2), 0], turn: [H, 0, 0] }, false, 1, 8),
    ...Array.from({ length: panels }, (_, k) => box('solar', wide, len / panels - 0.05, 0.035, { at: [0, sideY * (start + (k + 0.5) * (len / panels)), 0], turn: [0, tilt, 0] }, 0.62)),
  ];
  switch (kind) {
    case 'iridium': return [
      ['gold', new THREE.CylinderGeometry(0.62, 0.62, 3.6, 3, 14).rotateX(H)],
      ...[0, 1, 2].map((k) => { const a = (k / 3) * Math.PI * 2 + Math.PI / 3; return box('silver', 0.05, 0.86, 1.88, { at: [Math.cos(a) * 0.98, Math.sin(a) * 0.98, -1.25], turn: [0, 0, a] }, 1.4); }),
      ...wing(1, 0.7, 3.2, 1.25, 4), ...wing(-1, 0.7, 3.2, 1.25, 4),
      box('gold', 0.75, 0.75, 0.3, { at: [0, 0, 1.9] }, 0.6), tube('dark', 0.16, 0.2, 0.4, { at: [0.15, 0, -2] }), tube('metal', 0.05, 0.05, 0.9, { at: [-0.15, 0.1, -2.2] }), ...clutter(26, 0.62, 0.62, 3.2, 0.16),
    ];
    case 'strela': return [
      tube('solar', 1.0, 1.0, 2.1, {}, true, 0.62), tube('white', 0.6, 1.0, 0.5, { at: [0, 0, 1.3] }), tube('metal', 1.0, 0.75, 0.4, { at: [0, 0, -1.25] }),
      tube('metal', 0.035, 0.035, 5.2, { at: [0, 0, 4.1] }, false, 1, 8), tube('dark', 0.2, 0.2, 0.3, { at: [0, 0, 6.7] }),
      ...Array.from({ length: 6 }, (_, k) => tube('metal', 0.02, 0.02, 1.3, { at: [Math.cos(k * 1.047) * 0.95, Math.sin(k * 1.047) * 0.95, -1.8], turn: [Math.sin(k * 1.047) * 0.5, -Math.cos(k * 1.047) * 0.5, 0] }, false, 1, 6)), ...clutter(14, 1.3, 1.3, 0.5, 0.2).map(([s, g]): Part => [s, g.translate(0, 0, -1.3)]),
    ];
    case 'starlink': return [
      box('white', 2.9, 1.5, 0.18, {}, 1.4), box('dark', 2.6, 1.3, 0.05, { at: [0, 0, -0.12] }), ...Array.from({ length: 9 }, (_, k) => box('solar', 1.05, 2.7, 0.03, { at: [1.45 + 0.1, 0, 0.6 + k * 1.08], turn: [0, H, 0] }, 0.62)),
      tube('metal', 0.03, 0.03, 9.8, { at: [1.5, 0, 5] }, false, 1, 8), dish(0.28, { at: [-0.9, 0.35, -0.3], turn: [Math.PI, 0, 0] }), dish(0.28, { at: [-0.9, -0.35, -0.3], turn: [Math.PI, 0, 0] }), ...clutter(22, 2.6, 1.2, 0.2, 0.2),
    ];
    case 'telescope': return [
      tube('silver', 1.55, 1.55, 7.2, { at: [2.4, 0, 0], turn: [0, H, 0] }, true, 1.4, 48), tube('silver', 2.1, 2.1, 4.6, { at: [-3.4, 0, 0], turn: [0, H, 0] }, false, 1.4, 48), tube('dark', 1.45, 1.45, 0.1, { at: [2.2, 0, 0], turn: [0, H, 0] }, false, 1, 48),
      tube('white', 1.55, 1.55, 0.08, { at: [6.6, 0, 1.4], turn: [0, 0.5, 0] }, false, 1, 48), ...wing(1, 2.3, 4.6, 2.6, 3), ...wing(-1, 2.3, 4.6, 2.6, 3),
      tube('metal', 0.05, 0.05, 2.4, { at: [-0.8, 0, 2.6] }), dish(0.65, { at: [-0.8, 0, 3.9] }), ...clutter(50, 0.4, 4.1, 3.4, 0.35).map(([s, g]): Part => [s, g.translate(-3.4, 0, 0)]), ...Array.from({ length: 6 }, (_, k) => tube('metal', 1.6, 1.6, 0.07, { at: [-0.6 + k * 1.2, 0, 0], turn: [0, H, 0] }, true, 1, 48)),
    ];
    case 'cubesat': return [box('gold', 0.1, 0.1, 0.3, {}, 0.12), box('solar', 0.1, 0.3, 0.006, { at: [0, 0.22, 0.1] }, 0.1), box('solar', 0.1, 0.3, 0.006, { at: [0, -0.22, 0.1] }, 0.1), tube('dark', 0.035, 0.035, 0.03, { at: [0, 0, -0.16] }), ...clutter(14, 0.1, 0.1, 0.28, 0.018)];
    case 'rocket': return [
      tube('white', 1.2, 1.2, 6.4, { turn: [0, H, 0] }, false, 2, 48), tube('metal', 1.2, 0.8, 0.8, { at: [3.6, 0, 0], turn: [0, H, 0] }, false, 1, 48), tube('metal', 0.95, 1.2, 0.5, { at: [-3.45, 0, 0], turn: [0, -H, 0] }),
      tube('dark', 0.28, 0.75, 1.5, { at: [-4.4, 0, 0], turn: [0, H, 0] }, true, 1, 40), ...clutter(26, 6, 2.2, 0.9, 0.22), ...[0, 1, 2, 3].map((k) => tube('metal', 0.05, 0.05, 5.4, { at: [0, Math.cos(k * H + 0.6) * 1.24, Math.sin(k * H + 0.6) * 1.24], turn: [0, H, 0] }, false, 1, 8)),
    ];
    case 'junk': return [box('gold', 0.5, 0.36, 0.03, { turn: [0.3, 0.5, 0.2] }, 0.4), box('metal', 0.32, 0.2, 0.16, { at: [0.06, 0.02, 0.06], turn: [0.7, 0.2, 0] }), box('solar', 0.34, 0.24, 0.02, { at: [-0.14, 0.08, -0.06], turn: [1, 0.4, 0.3] }, 0.3), ...clutter(12, 0.3, 0.2, 0.2, 0.07)];
    default: return [
      box('gold', 1.7, 1.7, 2.3, {}, 1), box('silver', 1.74, 1.1, 1.5, { at: [0, 0, 0.1] }, 1), box('white', 1.85, 1.85, 0.12, { at: [0, 0, 1.2] }, 1.2), box('white', 1.85, 1.85, 0.12, { at: [0, 0, -1.2] }, 1.2), ...wing(1, 1.15, 5.4, 1.7, 4), ...wing(-1, 1.15, 5.4, 1.7, 4),
      dish(0.75, { at: [0.2, 0, -1.75], turn: [Math.PI, 0, 0] }), tube('metal', 0.05, 0.05, 0.6, { at: [0.2, 0, -1.5] }), dish(0.35, { at: [0.95, 0.3, 0.5], turn: [0, H, 0] }), tube('dark', 0.13, 0.2, 0.35, { at: [-0.4, 0.3, 1.4] }), tube('dark', 0.24, 0.24, 0.5, { at: [0.45, -0.4, -1.4] }), ...clutter(48, 1.72, 1.72, 2.1, 0.24),
    ];
  }
}

const SPAN: Record<Craft, number> = { iridium: 8, strela: 8, starlink: 10, telescope: 14, cubesat: 0.7, satellite: 13, rocket: 9.5, junk: 0.6 };

// ---- Breaking apart ---------------------------------------------------------------------------------------------

const VERTEX = `attribute vec3 aC; attribute vec3 aV; attribute vec4 aW; uniform float uT; varying float vHot;
  vec3 turned(vec3 q, float a, vec3 k){ return q * cos(a) + cross(k, q) * sin(a) + k * dot(k, q) * (1. - cos(a)); }
  float since(){ return max(0., uT - aW.w); }
  float turn(){ float t = since(); return length(aW.xyz) * .03 * log(t / .03 + sqrt(1. + t * t / 9e-4)); }`;

/** Teaches a material to fly apart: every shard leaves when the shock reaches it, tumbles, and starts out glowing. */
function breakable(m: THREE.Material, uT: { value: number }, glow: boolean) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = uT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERTEX)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (uT > 0.) objectNormal = turned(objectNormal, turn(), normalize(aW.xyz));')
      .replace('#include <begin_vertex>', 'vec3 transformed = uT > 0. ? aC + turned(position - aC, turn(), normalize(aW.xyz)) + aV * since() : position; vHot = uT > aW.w ? exp(-since() * (60. + 200. * fract(aC.x * 7.3 + aC.z * 3.1))) * exp(-aW.w * 420.) : 0.;');
    if (glow) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHot;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .34, .07) * vHot * vHot * 16.;');
  };
  return m;
}

export interface Wreck { group: THREE.Group; radius: number; uT: { value: number }; dispose(): void }

/**
 * A craft that can break. Its shards take their speeds from the simulated pieces, matched so each one leaves roughly away from the hit.
 * `tilt` turns the solar wings to the Sun. `broken` is the share of the craft that comes apart; the rest stays whole.
 */
export function makeWreck(kind: Craft, pieces: Fragment[], toLocal: (dv: number[]) => number[], broken: number, tilt: number, scale = 1): Wreck {
  const d = dice(kind.length * 7 + 1), span = SPAN[kind], bySkin = new Map<Skin, THREE.BufferGeometry[]>(), uT = { value: -1 }, group = new THREE.Group(), all = skins(), radius = (span * scale) / 2;
  for (const [skin, g] of build(kind, span, tilt)) { const flat = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(k)) flat.deleteAttribute(k); if (bySkin.has(skin)) bySkin.get(skin)!.push(flat); else bySkin.set(skin, [flat]); }
  const parts = [...bySkin].map(([skin, list]) => [skin, mergeGeometries(list)!.scale(scale, scale, scale)] as const);

  const middles: THREE.Vector3[] = [], v = new THREE.Vector3();
  for (const [, g] of parts) { const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) middles.push(new THREE.Vector3().fromBufferAttribute(p, i).add(v.fromBufferAttribute(p, i + 1)).add(v.fromBufferAttribute(p, i + 2)).divideScalar(3)); }
  const big = [...pieces].sort((a, b) => b.size - a.size).slice(0, 2600).map((f) => new THREE.Vector3(...(toLocal(f.dv) as [number, number, number])).multiplyScalar(1000));
  const reach = Math.max(...middles.map((m) => m.length())), limit = broken >= 1 ? Infinity : reach * Math.cbrt(Math.max(0.004, broken));
  const shards = Array.from({ length: Math.min(1300, middles.length) }, () => {
    const c = middles[Math.floor(d.next() * middles.length)].clone(), way = c.clone().normalize(); let best = new THREE.Vector3(...d.direction()).multiplyScalar(80), score = -2;
    for (let k = 0; k < 10 && big.length; k++) { const f = big[Math.floor(d.next() * big.length)], a = f.clone().normalize().dot(way); if (a > score) { score = a; best = f; } }
    const axis = new THREE.Vector3(...d.direction()).multiplyScalar(8 + d.next() * 50);
    // The shock crosses metal at about 5 km/s.
    return { c, vel: best, turn: [axis.x, axis.y, axis.z, c.length() < limit ? c.length() / 5000 + d.next() * 2e-4 : 1e12] };
  });
  let at = 0;
  for (const [skin, g] of parts) {
    const n = g.attributes.position.count, C = new Float32Array(n * 3), V = new Float32Array(n * 3), S = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 3) {
      const m = middles[at++]; let s = shards[0], near = Infinity;
      for (const x of shards) { const q = x.c.distanceToSquared(m); if (q < near) { near = q; s = x; } }
      for (let k = i; k < i + 3; k++) { C.set([s.c.x, s.c.y, s.c.z], k * 3); V.set([s.vel.x, s.vel.y, s.vel.z], k * 3); S.set(s.turn, k * 4); }
    }
    g.setAttribute('aC', new THREE.BufferAttribute(C, 3)).setAttribute('aV', new THREE.BufferAttribute(V, 3)).setAttribute('aW', new THREE.BufferAttribute(S, 4));
    const mesh = new THREE.Mesh(g, breakable(all[skin], uT, true));
    mesh.customDepthMaterial = breakable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), uT, false);
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    group, radius, uT,
    dispose() { for (const [, g] of parts) g.dispose(); for (const m of Object.values(all)) { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); } },
  };
}

/** One piece seen close: a torn plate, foil or a bent lump, `size` metres at its longest. Its true shape is unknown, so this one is made up from what it probably is. */
export function makePiece(size: number, am: number, seed: number) {
  const d = dice(seed + 1), all = skins(), skin: Skin = am > 1 ? 'gold' : am > 0.3 ? 'solar' : am > 0.12 ? 'white' : am > 0.03 ? 'silver' : 'metal', flat = am > 0.12, m = all[skin]; m.side = THREE.DoubleSide;
  const plate = (long: number, wide: number, thick: number, bend: number, points: number) => {
    const shape = new THREE.Shape(Array.from({ length: points }, (_, k) => { const a = ((k + d.next() * 0.7) / points) * Math.PI * 2, r = 0.62 + 0.38 * d.next(); return new THREE.Vector2((Math.cos(a) * r * long) / 2, (Math.sin(a) * r * wide) / 2); }));
    const flatOne = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -thick / 2), g = subdivide(flatOne, flat ? 5 : 3), p = g.attributes.position, uv = new Float32Array(p.count * 2), f = d.next() * 6, q = d.next() * 6;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) / long, y = p.getY(i) / wide; uv.set([x * 1.6 + 0.5, y * 1.6 + 0.5], i * 2); p.setZ(i, p.getZ(i) + bend * long * (0.55 * x * x + 0.16 * Math.sin(x * 9 + f) * Math.cos(y * 7 + q) + 0.07 * Math.sin(x * 23 + y * 19 + q))); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
  };
  const sheets = [plate(1, flat ? 0.72 : 0.5, flat ? 0.012 : 0.05, am > 1 ? 0.55 : flat ? 0.3 : 0.12, 11)]; if (!flat) for (let k = 0; k < 3; k++) sheets.push(plate(0.45 + 0.3 * d.next(), 0.3, 0.04, 0.2, 8).rotateX(d.next() * 3).rotateY(0.5 + d.next()).translate((d.next() - 0.5) * 0.4, (d.next() - 0.5) * 0.2, 0.08));
  const g = mergeGeometries(sheets)!; g.computeBoundingSphere(); const fit = 1 / (2 * g.boundingSphere!.radius); g.translate(...(g.boundingSphere!.center.negate().toArray() as [number, number, number])).scale(size * fit, size * fit, size * fit);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.rotation.set(d.next() * 6, d.next() * 6, 0);
  return { mesh, dispose() { g.dispose(); for (const x of Object.values(all)) { x.map?.dispose(); x.normalMap?.dispose(); x.dispose(); } } };
}
/** Cuts every triangle into four, a few times over, so a plate can bend. */
function subdivide(g: THREE.BufferGeometry, times: number) {
  let p = Array.from((g.index ? g.toNonIndexed() : g).attributes.position.array);
  for (let n = 0; n < times; n++) { const out: number[] = []; for (let i = 0; i < p.length; i += 9) { const a = p.slice(i, i + 3), b = p.slice(i + 3, i + 6), e = p.slice(i + 6, i + 9), m = (u: number[], v: number[]) => u.map((x, k) => (x + v[k]) / 2), ab = m(a, b), be = m(b, e), ea = m(e, a); out.push(...a, ...ab, ...ea, ...ab, ...b, ...be, ...ea, ...be, ...e, ...ab, ...be, ...ea); } p = out; }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p), 3));
}
