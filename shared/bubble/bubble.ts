import R from '@dimforge/rapier3d-simd-compat';
import type { Body, Bubble, Hit, Outside, Patch, Shape, Stuff, Turn, V3 } from '../sim.ts';
import { add, back, cross, dot, size, times, turn, unitTurn } from './place.ts';

/**
 * Solid things in a region a few km wide. Rapier works out what happens where they touch.
 * Rapier counts in 32 bits, which far from the middle is only good to a quarter of a millimetre and drops slow motion altogether. So every flight is worked out here in 64 bits, and Rapier's answer is only taken for things that touched something.
 */
export type Contact = Omit<Bubble, 'join' | 'cut' | 'joints' | 'blast'>;

/** Friction and bounce. Where two things meet, the more slippery one decides the friction and the bouncier one the bounce. The ground has 1 and 0, so there the thing itself decides. */
const FEEL: Record<Stuff, [grip: number, bounce: number]> = { steel: [0.55, 0.5], aluminium: [0.45, 0.4], wood: [0.4, 0.4], ice: [0.05, 0.3], rock: [0.7, 0.25], rubber: [0.9, 0.8], glass: [0.4, 0.6] };
/** Gentler touches than this are not reported (m/s). */
const TOUCH = 0.05;
/** The ground's triangles lie this much lower (m) under a skin as thick, so its surface is where it was. Things press a few mm into what they lie on, and without the skin Rapier's check for fast things then catches on the edge of every triangle: a ball rolling at 10 m/s stood still for one step at each. */
const SKIN = 1 / 64;
/** Rapier holds everything under 400 m/s, and lets thin things dip through the ground from about 380. Faster than this we fly things ourselves, and look along their path for what they hit. */
const FAST = 300;
// shortcut: Rapier also holds spin under an eighth of a turn a step, 47 rad/s at 60 steps a second. In flight that doesn't matter here, but a thing that rolls or rubs loses the rest: a ball 10 cm in radius rolls at 4.7 m/s at most. Take shorter steps when small wheels have to run fast.
const TWIRL = Math.PI / 4;

interface One extends Body {
  rb: R.RigidBody; parts: R.Collider[]; volume: number;
  /** What resists spinning, per kg, along its own three axes, and how those lie in the body. */ lean: V3; axes: Turn;
  /** Pushes for the next step: force, and turning effect round the middle. */ force: V3; twist: V3;
  /** Speed-up from all forces, as Rapier last heard it, and the turning effect. */ told: V3; toldTwist: V3; /** The same, exact and new every step. */ pull: V3; torque: V3;
  /** Place and speed as Rapier had them before the step. */ was: V3; wasV: V3; /** Slept through this step so far, and touched something in the last one. */ still: boolean; touched: boolean; /** Where it was, and how it lay, when it last really moved. */ spot: V3; lay: Turn; /** Seconds of this step it still has to fly. */ left: number;
}

const xyz = ({ x, y, z }: R.Vector): V3 => [x, y, z], vec = ([x, y, z]: V3) => ({ x, y, z }), quat = ([x, y, z, w]: Turn) => ({ x, y, z, w }), short = (a: V3): V3 => [Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])];
const near = (a: V3 | Turn, b: V3 | Turn, by: number) => Math.abs(a[0] - b[0]) <= by && Math.abs(a[1] - b[1]) <= by && Math.abs(a[2] - b[2]) <= by && Math.abs((a[3] ?? 0) - (b[3] ?? 0)) <= by;
const ZERO: V3 = [0, 0, 0];

function form(s: Shape) {
  const d = 'box' in s ? R.ColliderDesc.cuboid(s.box[0] / 2, s.box[1] / 2, s.box[2] / 2) : 'ball' in s ? R.ColliderDesc.ball(s.ball) : 'tube' in s ? R.ColliderDesc.cylinder(s.tube[1] / 2, s.tube[0]) : R.ColliderDesc.convexHull(s.hull);
  if (!d) throw new Error('A hull needs at least four points that are not in one plane'); return d;
}
/** Turns a spin (rad/s) into the turning motion it holds, per kg, or back again. */
function held(m: One, facing: Turn, a: V3, undo = false): V3 { const q = times(facing, m.axes), b = back(q, a), l = m.lean; return turn(q, undo ? [b[0] / l[0], b[1] / l[1], b[2] / l[2]] : [b[0] * l[0], b[1] * l[1], b[2] * l[2]]); }
/** How far a spin turns something in dt seconds. */
const about = (a: V3, dt: number): Turn => { const n = size(a), s = n && Math.sin((n * dt) / 2) / n; return [a[0] * s, a[1] * s, a[2] * s, Math.cos((n * dt) / 2)]; };

/** Free spinning for dt seconds in a bubble that turns by W. Seen from outside, only a push changes the turning motion a thing holds, whatever its shape. */
function tumble(m: One, W: V3, dt: number): [Turn, V3] {
  // q is how the body's own three axes lie, own() the spin along them that goes with the turning motion it holds.
  const l = m.lean, kick = (a: V3) => add(a, m.torque, dt / 2 / m.kg), L = kick(held(m, m.facing, add(m.spin, W))), own = (q: Turn, L: V3): V3 => { const b = back(q, L); return [b[0] / l[0], b[1] / l[1], b[2] / l[2]]; };
  let q = times(m.facing, m.axes); const w = turn(q, own(q, L)), fast = size(w);
  if (size(cross(L, w)) <= 1e-9 * size(L) * fast) q = times(about(w, dt), q); // a ball, a cube, or a spin round one of its own axes: that stays as it is
  else {
    // Steps of a tenth of a radian or less.
    const n = Math.min(64, Math.ceil((fast * dt) / 0.1)), h = dt / n / 12, rate = (q: Turn) => { const b = own(q, L); return times(q, [b[0], b[1], b[2], 0]); }, on = (q: Turn, d: Turn, k: number): Turn => [q[0] + d[0] * k, q[1] + d[1] * k, q[2] + d[2] * k, q[3] + d[3] * k];
    for (let i = 0; i < n; i++) { const a = rate(q), b = rate(on(q, a, 3 * h)), c = rate(on(q, b, 3 * h)), d = rate(on(q, c, 6 * h)); q = unitTurn(on(on(on(on(q, a, h), b, 2 * h), c, 2 * h), d, h)); }
  }
  const by = about(W, -dt), [x, y, z, k] = m.axes; q = unitTurn(times(by, q)); return [times(q, [-x, -y, -z, k]), add(turn(q, own(q, turn(by, kick(L)))), W, -1)];
}

// shortcut: Rapier's contacts are a little soft. Something 100 times as heavy as what it stands on presses a few cm into it, and at 10,000 times it sinks right in. More solver rounds don't help. Look at contact_natural_frequency when ships land on toys (M2).
// shortcut: a box that lands perfectly flat bounces a little to one side, as Rapier settles its corners one after another.
export async function makeBubble(): Promise<Contact> {
  await R.init();
  const world = new R.World(vec(ZERO)), events = new R.EventQueue(true), all = new Map<number, One>(), owner = new Map<number, [One, number]>(), land = new Map<string, { c: R.Collider; at: V3 }>(), nap: One[] = [];
  // Rapier splits a step into this many and adds the pull before each, so a fall comes out a little longer than the exact half.
  const falls = (world.numSolverIterations + 1) / (2 * world.numSolverIterations);
  let last = 0, hits: Hit[] = [];

  const body = ({ id, stuff, at, v, facing, spin, kg, kelvin, shapes }: One): Body => ({ id, stuff, at, v, facing, spin, kg, kelvin, shapes });
  /** Tells Rapier where a thing is. */
  const put = (m: One, wake: boolean) => { m.rb.setTranslation(vec(m.at), wake); m.rb.setLinvel(vec(m.v), wake); m.rb.setRotation(quat(m.facing), wake); m.rb.setAngvel(vec(m.spin), wake); m.was = short(m.at); m.wasV = short(m.v); };

  function lay(patches: Patch[], pull: Outside['pull']) {
    for (const p of patches) if (!land.has(p.id)) {
      const g = pull([p.points[0], p.points[1], p.points[2]], ZERO), at = add(ZERO, g, SKIN / (size(g) || 1)), c = world.createCollider(R.ColliderDesc.trimesh(p.points, p.index, R.TriMeshFlags.FIX_INTERNAL_EDGES).setTranslation(...at).setContactSkin(SKIN).setFriction(1).setRestitution(0).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitutionCombineRule(R.CoefficientCombineRule.Max)); land.set(p.id, { at, c });
    }
    if (land.size > patches.length) for (const [id, { c }] of land) if (!patches.some((p) => p.id === id)) { world.removeCollider(c, true); land.delete(id); }
  }

  /** Notes that two things meet at a place, N being the way from a to b. Returns how fast they close in there, and by how much a push of 1 Ns between them changes that. */
  function meet(a: One, b: One | undefined, at: V3, N: V3): [speed: number, ease: number] {
    const side = (o?: One) => { if (!o) return [0, 0]; const r = add(at, o.at, -1), t = cross(r, N); return [dot(add(o.v, cross(o.spin, r)), N), (1 + dot(t, held(o, o.facing, t, true))) / o.kg]; }, [v1, k1] = side(a), [v2, k2] = side(b), speed = v1 - v2, ease = k1 + k2;
    if (speed > TOUCH) {
      // Things made of several shapes, or lying across two patches, meet more than once in a step. Only the hardest counts.
      const hit: Hit = { a: a.id, b: b?.id ?? 0, at, speed, joules: (speed * speed) / 2 / ease }, same = hits.findIndex((h) => (h.a === hit.a && h.b === hit.b) || (h.a === hit.b && h.b === hit.a));
      if (same < 0) hits.push(hit); else if (hits[same].joules < hit.joules) hits[same] = hit;
    }
    return [speed, ease];
  }

  /** Rapier says two things began to touch. Works from how they moved just before. */
  // shortcut: things that already touch and then slap together again are not reported. When breaking needs that (M2), use Rapier's contact forces.
  function touch(h1: number, h2: number) {
    let [a, b] = [h1, h2].map((h) => owner.get(h)), normal: V3 = ZERO, sum: V3 = ZERO, n = 0;
    world.contactPair(world.getCollider(h1), world.getCollider(h2), (f, flipped) => {
      const k = f.numContacts(), first = flipped !== !!a; // is the first of Rapier's two the one we know the shape of?
      for (let i = 0; i < k; i++) { const p = first ? f.localContactPoint1(i) : f.localContactPoint2(i); if (p) { sum = add(sum, xyz(p)); n++; } }
      normal = add(normal, xyz(f.normal()), flipped ? -k : k);
    });
    if (!n) return; if (!a) { [a, b] = [b, a]; normal = add(ZERO, normal, -1); }
    const [m, part] = a!, s = m.shapes[part]; meet(m, b?.[0], add(m.at, turn(m.facing, add(s.at, turn(s.facing, add(ZERO, sum, 1 / n))))), add(ZERO, normal, 1 / size(normal)));
  }

  /** Flies a very fast thing along its way through this step. Where something is in the way, both get the push that such a bounce gives. */
  // shortcut: what it hits is taken as standing still for the step, so two things that are both this fast miss each other about half the time. There is no friction, and what was laid or added in this same step is not seen yet. At these speeds things should break (M2), not bounce.
  function strike(m: One) {
    for (let k = 0; k < 4 && size(m.v) > FAST; k++) {
      let toi = Infinity, N = ZERO, arm = ZERO, b: One | undefined;
      m.shapes.forEach((s, i) => {
        const off = turn(m.facing, s.at), q = times(m.facing, s.facing), h = world.castShape(vec(add(m.at, off)), quat(q), vec(m.v), m.parts[i].shape, SKIN, m.left, false, undefined, undefined, undefined, m.rb);
        if (h && h.time_of_impact < toi) { toi = h.time_of_impact; N = add(ZERO, xyz(h.normal1), -1); arm = add(off, turn(q, xyz(h.witness2))); b = owner.get(h.collider.handle)?.[0]; }
      });
      if (toi === Infinity) return;
      go(m, add(m.at, m.v, toi), m.v); m.left -= toi; const at = add(m.at, arm), [speed, ease] = meet(m, b, at, N), bounce = 1 + Math.max(FEEL[m.stuff][1], b ? FEEL[b.stuff][1] : 0);
      for (const [o, way] of [[m, -1], [b, 1]] as [One | undefined, number][]) if (o) { const push = add(ZERO, N, (Math.max(0, speed) * bounce * way) / ease); o.v = add(o.v, push, 1 / o.kg); o.spin = add(o.spin, held(o, o.facing, cross(add(at, o.at, -1), push), true), 1 / o.kg); o.still = false; put(o, true); }
    }
    if (size(m.v) > FAST) m.left = 0;
  }

  /** Moves a thing on. Whatever a hard hit or a whirl does to it, its middle stays on its side of the ground. Says whether it had to be held back. */
  function go(m: One, at: V3, v: V3) {
    const d = add(at, m.at, -1), wall = land.size && (size(m.v) > 6 || size(m.spin) > 15) ? world.castRayAndGetNormal(new R.Ray(vec(m.at), vec(d)), 1, false, R.QueryFilterFlags.ONLY_FIXED) : null;
    if (!wall) { m.at = at; m.v = v; return false; }
    const n = xyz(wall.normal); m.at = add(add(m.at, d, wall.timeOfImpact), n, SKIN); m.v = add(v, n, -Math.min(0, dot(v, n))); return true;
  }

  return {
    add(b) {
      if (!(b.kg > 0) || !b.shapes.length) throw new Error('A thing needs a mass and a shape');
      const forms = b.shapes.map((s) => form(s.shape)), rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setCcdEnabled(true).setSoftCcdPrediction(FAST / 60)) /* the first only stops things at the ground, the second at each other */, [grip, bounce] = FEEL[b.stuff];
      const parts = forms.map((f, i) => world.createCollider(f.setDensity(1).setTranslation(...b.shapes[i].at).setRotation(quat(b.shapes[i].facing)).setFriction(grip).setRestitution(bounce).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitutionCombineRule(R.CoefficientCombineRule.Max).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), rb));
      rb.recomputeMassPropertiesFromColliders();
      // A thing's place is its centre of mass, or it would not fly straight. Lopsided things get their shapes moved over to suit.
      const volume = rb.mass(); if (!(volume > 0)) { world.removeRigidBody(rb); throw new Error('A shape needs a size in every direction'); }
      const mid = xyz(rb.localCom()), arm = turn(b.facing, mid), lopsided = size(mid) > 1e-6, shapes = lopsided ? b.shapes.map((s) => ({ ...s, at: add(s.at, mid, -1) })) : b.shapes;
      parts.forEach((c, i) => { if (lopsided) c.setTranslationWrtParent(vec(shapes[i].at)); c.setDensity(b.kg / volume); }); rb.recomputeMassPropertiesFromColliders();
      const lean = xyz(rb.principalInertia()).map((x) => x / b.kg) as V3, { x, y, z, w } = rb.principalInertiaLocalFrame();
      const m: One = { ...b, id: ++last, shapes, at: lopsided ? add(b.at, arm) : b.at, v: lopsided ? add(b.v, cross(b.spin, arm)) : b.v, facing: unitTurn(b.facing), rb, parts, volume, lean, axes: unitTurn([x, y, z, w]), force: ZERO, twist: ZERO, told: ZERO, toldTwist: ZERO, pull: ZERO, torque: ZERO, was: ZERO, wasV: ZERO, still: false, touched: false, spot: b.at, lay: b.facing, left: 0 };
      put(m, true); all.set(m.id, m); parts.forEach((c, i) => owner.set(c.handle, [m, i])); return m.id;
    },
    take(id) { const m = all.get(id)!; for (const c of m.parts) owner.delete(c.handle); all.delete(id); world.removeRigidBody(m.rb); return body(m); },
    weigh(id, kg) { const m = all.get(id)!; m.kg = kg; for (const c of m.parts) c.setDensity(kg / m.volume); m.told = [NaN, 0, 0]; },
    push(id, newtons, at) { const m = all.get(id)!; m.force = add(m.force, newtons); if (at) m.twist = add(m.twist, cross(add(at, m.at, -1), newtons)); },
    move(at, v) {
      for (const m of all.values()) { if (m.rb.isSleeping()) nap.push(m); m.at = add(m.at, at, -1); m.spot = add(m.spot, at, -1); m.v = add(m.v, v, -1); put(m, false); }
      // Off and on again, or Rapier keeps using where the ground was and throws everything on it into the air.
      for (const l of land.values()) { l.at = add(l.at, at, -1); l.c.setTranslation(vec(l.at)); l.c.setEnabled(false); l.c.setEnabled(true); }
    },
    step(o, dt) {
      lay(o.patches(), o.pull); world.timestep = dt; hits = [];
      const { facing, turning } = o.place, W = back(facing, turning), turns = size(W);
      for (const m of all.values()) {
        const asleep = m.rb.isSleeping(), push = 1 / m.kg; let a = add(o.pull(m.at, m.v), m.force, push);
        // The pull half way through the step, there and at that speed, stands for all of it.
        if (!asleep) a = add(o.pull(add(add(m.at, m.v, dt / 2), a, (dt * dt) / 8), add(m.v, a, dt / 2)), m.force, push);
        m.pull = a; m.left = dt; m.torque = m.twist; m.force = m.twist = ZERO;
        const same = near(a, m.told, 1e-4);
        if ((m.still = asleep && same && near(m.torque, m.toldTwist, 0))) continue;
        if (!same) { m.told = a; m.rb.resetForces(true); m.rb.addForce({ x: a[0] * m.kg, y: a[1] * m.kg, z: a[2] * m.kg }, true); }
        // A spinning thing that touches the ground feels the ground turn under it. In flight tumble() sees to that.
        let t = m.torque; if (m.touched && turns * size(m.spin) > 1e-4) { const w = m.spin, all = held(m, m.facing, add(w, W)); t = add(t, add(add(cross(w, held(m, m.facing, W)), held(m, m.facing, cross(w, W)), -1), cross(W, all)), -m.kg); }
        if (!near(t, m.toldTwist, 1e-5 * m.kg * m.lean[0])) { m.toldTwist = t; m.rb.resetTorques(true); m.rb.addTorque(vec(t), true); }
      }
      for (const m of all.values()) if (size(m.v) > FAST) strike(m);
      world.step(events);
      events.drainCollisionEvents((a, b, began) => { if (began) touch(a, b); });
      // What touches a very fast thing doesn't take Rapier's answer either: the fast one won't, and half a push would be lost.
      const beside = new Set<One>(); for (const m of all.values()) if (size(m.v) >= FAST) for (const c of m.parts) world.contactPairsWith(c, (d) => { const a = owner.get(d.handle); if (a) beside.add(a[0]); });
      for (const m of all.values()) {
        const { rb } = m; if (m.still && rb.isSleeping()) continue;
        const at = xyz(rb.translation()), v = xyz(rb.linvel()), spin = xyz(rb.angvel()), fast = size(m.v), lies = (): Turn => { const { x, y, z, w } = rb.rotation(); return [x, y, z, w]; };
        // Did it go where its forces alone would have taken it? Then nothing touched it.
        m.touched = m.still || (fast < FAST && !beside.has(m) && !(near(v, add(m.wasV, m.told, dt), 2e-6 + 5e-7 * fast + 1e-6 * size(m.told) * dt) && near(at, add(add(m.was, m.wasV, dt), m.told, dt * dt * falls), 1e-4 + 1e-6 * size(m.at))));
        if (!m.touched) {
          const [f, s] = tumble(m, W, dt), twisted = size(s) * dt < 0.9 * TWIRL && !near(spin, s, 1e-4 + 1e-6 * size(s) + 0.1 * size(add(s, m.spin, -1)));
          go(m, add(add(m.at, m.v, m.left), m.pull, (m.left * m.left) / 2), add(m.v, m.pull, dt)); m.facing = twisted ? lies() : f; m.spin = twisted ? spin : s; put(m, true); continue;
        }
        m.spin = spin; m.facing = lies();
        if (go(m, at, v)) put(m, true); else { m.was = at; m.wasV = v; }
        // Rapier puts to sleep what has been slow for half a second, also when it is only just starting to roll or fall over. So its clock starts again with every mm or 0.03 degrees. With no ground there is nothing to rest on.
        if (!land.size || !near(m.at, m.spot, 1e-3) || !near(m.facing, m.lay, 3e-4)) { rb.wakeUp(); m.spot = m.at; m.lay = m.facing; }
      }
      // Moving the middle wakes what was asleep for one step.
      for (const m of nap.splice(0)) if (all.has(m.id) && size(m.v) < 0.01) { m.rb.sleep(); m.v = m.spin = m.wasV = ZERO; }
    },
    bodies: () => Array.from(all.values(), body), hits: () => hits,
    awake() { let n = 0; for (const m of all.values()) if (!m.rb.isSleeping()) n++; return n; },
  };
}
