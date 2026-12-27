# Phase 4: Time Machine

Done when: 1957 to today plays smoothly and yearly counts match SATCAT. **Counts met.** The real historical orbits are still to come: they need a Space-Track account.

## Counts

Satellites and rocket bodies are counted straight from SATCAT's launch and re-entry dates. Debris needs an estimate, because SATCAT dates each piece by its parent's launch. We date a piece by its catalog number: numbers are given out in order, so the launches numbered just before it say when it was added.

Checked against the box scores NASA printed at the time (Orbital Debris Quarterly News 11-1, 16-1 and 25-2):

| Date | Rocket bodies and debris, NASA | Ours | Everything, NASA | Ours |
|---|---|---|---|---|
| 27 Dec 2006 | 6,900 | 6,895 | 9,949 | 10,355 |
| 4 Jan 2012 | 12,651 | 12,623 | 16,117 | 16,502 |
| 4 Apr 2021 | 15,457 | 15,311 | 22,527 | 22,531 |

We count about 400 more satellites than NASA did in 2006 and 2012. We have not found out why.

## How it works

- `job/history.ts` turns SATCAT into `public/data/history.bin` (71,354 objects, about 430 KB compressed) and `history.json`.
- `src/scene/swarm.ts`: the graphics card decides who is up on a given day and where.
- `src/scene/replay.ts`: camera and film. `shared/history.ts` holds the marked events and the pacing.
- `#history/2007` or `#history/2007-01-11` opens at that date.

## What is made up

Where each object sits along its orbit and which way the orbit faces. For fallen objects, height comes from how long they had left, fitted to our own drag model. 335 objects up there now have no published orbit: they are counted but not drawn.
