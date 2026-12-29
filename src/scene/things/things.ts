import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type { Body, Frame, Shape, Stuff } from '../../../shared/sim.ts';

const LOOK: Record<Stuff, [color: number, metalness: number, roughness: number]> = { steel: [0x8d9296, 0.9, 0.42], aluminium: [0xc9ced2, 0.9, 0.3], wood: [0xa5764a, 0, 0.8], ice: [0xbfe0ee, 0, 0.12], rock: [0x7a736b, 0, 0.95], rubber: [0xb8402f, 0, 0.7], glass: [0x9fc7bd, 0.1, 0.06] };

function form(s: Shape) {
  if ('box' in s) return new THREE.BoxGeometry(...s.box); if ('ball' in s) return new THREE.SphereGeometry(s.ball, 32, 20); if ('tube' in s) return new THREE.CylinderGeometry(s.tube[0], s.tube[0], s.tube[1], 32);
  return new ConvexGeometry(Array.from({ length: s.hull.length / 3 }, (_, i) => new THREE.Vector3().fromArray(s.hull, i * 3)));
}

/** Draws the solid things of a bubble in a scene it is given. */
export class Things {
  private group = new THREE.Group(); private all = new Map<number, THREE.Group>(); private skins = Object.fromEntries(Object.entries(LOOK).map(([k, [color, metalness, roughness]]) => [k, new THREE.MeshStandardMaterial({ color, metalness, roughness })])) as Record<Stuff, THREE.MeshStandardMaterial>;
  constructor(private scene: THREE.Scene) { scene.add(this.group); }

  /** Every frame from the worker has to come through here, or things that came and went are missed. */
  take(f: Frame) {
    for (const b of f.added) this.add(b); for (const id of f.removed) this.drop(id);
    f.ids.forEach((id, i) => { const g = this.all.get(id); if (!g) return; g.position.fromArray(f.spots, i * 7); g.quaternion.fromArray(f.spots, i * 7 + 3); });
  }
  private add(b: Body) {
    const g = new THREE.Group(); this.group.add(g); this.all.set(b.id, g);
    for (const s of b.shapes) { const m = new THREE.Mesh(form(s.shape), this.skins[b.stuff]); m.position.set(...s.at); m.quaternion.set(...s.facing); m.castShadow = m.receiveShadow = true; g.add(m); }
  }
  private drop(id: number) { const g = this.all.get(id); if (!g) return; this.all.delete(id); this.group.remove(g); for (const m of g.children) (m as THREE.Mesh).geometry.dispose(); }
  dispose() { for (const id of [...this.all.keys()]) this.drop(id); this.scene.remove(this.group); for (const m of Object.values(this.skins)) m.dispose(); }
}
