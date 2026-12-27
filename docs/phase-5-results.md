# Phase 5: crash engine, openable pieces and ground impact

## What it does

- **Disaster lab** (`#lab`): pick any satellite or rocket body in low orbit, then choose what happens to it. Debris hits it, another real object hits it, or it explodes. Set the masses, the angle and how squarely it hits. Space stations with people aboard can't be picked.
- **Openable pieces:** click a dot and the camera flies to that piece. It shows size, weight, likely material, orbit, when it falls and whether it would reach the ground.
- **Ground impact** (`#impact`): follow a satellite, a rocket stage, one loose piece or an asteroid down to the ground in 3D. Maps show who lives where it lands.

Every setup lives in the address, so any of them can be shared.

## Checks against real events

**Rocket stage that fell on the US, 22 January 1997.** Started from its break-up point as measured by radar:

| Part | Found | We miss by |
|---|---|---|
| Large pressure ball | near Seguin, Texas | 44 km |
| Glass fibre cloth | Turley, Oklahoma | 49 km |
| Thrust chamber | near Seguin, Texas | 176 km |
| Propellant tank | Georgetown, Texas | 205 km |

The strip is about 700 km long. Wind is left out.

**Asteroids:**

| Event | Real | Ours |
|---|---|---|
| Chelyabinsk, burst height | about 30 km | 31 km |
| Tunguska, trees flattened | about 2,150 sq km | about 1,800 sq km |
| Meteor Crater, width | 1.2 km | 1.6 km |
| Chicxulub, width | about 180 km | 145 km |

## Method

- **Breakups:** NASA's Standard Breakup Model, for both crashes and explosions.
- **Falling parts:** each part flies alone through the air, slowing, heating and melting (`shared/entry.ts`). Whole objects come apart at 78 km, NASA's usual assumption.
- **Asteroids:** Collins, Melosh and Marcus (2005), "Earth Impact Effects Program" (`shared/impact.ts`).
- **People:** GHS-POP R2023A for 2025, European Commission JRC, CC BY 4.0, doi:10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE. `job/people.py` shrinks it to a 0.1 degree grid, `public/ground/people.bin`.
- **Ground pictures:** NASA GIBS, Blue Marble and Landsat WELD. The browser loads them from NASA for the place you choose, so NASA's server sees that place.

## Limits

- **Glancing hits are our own estimate.** NASA's model covers full hits only. We break the share of each object that is in the other's way and leave the rest whole.
- **Two real objects are moved to the same height so they meet.** Their tilts are real. They may never come close in reality.
- NASA's explosion formula is for rocket stages of 600 to 1,000 kg. Scaling it down for lighter objects is ours.
- What a piece is made of is a guess from its weight and size. Its shape is made up.
- Parts lists for whole satellites are typical ones, not the real design. Hubble gets eleven small mirrors, for example.
- Where something falls can't be known until its last hours. The place in the film is chosen, not forecast.
- The far edge of Chelyabinsk's blast comes out about 3 times too weak. Sea impacts leave out the waves.
- Chain reactions, where debris goes on to hit more satellites, are not simulated.
