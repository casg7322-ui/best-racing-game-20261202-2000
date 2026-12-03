# best-racing-game-20261202-2000

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/casg7322-ui/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/casg7322-ui/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

**Copperbay Grand Prix** — a complete top-down circuit racer that plays offline in a desktop browser. Three circuits with named corners, each in its own conditions: **Copperbay Circuit at night** (floodlights, headlight cones, brake boards, a lit harbour town), **Pinewood Loop in the rain** (real wet grip and braking — every car slides sooner and brakes earlier, spray off every tyre, puddles on the road), and **Dune Coast GP at sunset** (golden light, long shadows, festival tents and palms packed along the track). A close chase camera keeps the whole eight-car pack hero-sized in frame, with a long layered nitro flame and slipstream wind lines that read at a glance. Three cars drive genuinely differently (Falcon GT, Viper Aero, Lynx Rally), and a seven-rival field races the line, brakes for hairpins, overtakes, and stays close all race. Drift through tight corners to charge your boost, tuck in behind a rival to slipstream past on the straights, spend the boost to finish the move, and mind the walls and the sand.

## How to play

- **Drive:** WASD or arrow keys — or hold the mouse to steer toward the pointer with the throttle open (right button brakes)
- **Drift:** SPACE (handbrake) — sliding charges the boost meter
- **Boost:** SHIFT, once the meter has charge
- **Slipstream:** sit 25–120 units behind a rival on the same line — the tow raises your top speed until you pull out
- **Conditions:** night at Copperbay (headlights on, brake boards glow), rain at Pinewood (wet grip, longer braking zones, spray — brake early), sunset at Dune Coast (long shadows over the sand)
- **Reset to track:** R · **Pause:** P · **Mute:** M
- Pick a circuit and a car on the title screen (keys 1–3 or click) — each circuit card shows its condition chip — then START RACE. Three laps, eight cars, sector splits S1–S3, live position tower with gaps, an analog speed dial, and a podium finish that means something.

## Run it

Serve the game folder with any static file server and open it in Chrome:

```sh
cd game && python3 -m http.server 8080
# then open http://localhost:8080
```

To reproduce the make.fun hand-in (copies `game/` and `screenshots/` to the output directory and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## What's inside

- `game/src/tracks.js` — the three circuits: sampled centerlines, curvature, racing lines, corner speed limits (wet limits in the rain), named corners, per-circuit conditions
- `game/src/physics.js` — arcade car model: grip, drift, boost, walls, off-track drag, wet-grip and wet-braking scaling, spray events
- `game/src/ai.js` — rival drivers (earlier wet braking) plus the drift-charging autopilot used to prove the race is winnable
- `game/src/race.js` — grid, countdown, laps, sectors, positions, finish (pure logic, no DOM)
- `game/src/render.js` — pre-rendered circuits with kerbs, pit lane, grandstands, festival ground and scenery; night track lights, brake boards, rain puddles, sunset shadows and sun glitter on the water; hero-sized cars, headlight cones, spray fans, skid marks, particles
- `game/src/hud.js` — position tower, sector chips, minimap, analog speed dial, boost and slipstream meters, condition chips, corner banners
- `game/src/audio.js` — synthesized engine, skid, countdown and finish sounds (no audio files)
- `main.ts` — the hand-in program; `vendor/makefun-game.ts` is the kit library, copied unchanged

The race logic is DOM-free, so the win path is verifiable headlessly: the autopilot finishes first on multiple seeds across all three circuits and cars, while an idle player finishes last.

---

<sub>Entered on [make.fun](https://make.fun/?ref=e0ar5hn0&utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards · Bounty: https://make.fun/bounty/best-racing-game-20261202-2000 · Join make.fun: https://make.fun/r/e0ar5hn0</sub>
