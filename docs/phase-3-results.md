# Phase 3: Disaster Lab

Done when: a simulated Iridium-Cosmos collision is plotted beside the real catalogued debris, with differences stated. **Met.** See the Lab's "Real debris" tab.

## The 2009 collision, model against record

The model is given only the masses (556 kg, 900 kg) and the two orbits. Nothing was tuned to match.

| | Model, over 10 cm | Catalogued |
|---|---|---|
| Iridium 33 pieces | 448 | 656 |
| Cosmos 2251 pieces | 718 | 1,716 |
| Closing speed | 11.6 km/s | 11.7 km/s, as widely reported |

- The model makes about half the catalogued number.
- Real pieces of both satellites have fallen faster than the model's since about 2022, Iridium's much faster.
- In the first year the model loses pieces faster, because light ones fell before they could be catalogued.

## How it works

- `shared/breakup.ts`: NASA Standard Breakup Model. Constants were checked against an open implementation and a paper.
- `shared/decay.ts`: drag through an exponential atmosphere that swells with the solar cycle, plus the turning caused by the Earth's bulge. Solar activity after 2025 is a guess: a repeating 11-year wave.
- `src/workers/breakup.ts`: runs both for up to about 10,000 pieces over 50 years, in about 1.3 s.
- `src/scene/space.ts`, `craft.ts`, `cloud.ts`, `film.ts`: the picture, from metres to the whole Earth in one shot.
- "Satellites that would fly through it" multiplies how crowded each height is by an assumed 10 km/s crossing speed. It is an estimate.

## What is drawn for looks

Sparks, dust, shard shapes, spacecraft models, and the Sun's position (the real crash was in the Earth's shadow). After the first laps, motion along the orbit is slowed. The page says all of this.

## Picture sources

NASA Blue Marble, Black Marble 2016, Deep Star Maps 2020, and VIIRS clouds of 20 March 2026 (GIBS). Yale Bright Star Catalogue, 5th edition. `job/sky.py` turns the originals into `public/sky/` (about 10 MB, loaded only when the Lab opens; phones get a smaller Earth).

## Not checked

A real phone, a computer without a graphics card, and the scheduled data job against the live CelesTrak server.
