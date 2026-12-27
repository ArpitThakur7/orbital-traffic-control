# Phase 2: collision engine, results

Screened 27 Dec 2026: 19,687 objects, 7 days ahead, 120 s on 16 threads.

| | |
|---|---|
| Approaches under 5 km | 608,645 |
| Set aside: flying in formation (under 10 m/s) | 6,136 |
| Set aside: same working fleet | 503,201 |
| Listed | 99,308 |
| Under 1 km / under 100 m | 4,032 / 32 |

## Against CelesTrak

- 7,157 of 7,157 comparable approaches found. Comparable means both sides used the same orbit data and the time falls in our window.
- 746 formation-flying comparisons are left out of that score. Phase 0's only misses (13, all COSMOS 2581/2582) were of this kind.
- Miss distance: half within 0.24 m, 99% within 0.57 m. Their figures are rounded to 1 m.
- Typical movement of a prediction once orbits are re-measured: 0.6 km on day 1, 21 km by day 7.

## Choices to know about

- **Same fleet:** both working satellites, same owner, same series name (catch-all names such as COSMOS excluded). CelesTrak decides this differently.
- **Object sizes:** 10 m radius for Starlink, 1 m for everything else, inferred from CelesTrak's published probabilities. 966 of 995 other objects fit. A few differ, so 1 in 100 of our ceilings is more than 231% away from theirs.
- **Collision chance** is Alfano's maximum probability, with errors three times larger along the track. It is a ceiling, never the actual chance.

## Not tested

GitHub's runners, a live download run of `npm run data`, a real phone.
