# Orbital Traffic Control

A live 3D dashboard of satellites and debris in Earth orbit. Not for operational use.

![The Time machine in March 2022, with the Cosmos 1408 debris glowing](docs/time-machine.jpg)

    npm install
    npm run data     # downloads orbits from CelesTrak; reuses its copy for 2 hours
    npm run worlds   # planet positions from NASA JPL; the result is already in the project
    npm run dev      # or: npm run build && npm run preview
    npm test

If `npm run data` stops with an error, wait at least 2 hours before running it again. CelesTrak blocks addresses that keep retrying. The last good catalog stays in place.

Orbit data: CelesTrak and the US Space Force catalog (Space-Track.org). Map: Natural Earth. Typeface: B612. Pictures of the Earth and sky: NASA (Blue Marble, Black Marble, VIIRS clouds, Deep Star Maps) and the Yale Bright Star Catalogue. Ground close-ups: NASA GIBS (Blue Marble, Landsat WELD). Population: GHS-POP R2023A, European Commission JRC, CC BY 4.0, reduced to a 0.1 degree grid.

## Close approaches

`npm run data` also screens the catalog for approaches under 5 km over the next 7 days (`job/screen.ts`, about 2 minutes on 16 threads), then marks the result against CelesTrak's list. CelesTrak's list is downloaded at most every 14 hours. Results and choices are in `docs/phase-2-results.md`.

## Disaster lab

![Hubble breaking up 18 milliseconds after a dead rocket stage hits it](docs/disaster-lab.jpg)

The Disaster lab (`#lab`) breaks any satellite or rocket body in low orbit: hit by debris, hit by another real object, or exploding by itself. Click any piece to fly to it. `npm run data` also refreshes the record of real 2009 debris it compares against. Method, picture sources and limits are in `docs/phase-3-results.md`.

## Chain reaction

![The year 2120 in a future where nobody steers clear or brings old satellites down](docs/chain-reaction.jpg)

Chain reaction (`#chain`) plays out 100 years of crashes between everything the public catalog lists in low orbit, under rules you choose. Against a NASA study it predicts about a third fewer crashes. That comparison, the method and the limits are in `docs/phase-6-results.md`.

## Ground impact

![A 400 m asteroid hitting the Atlantic, three minutes after impact](docs/ground-impact.jpg)

Ground impact (`#impact`) follows satellites, loose pieces and asteroids down to the ground, and shows how far the damage reaches and who lives there. Checks against real events, sources and limits are in `docs/phase-5-results.md`.

![One piece of a Starlink satellite, opened in the Disaster lab](docs/piece.jpg)

## Time machine

The Time machine (`#history`) replays every tracked object from 1957 to today. Method and checks are in `docs/phase-4-results.md`.

Not for operational use. Public orbits are too rough to predict collisions.
