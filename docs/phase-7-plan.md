# Phase 7: a real physics engine, a ship, and endless worlds

Status: paused on 29 December 2026, kept here for future work. M0 is built, except for the test on a real phone. M1 has not been started. Results: `docs/phase-7-m0-results.md`.

## What you get

- **Fly.** A ship you fly from Earth orbit to the Moon, the planets, other stars, other galaxies and other universes. Real thrust, fuel, orbits and heat. An autopilot can hold steady, circle, travel and land for you, and you can switch it off.
- **Sandbox.** Solid things that bounce, stack, roll, hang from ropes, float and break. Big experiments too: crash two planets, stop the Moon, swap the Sun for a black hole.
- **Both meet.** Land on any solid world up to 1.5 g, open the same toy box, and everything behaves the way that planet's gravity and air make it behave. Heavier worlds and gas giants you can circle, and the ship says why it can't land.

## What is wrong with the live engine today

| Now | Why it feels weak | After |
|---|---|---|
| Every object is a dot with a width | Nothing spins, bounces, stacks or rests on anything | Solid shapes with contact, friction, spin and joints |
| Only the Earth pulls properly. The Moon and Sun follow a formula | You can't move, crash or remove them | Planets, moons and stars all pull each other |
| Touching always means the same breakup formula | A slow bump and a 10 km/s crash end the same way | A bump bounces, a hard hit cracks, an orbital crash shatters |
| You watch from outside | Nothing to do after the first few buttons | You fly, land and build |

It stays as it is. It is tested, and it is the right tool for 20,000 satellites.

## Decisions

**Yours**
1. Real physics with help from an autopilot.
2. Land on planets and run experiments there. No walking on foot.
3. Ship and sandbox are built at the same time, by teams of agents (ultracode).

**Mine. Say if you disagree.**
1. **Two parts make the engine.** We write the space part ourselves: gravity, orbits, air, heat, breaking. Contact between solid objects comes from Rapier, a free physics library (Apache 2.0). Writing our own contact solver would take longest and end up worse.
2. **The ship's engine is invented, its physics is not.** A fusion engine: 100 t ship, 100 t fuel, exhaust at 1,000 km/s, 3.92 MN of push, which is 2 g with full tanks. That is enough for about 690 km/s of speed changes. The Moon is about 2.5 hours away and Mars 3 to 15 days, depending on where the planets are, and you can speed up time. Landing refuels it.
3. **The warp drive is fiction** and is labelled so. It only works far from planets, and only between stars.
4. **Every universe has its own laws.** Ours has the real ones. Others change how strong gravity is, how fast it fades with distance, and how thick air gets. Stars and planets there follow from those laws.
5. **Keep the current 3D set-up (WebGL).** The new WebGPU one can't run the shaders and film effects we already have.
6. **Ground is made on the processor, not the graphics card.** The ground you see and the ground you land on must be the same triangles.
7. **Every place says how real it is:** *Real*, *Measured size, invented surface*, or *Invented*. Near the ground on the Moon, Mars and the Earth it says how far down it is real. The Moon map has a point every 1.9 km, and everything finer is made up.

**Left out:** walking, other players, weapons, trading, alien life, cities on the ground, time slowing down near light speed, realistic water waves. Each can be added later without undoing anything here.

## What you see

```
 Fly
 +----------------------------------------------------------------+
 | Moon   real down to 2 km    Fuel  ########..  81%              |
 | 14.2 km up, falling 38 m/s  Speed 1.61 km/s                    |
 |                                                                |
 |                        ( target ring )                         |
 |                             -+-      <- where you are heading  |
 |                      . . . . . . . .    path ahead, drawn      |
 |                   .                     by the engine itself   |
 |  ~~~~~~~~ ground ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  |
 |                                                                |
 | [Hold steady] [Circle] [Travel to..] [Land]                    |
 | Throttle ======----     Time 1x 10x 1000x 100,000x             |
 |                                         [Map]  [Toy box]       |
 +----------------------------------------------------------------+
```

Keyboard: W/S pitch, A/D yaw, Q/E roll, Shift/Ctrl throttle, Space cuts the engine, M map, T toy box. Phone: two thumb pads. Every action also has a button.

Map: scroll out from ship, to planet, to star system, to nearby stars, to galaxy, to universe. Click a place, press Travel.

Sandbox: opens on a flat test floor with the same toy box. Pick up, throw, stack, join, blow up, slow time down, change gravity.

## How the engine works

Metres, seconds and radians everywhere in the new code. The old code keeps kilometres. Two layers run in one background worker, 60 steps a second. It reads the controls at every step and sends each result at once, so the screen is at most one step behind. `src/live.ts` is not copied here, because it runs over a second ahead.

### Layer 1: the sky (`shared/sky/`)
- Planets, moons and stars all pull each other. No fixed tracks. A fourth-order method that does not leak energy moves them.
- The step is 1/100 of the shortest orbit, or 1/100 of the fall time of the closest pair if that is shorter. Hits are checked along the path, not only at step ends. Between steps, positions come from the place, speed and pull at both ends.
- The ship and loose objects feel all of them but don't pull back. They use steps that shrink near a planet.
- The path ahead is the same code run forward on a copy.
- Each star system has its own zero point at its centre of mass. Out at Neptune, positions are still good to about 1 mm.
- Our system starts from NASA JPL Horizons, downloaded once by a job, in the frame of the Earth's equator of J2000. The satellite code uses the equator of today, about 0.38 degrees away, so real satellites are turned into J2000 when they are added. Pull strengths come from JPL directly (`gm`), because masses in kilograms are too rough. Until a planet's moons are added, its system centre is used, not the planet itself. Which way each planet faces comes from the published IAU figures.

### Layer 2: the bubble (`shared/bubble/`)
- A region about 5 km wide around the ship where Rapier handles contact. When the ship is 1 km from the middle, the bubble is moved back onto it, in place and, in space, in speed too. Everything inside is shifted by the same amount.
- **In space** it falls freely, so objects inside float. We add the small leftover pulls ourselves.
- **Near the ground** it turns with the planet, so the ground stands still and stacks can rest. We add the two turning effects (outward push and sideways drift) ourselves.
- **Switching.** The ground bubble starts below 2 km and under 100 m/s over the ground, and ends above 2.5 km or over 150 m/s, so it never flips back and forth. Until then layer 1 checks the ground along the ship's path. Touching it faster than that is a crash.
- Rapier's own gravity stays at zero. Every force comes from our code, so one set of laws rules both layers.
- An object that leaves the bubble carries on in layer 1. An object at rest on the ground is saved by latitude and longitude, and is there when you come back.
- **Time.** Rapier moves the ship while it flies in the ground bubble, or while loose objects are awake around it. Time then runs up to 4x, less when there are many. Otherwise time can run faster: 10x, 1,000x, 100,000x. Layer 1 then moves a flying ship, under thrust too, and a ship at rest on the ground is held to the turning planet. In space nothing loose goes to sleep, because Rapier would stop anything drifting slowly.

### Forces
| Force | Method |
|---|---|
| Gravity | Strength and fall-off from the universe's laws. The planet's bulge is included for the Earth |
| Air | Pushes on each face of each object, so shapes tumble, glide and slow down properly. Earth uses our existing air table; other planets use pressure, temperature and gas |
| Heat | Standard formula for the nose of a fast object (Sutton and Graves), balanced against glow. Too hot and it breaks up |
| Floating | Push equal to the weight of the liquid moved aside, plus liquid drag |
| Breaking | Each material has a strength. Above it, the object splits along random cracks into solid pieces, using the energy available. Above 40 J/g it uses the NASA breakup model we already have |

Air and heat live in `shared/forces.ts`, built from the tested formulas and materials in `shared/entry.ts`. Both layers call it, so a ship in orbit and a box beside it obey the same numbers.

### Endless worlds (`shared/cosmos/`)
- A place is an address: universe, galaxy, star, planet. The address makes a number, and the number makes the place. Nothing is stored, and the same address always gives the same place.
- Links work: `#fly/<universe>/<galaxy>/<star>/<planet>/<lat>/<lon>`.
- Only whole-number hashing and basic arithmetic decide what exists. Functions like `sin` and `log` can differ in the last digit between browsers, so they never decide anything. The existing `dice().next()` is safe; its `normal` and `direction` are not.
- Physics makes the planets. Star mass gives brightness and colour. Brightness and distance give temperature. Mass and temperature decide which gases stay. Gases decide the sky colour, pressure and weather. Mass and make-up give size and gravity. Orbits are spaced so they stay stable, worked out from that universe's own law of gravity.
- Real things come first. Real stars replace invented ones near the Sun, and 6,488 confirmed planets around 4,877 stars (NASA, checked 29 December 2026) sit where they belong. The surfaces of planets outside our system are invented and say so.

### Ground (`shared/ground/`)
- A cube wrapped into a ball, split into smaller tiles near the ship. Each tile is 65 x 65 points, made in background workers.
- The Moon, Mars and the Earth start from NASA height maps. Below their detail, and everywhere else, shapes are made: craters where there is no air, valleys where there is liquid, dunes where there is wind.
- Solid ground is the finest tiles under the ship and under each moving object, the same triangles that are drawn. They stay finest while something rests on them.

### Drawing (`src/scene/stage.ts` and `src/scene/world/`)
- **New drawing order.** 1: solid things, keeping their depth. 2: air as a full-screen pass that reads that depth and paints no ground. 3: flames, trails and lines, hidden by the same depth.
- **The air pass is new** and works for any planet's size, gas and sun colour. It takes its samples closer together near the ground. Light that bounces many times is added with the two-stream formula, total light at the ground = 1 / (1 + 0.75 x optical depth), and the same idea for each height. Without that, Venus would be black. `src/scene/space.ts` and the screens that use it stay as they are.
- **Earth** uses the cloud-free picture we already have in `job/cache/sky/day.jpg`, with clouds as their own layer.
- **Depth.** A reversed depth buffer, with a 32-bit float depth texture on the film target, lets one picture hold a bolt at 10 cm and a mountain at 300 km. Both three.js switches are set, reversed and logarithmic, so browsers without the first use the second. Our own shaders include three's log-depth lines, and the air pass reads both kinds. Markers are hidden by their distance in front of the camera, not by `z > 1`.
- The ship is always at zero and the world moves around it, so nothing shakes far from home.

## Who builds what

The two tracks never edit the same files, so they can run at once. Files both need are only changed in the steps marked *together*.

| Track A: ship and worlds | Track B: sandbox |
|---|---|
| `shared/sky/`, `shared/ship/`, `shared/cosmos/`, `shared/ground/` | `shared/bubble/`, `shared/things/`, `shared/big/` |
| `src/workers/fly.ts`, `src/workers/ground.ts` | `src/workers/sandbox.ts`, `src/workers/big.ts` |
| `src/scene/world/` | `src/scene/things/` |
| `src/screens/Fly.tsx`, `src/ui/fly/` with its own `fly.css` | `src/screens/Sandbox.tsx`, `src/ui/things/` with its own `things.css` |
| `job/solar.ts`, `job/stars.ts`, `job/maps.ts` | |
| `tests/fly-*.test.ts` | `tests/things-*.test.ts` |

*Together only:* `shared/sim.ts`, `shared/forces.ts`, `src/scene/stage.ts`, `src/App.tsx`, `src/route.ts`, `src/style.css`, `package.json`, `README.md`.

- Track A calls `shared/bubble/` but never edits it.
- `src/scene/things/` adds itself to a scene it is given and never makes its own renderer. `stage.ts` has the only one: renderer, camera, depth, drawing order, film effects and one sun.
- Both builders work in this one folder, each on its own port and running only its own tests. Errors in the other track's files are left alone until the join.

`shared/sim.ts` is the agreement between the tracks. This is how it started. The file itself is now the truth: it also says which way the axes point, and can tell how many things are awake.

```ts
// Axes: the Earth's equator of J2000, z to the north. Metres, seconds, radians, kilograms, kelvin.
export type V3 = [number, number, number];
export type Turn = [number, number, number, number]; // x, y, z, w

/** One universe. pull = gravity x gm / r^2 x (1e7 / r)^(fade - 2). fade is 2 in ours, 1.9 to 2.2 elsewhere. */
export interface Laws { gravity: number; fade: number; air: number }

/** Something big enough to pull. gm in m3/s2. */
export interface Orb { id: string; gm: number; radius: number; at: V3; v: V3; facing: Turn; spin: V3; air: Air | null; sea: Sea | null }
export interface Air { pascal: number; kelvin: number; /** kg per mole */ gas: number }
export interface Sea { /** metres from the planet's centre */ level: number; kgm3: number }

/** Where a bubble is and how it moves, in its star system. turning is zero in space, the planet's spin on the ground. */
export interface Place { at: V3; v: V3; facing: Turn; turning: V3; near: string | null }
/** Solid ground: the same finest triangles that are drawn, in the bubble's frame. */
export interface Patch { id: string; points: Float32Array; index: Uint32Array }
/** What the sky tells the bubble, in the bubble's frame. A flat test floor is one patch that never changes. */
export interface Outside {
  place: Place; pull(p: V3, v: V3): V3; patches(): Patch[];
  air(p: V3): { kgm3: number; kelvin: number; /** kg per mole */ gas: number; wind: V3 };
  /** deep: metres under the surface, negative above it */ sea(p: V3): { deep: number; kgm3: number } | null;
}

export type Shape = { box: V3 } | { ball: number } | { tube: [radius: number, length: number] } | { hull: Float32Array };
export type Stuff = 'steel' | 'aluminium' | 'wood' | 'ice' | 'rock' | 'rubber' | 'glass';
/** Something in the toy box. */
export interface Thing { shape: Shape; stuff: Stuff; at: V3; v: V3; facing: Turn; spin: V3 }
/** Something in the world. The ship is one of these too: several shapes, and a mass that falls as fuel burns. */
export interface Body extends Omit<Thing, 'shape'> { id: number; kg: number; kelvin: number; shapes: { shape: Shape; at: V3; facing: Turn }[] }
export interface Joint { id: number; kind: 'rope' | 'hinge' | 'spring' | 'motor' | 'weld'; a: number; b: number; atA: V3; atB: V3; axis: V3; length: number; force: number }
export interface Hit { a: number; b: number; at: V3; speed: number; joules: number }
/** Things left on a planet. */
export interface Saved { address: string; lat: number; lon: number; bodies: Body[]; joints: Joint[] }

/** What the bubble offers. */
export interface Bubble {
  add(b: Omit<Body, 'id'>): number; take(id: number): Body; weigh(id: number, kg: number): void;
  join(j: Omit<Joint, 'id'>): number; cut(id: number): void; joints(): Joint[];
  /** For the next step only, both in the bubble's frame. */ push(id: number, newtons: V3, at?: V3): void; blast(at: V3, joules: number): void;
  /** Moves the bubble's middle by this place and speed. */ move(at: V3, v: V3): void;
  /** dt: 1/60 s or less. Faster time is more steps, slow motion is shorter ones. */ step(o: Outside, dt: number): void; bodies(): Body[]; hits(): Hit[];
}
/** From worker to screen. spots: place then facing, 7 numbers for each id. kelvin: one for each id. joints: the full list, only when one came or went. */
export interface Frame { t: number; ids: Int32Array; spots: Float32Array; kelvin: Float32Array; added: Body[]; removed: number[]; hits: Hit[]; joints: Joint[] | null }
```

## Order of work

Each milestone runs as one ultracode workflow of about four agents: one builder per track, one who tries to break the physics, one who reviews the code. I join the work, check it in the browser at desktop and phone size, commit and push. You can play with the result after every milestone from M1 on.

### M0. Foundations (together)
- `shared/sim.ts`, `src/scene/stage.ts`, and the two empty screens and routes. They open without waiting for the satellite catalog; only the satellites near the Earth need it.
- A bubble with a flat floor, a patch of planet ground that turns with the planet, a ship body, and objects moving in and out, with the hand-over tests.
- A `worlds` command in `package.json`. It runs `job/solar.ts` now, and the star and map jobs once M1 and M3 bring them.
- Measure the risks:

| Question | Pass | If not |
|---|---|---|
| How much can Rapier handle? | Whole worker step with our forces. Record how many boxes fit in 8 ms (1x) and in 3 ms (4x) | Those numbers become the limits. Below 500 at 1x, try Jolt instead |
| Is depth good from 10 cm to 10,000 km? | No flicker, with the film effects on, with each of the two depth kinds | Draw far and near things in two passes |
| Is ground made fast enough? | 65 x 65 tile in 10 ms or less | Less fine detail |
| Is the new air right and fast? | Ground tiles in front, seen from 2 m up. Earth within 10% of a 2,000-sample reference overhead and at the horizon, no visible grain, Venus's ground lit, 8 ms or less of graphics-card time at 1080p | Work air out at half size |
| Can we crash planets? | 30 steps a second, lowering the number of particles until it does | Fewer particles, or computer only |
| Does it run on your phone? | You open one test page. It reports depth kind, boxes per step, tile time and air time | Phone gets its own lower limits |

Measured in M0 on this laptop:
- One tight pile, all awake: about 850 boxes at normal speed and 400 at 4x. Loose heaps cost less. The sandbox limit is 800 awake things at normal speed and 400 at 4x.
- Planet crashes: about 20,000 particles at 30 steps a second. The default is 10,000, where the first day takes about 100 s to watch.
- Finest ground tiles take 7.5 to 9.1 ms of the 10 allowed. Height maps add work to every point, so M1 measures this again.
- A spinning T-shaped handle flips over by itself, 15 times in a minute, as it does on the space station. Nothing extra is needed for spin.

M0 ends with a short results table, and the numbers in this plan change if it says so.

### M1. First flight, first toys (both tracks), then join
- **A:** the solar system from JPL data; ship with thrust, fuel, turning; hold steady, circle, travel, land; ground tiles; the Moon's real shape; time speed-up; the flight display; brightness that adapts by itself; shadows that reach past 60 m, for hills and craters.
- **B:** boxes, balls, tubes, ramps, seven materials; grab and throw; ropes, hinges, springs, motors; slow motion; gravity slider; save a set-up as a link. *Play: build a catapult. Knock down a tower in Moon gravity.*
- **Join:** the ship touches down on the Moon in the bubble. *Play: Earth orbit to the Moon, and land.*

### M2. Air, fire and breaking (together, both tracks, then join)
- **Together first:** `shared/forces.ts`.
- **A:** every planet and big moon; each planet's air and sky; showing the ship's heat; the real satellites near the Earth, with models when close. *Play: come in too steep on Mars and burn.*
- **B:** cracks and pieces; explosions; air and heat on every shape; floating and sinking. *Play: build a glider. Drop a glass ball in Venus's air.*
- **Join:** the toy box opens wherever you land. Hitting something with the ship breaks what should break. Things you leave behind are saved, and things that fly out of the bubble carry on.

### M3. Endless (both tracks)
- **A:** galaxies, stars and planets from addresses; real stars and planets in their places; the warp drive; the map from ship to universe. *Play: land on TRAPPIST-1e, a real planet about 41 light years away, then on one nobody has seen.*
- **B:** big experiments: crash two planets (melting, throwing out an arm of debris that gathers into clumps), stop the Moon, remove the Sun, three suns, collide two galaxies. After the first day of a planet crash, the debris runs on with gravity and sticking only, in longer steps. *Play: make a new moon the way ours was probably made.*

### M4. Other universes (both tracks), then join
- **A:** black holes that bend light, and a way through them; universes with other laws; stars and planets that follow from those laws.
- **B:** laws panel in the sandbox; swap the Sun for a black hole; the big experiments under any laws.
- **Join:** pick a universe, or type any word and it becomes one.

### M5. Finish (together)
Sound, reduced motion, phone detail levels, first-flight tips, group the menu (it would have 11 buttons in a row), README, limits page, screenshots.

## How we know it is right

Automatic checks, on top of the 71 that pass today:

| Check | Has to be | When |
|---|---|---|
| Going from sky to bubble and back, in space and at the ground | jumps less than 1 mm and 1 mm/s | M0 |
| Thrown ball on a turning planet | drifts sideways by the textbook amount, within 2% | M0 |
| Planets after one year against JPL | within 1,000 km | M1 |
| The Moon after 30 days against JPL | within 500 km | M1 |
| Total energy of the solar system over 100 years | changes by less than 1 part in 100 million | M1 |
| Size of each moon's orbit after 100 years | matches a run with smaller steps | M1 for ours, M2 for the rest |
| Stopped Moon | hits the Earth at about 9.9 km/s, energy kept until then | M1 |
| Ship around a lone round planet, no air, 100 laps | height changes by less than 1 m | M1 |
| The same with bulge, air and other bodies | within 10 m of a run with steps 10 times smaller | M2 |
| Fuel used against speed gained | rocket equation, within 0.1% | M1 |
| Drop time under five planets' gravity | within 1% of the textbook | M1 |
| Tower of 10 boxes, Earth and Moon gravity | still standing after 60 s | M1 |
| Bounces, and explosions from M2 | total momentum kept to 1 part in 10,000 | M1 |
| Ground you see against ground you hit | the same triangles, and the ship rests within 1 cm of them | M1 join |
| Autopilot landing, 100 random starts | all under 2 m/s with fuel left. Starts are on solid worlds under 1.5 g and leave at least 1.5 times the stopping distance | Moon in M1, five worlds in M2 |
| 1,000 generated systems | no crossing orbits. 50 of them run for 1,000 laps and keep every planet | M3, and again for other laws in M4 |
| Same address gives the same planet | The Node test saves 1,000 fingerprints. A test page compares them, opened by hand in Chrome and on your phone | M3 |

By eye, in the browser: no flicker, no gaps in the ground, no jump when tiles change, a steady 60 pictures a second on this laptop and 30 on a phone.

## Downloads this needs

Approving the plan covers these. Anything else, I ask first.

| What | From | Size | Licence |
|---|---|---|---|
| Rapier 0.21, faster build (`@dimforge/rapier3d-simd-compat`) | npm | 15.8 MB unpacked; visitors load only a part. The ordinary build is already here, inside `@types/three` | Apache 2.0 |
| Planet and moon positions | NASA JPL Horizons | under 1 MB | public |
| Confirmed planets | NASA Exoplanet Archive | a few MB | public, with credit |
| Stars with distances (AT-HYG 4.0, brightest part) | `codeberg.org/astronexus/athyg/media/branch/main/data/subsets/athyg_40_reduced_m10.csv.gz` | 27.6 MB | CC BY-SA 4.0: credit, and the same licence for our star file |
| Height of the Moon (`LDEM_16.IMG`) | NASA, LOLA | 33.2 MB | public |
| Height of Mars (`megt90n000eb.img`) | NASA, MOLA | 33.2 MB | public |
| Height of the Earth, pictures of other planets and moons | NASA, NOAA and USGS | I'll give sizes and ask before M2 | public |

Originals go to `job/cache`. The small finished files go to `public/worlds/`, which is saved in the project. JPL positions used for checking go to `tests/data/`. What visitors download grows from 17 MB to at most 45 MB in total, and each planet loads only when you go there.

## Biggest risks

1. **Handing objects between the two layers.** Most games of this kind shake or explode here. It is built and tested in M0, before anything stands on it.
2. **Ground right under the ship at high speed.** If tiles come too late you fall through. The ship slows its time, never its physics, until the ground is ready. In M0 the ground straight below was at most about 0.1 s late at 2 km/s.
3. **Too big.** Every milestone from M1 on is playable by itself. Stopping after any of them leaves something finished.
4. **Phones.** Fewer objects and simpler air there. Planet crashes may be computer only, though the laptop has six times the speed it needs. No real phone has been tested yet.

## How this plan was checked

Three agents attacked the first draft from different sides (physics, graphics, building in parallel) and a fourth tried to prove each complaint wrong. All 24 complaints held up, and it found 3 more. All 27 are fixed above. Eight were rated as breaking the plan, among them: engine burns stuck at 4x time, a bubble the ship could outrun, a stopped Moon passing through the Earth, air that could not appear in front of mountains, and a Moon landing that needed pieces from a later step.

A second round checked the rewritten plan and walked through M0 and M1 as a builder. It found 10 smaller gaps, also fixed above, and nothing that breaks the plan. The code block above compiles.
