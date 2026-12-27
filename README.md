# Orbital Traffic Control

A live 3D dashboard of satellites and debris in Earth orbit. Not for operational use.

![The Time machine in March 2022, with the Cosmos 1408 debris glowing](docs/time-machine.jpg)

    npm install
    npm run data     # downloads orbits from CelesTrak; reuses its copy for 2 hours
    npm run dev      # or: npm run build && npm run preview
    npm test

If `npm run data` stops with an error, wait at least 2 hours before running it again. CelesTrak blocks addresses that keep retrying. The last good catalog stays in place.

Orbit data: CelesTrak and the US Space Force catalog (Space-Track.org). Map: Natural Earth. Typeface: B612. Pictures of the Earth and sky: NASA (Blue Marble, Black Marble, VIIRS clouds, Deep Star Maps) and the Yale Bright Star Catalogue.

## Close approaches

`npm run data` also screens the catalog for approaches under 5 km over the next 7 days (`job/screen.ts`, about 2 minutes on 16 threads), then marks the result against CelesTrak's list. CelesTrak's list is downloaded at most every 14 hours. Results and choices are in `docs/phase-2-results.md`.

## Disaster lab

![Hubble breaking up 18 milliseconds after a dead rocket stage hits it](docs/disaster-lab.jpg)

The Disaster lab (`#lab`) simulates satellite breakups and films them. `npm run data` also refreshes the record of real 2009 debris it compares against. Method, picture sources and limits are in `docs/phase-3-results.md`.

## Time machine

The Time machine (`#history`) replays every tracked object from 1957 to today. Method and checks are in `docs/phase-4-results.md`.

Not for operational use. Public orbits are too rough to predict collisions.
