# Phase 1: live Control Room (local)

**Goal:** a dashboard of every object we can load, moving in real time, with search, filters, time travel, object details and an Overhead sky view.

**Stack:** TypeScript, React, Vite, three.js, GSAP, satellite.js. Tests in Vitest. Executed in one session, task by task.

**Not in this phase:** deploy and the scheduled GitHub job (needs a repo and your OK), Space-Track (needs your account), collisions (Phase 2).

## Rules
- Only the job talks to CelesTrak: one download per update, stop on any error, never retry, keep the last good data.
- Orbits come from OMM fields, never TLE text. IDs may exceed 5 digits.
- Colour means object type. Red is reserved for close approaches and is not used yet.
- Location never leaves the browser. Reduced motion is respected.

## Tasks
1. **Data job** (`job/fetch.ts`, `job/catalog.ts`): `fetchOnce`, `buildCatalog`, `publish`. Tests: 403, 503, truncated file, shrunken catalog, missing SATCAT row.
2. **Orbit maths** (`shared/orbit.ts`): `toRecord`, `regime`, `altitudes`, `hermite`, `look`, `passes`. Tests: published SGP4 reference values, 6-digit ID, interpolation error, passes vs a brute-force scan.
3. **Scene** (`src/scene/globe.ts`, `src/workers/orbits.ts`, `src/clock.ts`): points, Earth, picking, orbit line, scrubbing.
4. **Panels** (`src/ui/*`): traffic filters, altitude skyline, owners, search, strip bay, time bar, data age.
5. **Overhead** (`src/screens/Overhead.tsx`): sky dome and 24 h passes.
6. **Verify** in the browser at desktop and phone size.

## Easy to get wrong, so tested
- An object whose orbit fails at the chosen time disappears; it must not sit at Earth's centre.
- A jump in time while the worker is busy must not show stale positions.
- A search with no match says so.
- Data over 24 h old is flagged.
- An object missing from SATCAT still appears, as "unknown".
