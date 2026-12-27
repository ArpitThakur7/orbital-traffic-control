import * as THREE from 'three';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-110m.json';
import { EARTH_KM } from '../../shared/orbit.ts';

type Atlas = Topology<{ land: GeometryCollection; countries: GeometryCollection }>;

function drawMap(topo = atlas as unknown as Atlas, outlines = true) {
  const W = 4096, H = 2048, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = W; c.height = H;
  const trace = (line: number[][]) => line.forEach(([lon, lat], i) => g[i ? 'lineTo' : 'moveTo'](((lon + 180) / 360) * W, ((90 - lat) / 180) * H));
  // Coastlines that cross the date line are unrolled past the map edge and drawn again one turn over, so no line runs across the whole map.
  const ring = (line: number[][]) => {
    let turn = 0;
    const out = line.map(([lon, lat], i) => { if (i) { const step = lon - line[i - 1][0]; if (step > 180) turn -= 360; else if (step < -180) turn += 360; } return [lon + turn, lat]; });
    if (Math.abs(turn) === 360) out.push([out.at(-1)![0], -90], [out[0][0], -90]); // Antarctica goes all the way round: close it through the pole
    const lons = out.map((p) => p[0]);
    for (const shift of [-360, 0, 360]) if (Math.min(...lons) + shift < 180 && Math.max(...lons) + shift > -180) trace(out.map(([lon, lat]) => [lon + shift, lat]));
  };
  g.fillStyle = '#1b262c'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#26343b'; g.lineWidth = 2; g.beginPath();
  for (let lon = -180; lon <= 180; lon += 30) trace([[lon, -90], [lon, 90]]);
  for (let lat = -60; lat <= 60; lat += 30) trace([[-180, lat], [180, lat]]);
  g.stroke();
  g.fillStyle = '#35444b'; g.strokeStyle = '#6d838c'; g.lineWidth = 2.5; g.beginPath();
  for (const f of feature(topo, topo.objects.land).features) if (f.geometry.type === 'MultiPolygon') f.geometry.coordinates.flat().forEach(ring); else if (f.geometry.type === 'Polygon') f.geometry.coordinates.forEach(ring);
  g.fill('evenodd');
  if (!outlines) return c;
  g.stroke();
  g.strokeStyle = '#52656e'; g.lineWidth = 1.5; g.beginPath();
  mesh(topo, topo.objects.countries, (a, b) => a !== b).coordinates.forEach(ring);
  g.stroke();
  return c;
}

/** Unlit map with the real night side darkened. The sun uniform is a direction in the satellites' frame. */
export function makeEarth(detail = 96) {
  const map = new THREE.CanvasTexture(drawMap());
  map.anisotropy = 8;
  const geo = new THREE.SphereGeometry(EARTH_KM, detail, Math.round(detail * 0.66)).rotateX(Math.PI / 2);
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, sun: { value: new THREE.Vector3(1, 0, 0) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv=uv; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform sampler2D map; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; void main(){ float day=smoothstep(-.12,.12,dot(normalize(vN),sun)); gl_FragColor=vec4(texture2D(map,vUv).rgb*mix(.6,1.06,day),1.); }',
  }));
}

/** Swaps in finer land for close-up views, with borders as real lines so they stay sharp at any distance. */
export async function sharpen(earth: ReturnType<typeof makeEarth>) {
  const topo = (await import('world-atlas/countries-50m.json')).default as unknown as Atlas, map = new THREE.CanvasTexture(drawMap(topo, false));
  map.anisotropy = 8;
  earth.material.uniforms.map.value.dispose();
  earth.material.uniforms.map.value = map;
  const lines = (borders: ReturnType<typeof mesh>, hex: string) => {
    const at: number[] = [], R = EARTH_KM + 3, put = ([lon, lat]: number[]) => { const a = (lon * Math.PI) / 180, b = (lat * Math.PI) / 180; at.push(R * Math.cos(b) * Math.cos(a), R * Math.cos(b) * Math.sin(a), R * Math.sin(b)); };
    for (const l of borders.coordinates) for (let i = 1; i < l.length; i++) { put(l[i - 1]); put(l[i]); }
    earth.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)), new THREE.LineBasicMaterial({ color: new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace) })));
  };
  lines(mesh(topo, topo.objects.countries, (a, b) => a !== b), '#4a5c65');
  lines(mesh(topo, topo.objects.countries, (a, b) => a === b), '#7d949d');
}
