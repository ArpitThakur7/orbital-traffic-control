/** What the ship, the worlds and the sandbox agree on. Changed only when both tracks are joined (docs/phase-7-plan.md). */
// Axes: the Earth's equator of J2000, z to the north. Metres, seconds, radians, kilograms, kelvin.
export type V3 = [number, number, number];
export type Turn = [number, number, number, number]; // x, y, z, w

/** One universe. pull = gravity x gm / r^2 x (1e7 / r)^(fade - 2). fade is 2 in ours, 1.9 to 2.2 elsewhere. */
export interface Laws { gravity: number; fade: number; air: number }

/** Something big enough to pull. gm in m3/s2. */
export interface Orb { id: string; gm: number; radius: number; at: V3; v: V3; facing: Turn; spin: V3; air: Air | null; sea: Sea | null }
export interface Air { pascal: number; kelvin: number; /** kg per mole */ gas: number }
export interface Sea { /** metres from the planet's centre */ level: number; kgm3: number }

/** Where a bubble is and how it moves, in its star system. facing turns the bubble's axes into the star system's. turning, along the star system's axes, is zero in space and the planet's spin on the ground. On the ground the bubble's x is east, y north and z up. */
export interface Place { at: V3; v: V3; facing: Turn; turning: V3; near: string | null }
/** Solid ground: the same finest triangles that are drawn, in the bubble's frame, counter-clockwise seen from above. Changed ground needs a new id. */
export interface Patch { id: string; points: Float32Array; index: Uint32Array }
/** What the sky tells the bubble, in the bubble's frame. A flat test floor is one patch that never changes. */
export interface Outside {
  place: Place; pull(p: V3, v: V3): V3; patches(): Patch[];
  air(p: V3): { kgm3: number; kelvin: number; /** kg per mole */ gas: number; wind: V3 };
  /** deep: metres under the surface, negative above it */ sea(p: V3): { deep: number; kgm3: number } | null;
}

/** Full sizes for a box. A tube lies along y. */
export type Shape = { box: V3 } | { ball: number } | { tube: [radius: number, length: number] } | { hull: Float32Array };
export type Stuff = 'steel' | 'aluminium' | 'wood' | 'ice' | 'rock' | 'rubber' | 'glass';
/** Something in the toy box. at is its centre of mass. In a bubble v and spin are along the bubble's axes. */
export interface Thing { shape: Shape; stuff: Stuff; at: V3; v: V3; facing: Turn; spin: V3 }
/** Something in the world. The ship is one of these too: several shapes, and a mass that falls as fuel burns. */
export interface Body extends Omit<Thing, 'shape'> { id: number; kg: number; kelvin: number; shapes: { shape: Shape; at: V3; facing: Turn }[] }
export interface Joint { id: number; kind: 'rope' | 'hinge' | 'spring' | 'motor' | 'weld'; a: number; b: number; atA: V3; atB: V3; axis: V3; length: number; force: number }
/** b is 0 when a hit the ground. */
export interface Hit { a: number; b: number; at: V3; speed: number; joules: number }
/** Things left on a planet. */
export interface Saved { address: string; lat: number; lon: number; bodies: Body[]; joints: Joint[] }

/** What the bubble offers. */
export interface Bubble {
  add(b: Omit<Body, 'id'>): number; take(id: number): Body; weigh(id: number, kg: number): void;
  join(j: Omit<Joint, 'id'>): number; cut(id: number): void; joints(): Joint[];
  /** For the next step only, both in the bubble's frame. */ push(id: number, newtons: V3, at?: V3): void; blast(at: V3, joules: number): void;
  /** Moves the bubble's middle by this place and speed. */ move(at: V3, v: V3): void;
  /** dt: 1/60 s or less. Faster time is more steps, slow motion is shorter ones. */ step(o: Outside, dt: number): void; bodies(): Body[]; hits(): Hit[]; /** How many things are not asleep. */ awake(): number;
}
/** From worker to screen. spots: place then facing, 7 numbers for each id. kelvin: one for each id. joints: the full list, only when one came or went. */
export interface Frame { t: number; ids: Int32Array; spots: Float32Array; kelvin: Float32Array; added: Body[]; removed: number[]; hits: Hit[]; joints: Joint[] | null }
