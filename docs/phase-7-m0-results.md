# Phase 7, M0: foundations

M0 asked whether the hard parts of `docs/phase-7-plan.md` can work before anything is built on them. On this laptop they all do. **No real phone has been tested yet**, so that question is still open.

## What there is now

These screens are not in the menu yet. They join it with M1.

- `#sandbox`: a floor, things to drop, four strengths of gravity, slow motion.
- `#fly`: two invented worlds, a desert with air and a Moon without, seen from 2 m to 2,000 km up at any time of day. No ship yet.
- `#bench`: the test page. It takes about 20 seconds here.
- `npm run worlds`: gets the Sun, planets and Moon from NASA JPL. When they pull on each other for 30 days in our test, each ends within 200 km of where JPL says.
- Planet crashes run in the engine and on the test page, but have no screen yet.

## The six questions

Measured on 29 December 2026 in Chrome on a laptop with an RTX 4050 and 24 threads, with nothing else heavy running.

| Question | Needed | Got |
|---|---|---|
| How much can the contact engine handle? | 500 boxes in 8 ms | 820 to 950 boxes in one touching pile, all awake. 370 to 450 in 3 ms, for 4x time |
| Is depth good from 10 cm to 10,000 km? | no wrong pixels, both depth kinds | 0 wrong pixels in both |
| Is ground made fast enough? | 10 ms a tile | 7.5 to 9.1 ms for the finest tiles, single ones up to 18 ms. 10 to 12 ms each with four workers busy |
| Is the new air right and fast? | within 10% of a slow exact answer, 8 ms | off by at most 1.3%, 3.6 to 5.2 ms. The whole picture takes 5.6 to 7.7 ms |
| Can we crash planets? | 3,000 particles at 30 steps a second | about 20,000 |
| Does it run on your phone? | open `#bench` on it | **not tested** |

Falling at 2 km/s, the ground straight below is complete at most 0.07 s late. That is calculated from measured tile times. In real flights it was up to 0.11 s.

## Checks against known answers

| What | Result |
|---|---|
| Sky to bubble and back, in space, with a burn on the way | 0.12 mm and 0.002 mm/s off |
| The same over a turning planet, with the middle moved three times | 0.02 mm off |
| A thrown ball's sideways drift on a turning planet | within 0.4% of the textbook |
| Ball rolling down a slope, down to 0.5 degrees | within 5% of the exact distance |
| Boulders and boxes on the real ground of a turning, tilted Moon | never more than 1 cm into the ground that is drawn |
| Sunlight reaching the ground of Venus | 8.6% |
| Planet crash: momentum, energy, spin | kept to 1 in 10,000, 1% and 1% in the tested crash |

## What broke when agents attacked it

Three agents tried to break the joined work and a fourth tried to prove them wrong. All 22 findings held up. The ones that mattered most:

- Small things flew through each other from about 5 m/s.
- Things that had only just begun to roll or fall over froze in place, worst in Moon gravity.
- Moving the middle of a bubble and then removing a sleeping thing stopped the engine for good.
- From 2,000 km up, part of the desert looked like another planet.
- A flat grey wall stood behind the Moon's hills.

They did not get to the planet crash. Checking that afterwards showed that slow throws started with the planets inside each other, or with broken numbers. While joining the parts, the Moon also turned white in low valleys and at night.

All of this is fixed. New tests cover the physics faults, the light, the colours, and where things are drawn. Three findings are limits of the contact engine at this stage, and are written down below and in the code.

## Limits

- Something 100 times as heavy as what it stands on presses a few cm into it. At 10,000 times it sinks right in. This matters when a ship lands on toys (M2).
- Above 300 m/s, two things that are both that fast miss each other about half the time. Such hits should break things (M2).
- A box dropped perfectly flat bounces a little to one side.
- In a planet crash, two equally heavy planets at 600 particles lost 1.1% of their energy of motion, a little over our 1% limit. More particles should help. Not tested.
- The Moon-making crash puts about 2.5 times as much rock in orbit as published studies, and as an arm with clumps, not a smooth ring. The Earth's centre comes out 21 to 24% too dense. Call it realistic, not exact.
- Two runs of the same planet crash differ in detail when several workers share the work.
- Shadows reach only 60 m, and brightness is set by hand for each world. Both show as soon as you move between day, dusk and other planets.
- The contact engine is a 4.6 MB file (1.7 MB when sent). Only the sandbox and the test page load it.
- Only Chrome was tested.
