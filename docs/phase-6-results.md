# Phase 6: chain reaction

## What it does

`#chain` plays out the next 100 years for everything the public catalog lists in low orbit. Dead objects sink, satellites retire and get replaced, things hit each other, and the pieces can hit more things.

- Six ready-made futures, or your own rules: launches, steering clear, clearing up, satellites shot down, one object broken on day one.
- Twelve more futures run with the same rules and other luck, so one lucky or unlucky run can't mislead.
- Every setup lives in the address, so any of them can be shared.

## Futures from 27 December 2026

100 years, 3 runs each except the first, which is 9 runs. Counts are pieces and objects over 10 cm.

| Future | Crashes | Objects in low orbit at the end |
|---|---|---|
| Nobody steers clear or clears up | 1,708 to 1,952 | about 244,000 in the film shown |
| 30 satellites shot down | 60 to 66 | 33,000 to 36,000 |
| Every satellite goes silent, no launches | 34 to 62 | 10,000 to 16,000 |
| Everyone does their part | 27 to 29 | 29,000 to 36,000 |
| No more launches | 13 to 16 | 7,000 to 9,000 |
| Everyone does their part, plus 10 dead objects removed a year | 2 to 9 | 23,000 to 26,000 |

It starts from 31,769 objects.

## Check against NASA

`node job/check-chain.ts` repeats the experiment in Liou and Johnson, "Risks in Space from Orbiting Debris" (Science, 2006): no launches after 2004, then 200 years. It needs `job/cache/satcat.csv`, which `npm run data` downloads.

| Average per run | NASA (50 runs) | Ours (48 runs) |
|---|---|---|
| Crashes | 18.2 | 12.0, give or take 0.6 |
| Complete breakups | 10.8 | 8.0 |
| Share of complete breakups at 900 to 1,000 km | about 60% | about 43% |
| Whole satellites and rocket stages after 200 years | down 40% | down 40% |
| All objects after 200 years | rising after 2055, to about 11,200 | falling, to about 5,800 |

So we predict a third fewer crashes, and we do not reproduce NASA's rise. Our figures may be too low. Likely reasons:

- Our debris falls sooner. We did not slow it down to match, because the real clouds from 2007, 2009 and 2021 fell faster in later years than ours do.
- We start with fewer objects (7,625 against about 8,000), because we only have what the public catalog lists.
- NASA uses its own masses and sizes, and a different forecast of the Sun's activity.

## Method

- **Start:** the CelesTrak satellite catalog, objects below 2,000 km. Three in four satellites and rocket stages have a mass from public figures for their series, typed in by hand and rounded (`shared/leo.ts`). The rest are estimated from radar size or type.
- **Hits:** the Cube method from NASA's long-term model. Every 20 days each object is put somewhere on its orbit, and any two in the same 20 km cube may hit, with odds from their size and speed. A test checks the hit rate against gas theory.
- **Breakups:** NASA's Standard Breakup Model, as in the Disaster lab.
- **Falling:** the drag model from the Disaster lab, with the Sun's 11-year cycle.
- **Speed:** above 700 pieces in one crash, or 40,000 objects in all, one record stands for several pieces. The worst future gave 1,805 to 1,844 crashes this way, and 1,818 to 1,882 with much finer grouping.

## Limits

- Nobody can say which objects will really crash. Names in a future are one draw from the odds.
- Two working satellites never hit each other, even when nobody steers. With no steering at all, the real number would be higher.
- Left out: space stations with people aboard, new rocket stages, fleets that grow, dead satellites that explode by themselves, and pieces under 10 cm.
- In the film, objects circle about 260 times faster than life, and where each one sits along its orbit is made up.

## Sources

- [Liou and Johnson, 2006](https://ntrs.nasa.gov/citations/20080029282)
- [Six space agencies' comparison of long-term models](https://conference.sdo.esoc.esa.int/proceedings/sdc6/paper/199/sdc6-paper199.pdf)
- [The Cube method](https://esa.github.io/cascade/utilities/cubes.html)
