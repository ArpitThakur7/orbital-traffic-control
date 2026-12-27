# Phase 0 results (27 Dec 2026)

Verdict: go. Two items still need a real-world check: live frame rate and GitHub's runner speed.

| Gate | Target | Result | Status |
|---|---|---|---|
| Screening speed, 7 days | under 45 min on 4 cores | About 7 min on 4 threads of this laptop (32,000 objects, half a day took 30 s, scaled up) | Pass here; GitHub runner not timed |
| Screening accuracy | 95% of CelesTrak's events on the same orbit data | 8,320 of 8,333 (99.84%). Median difference 0.24 m and 0.28 ms | Pass |
| Grid vs brute force | exact match | 71 of 71 events, none extra; planted collision found | Pass |
| Drawing 35,000 objects | 60 fps laptop, 30 fps phone | About 2 ms GPU and 0.2 ms CPU per frame (budget 16.7 ms); position update 12 ms in a worker | Likely pass; 60 fps not observed (page was in the background, about 33 fps), phone not tested |
| Data licence | may republish with citation | Space-Track: "express blanket approval" for TLE/OMM, SATCAT and decay data, with citation | Pass |
| WASM without special headers | runs on GitHub Pages | Ran with cross-origin isolation off | Pass |

## What this changes in the plan

- **All 13 missed events are one formation-flying pair** (Cosmos 2581/2582, relative speed near zero). The plan already excludes these from alerts.
- **CelesTrak's same-fleet rule is not what we assumed.** Their list includes 46,795 events between two Starlinks both marked operational. We need our own stated rule, and can't yet say which of our extra events are "wrong".
- **Grade against an older catalog snapshot.** Only 8,333 of 144,828 shared events used identical orbit data, because our download came hours after theirs. Keep recent snapshots and grade with the closest.
- **Don't republish Space-Track's conjunction messages.** They are not in the blanket approval.
- **Show Space-Track's own warning:** public TLEs "should not be used for conjunction assessment prediction".
- **Vite needs `worker.format: 'es'`,** and call `json2satrec(o)` explicitly, never `.map(json2satrec)`.

## Numbers to design around

- 35,471 objects in Earth orbit, 34,472 with public orbit data (12,522 of the 35,471 are debris).
- CelesTrak's groups gave us 19,687. The full catalog needs a Space-Track account.
- Catalog of 35,000 objects: 15 MB, or 2.4 MB compressed.

## Not confirmed

GitHub's runner size (4 cores) and its pausing of schedules on inactive repos are from memory. Confirmed in GitHub's docs: free standard runners for public repos, 6 h job limit, 1 GB Pages site, 100 GB/month soft bandwidth.

## Rerun

    node fetch.mjs                                   # once per CelesTrak update; skips files already in data/
    node run.mjs --days 7 --threads 16 --out data/ours.json
    node compare.mjs data/ours.json
    node brute.mjs
