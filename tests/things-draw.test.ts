import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { Body, Frame } from '../shared/sim.ts';
import { Things } from '../src/scene/things/things.ts';

test('things are drawn where the engine says, and are gone once it lets them go', () => {
  const scene = new THREE.Scene(), things = new Things(scene), body = (id: number): Body => ({ id, stuff: 'wood', at: [0, 0, 0], v: [0, 0, 0], facing: [0, 0, 0, 1], spin: [0, 0, 0], kg: 1, kelvin: 290, shapes: [{ shape: { box: [1, 2, 3] }, at: [0, 0, 1], facing: [0, 0, 0, 1] }] });
  const frame = (o: Partial<Frame>): Frame => ({ t: 0, ids: new Int32Array(0), spots: new Float32Array(0), kelvin: new Float32Array(0), added: [], removed: [], hits: [], joints: null, ...o }), seen = () => { const out: number[][] = []; scene.updateMatrixWorld(); scene.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o.getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4) || 0)); }); return out; };
  // The second lies on its side, so its shape, 1 m along its own z, is off to one side.
  things.take(frame({ added: [body(1), body(2)], ids: Int32Array.of(1, 2), spots: Float32Array.of(5, 6, 7, 0, 0, 0, 1, -1, -2, -3, 0, Math.SQRT1_2, 0, Math.SQRT1_2) })); expect(seen()).toEqual([[5, 6, 8], [0, -2, -3]]);
  things.take(frame({ removed: [1], ids: Int32Array.of(2), spots: Float32Array.of(9, 9, 9, 0, 0, 0, 1) })); expect(seen()).toEqual([[9, 9, 10]]);
  things.dispose(); expect(scene.children).toEqual([]);
});
