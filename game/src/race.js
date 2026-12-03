// Race control: grid, countdown, laps, sectors, live positions, gaps and
// the finish. Pure logic with no DOM access, so the headless test drives
// exactly the code the browser game runs.

import { mulberry32, shuffle } from './rng.js';
import { buildTrack, TRACK_DEFS } from './tracks.js';
import { PLAYER_CARS, RIVAL_DEFS, rivalSpec, playerSpec } from './cars.js';
import { makeCarState, placeOnGrid, stepCar, resolveCarCollisions } from './physics.js';
import { makeDriver, driveAI, rubberBandPace } from './ai.js';

export const FIELD_SIZE = 8;

export function createRace(trackId, carId, seed) {
  const def = TRACK_DEFS.find((t) => t.id === trackId) || TRACK_DEFS[0];
  const track = buildTrack(def);
  const rng = mulberry32(seed);
  const player = makeCarState(playerSpec(carId), true);
  const rivals = RIVAL_DEFS.map((d) => makeCarState(rivalSpec(d), false));
  const cars = [player, ...rivals];
  const drivers = new Map();
  for (const rival of rivals) drivers.set(rival, makeDriver(rng, rival.spec));
  // Grid: the player starts mid-pack, rivals shuffled around them, so the
  // first lap is a fight through traffic rather than a parade.
  const order = shuffle(rng, rivals.slice());
  const playerSlot = 5;
  let slot = 0;
  for (const car of order) {
    if (slot === playerSlot) slot++;
    placeOnGrid(car, track, slot);
    slot++;
  }
  placeOnGrid(player, track, playerSlot);
  const race = {
    def, track, cars, player, drivers, rng,
    seed,
    phase: 'countdown',
    countdown: 2.4,
    time: 0,
    laps: def.laps,
    events: [],
    popups: [],
    standings: [],
    playerPrevPosition: playerSlot + 1,
    finalLapAnnounced: false,
    winner: null,
    results: null,
  };
  updateStandings(race);
  race.playerPrevPosition = player.position;
  return race;
}

function sectorOf(track, s) {
  if (s < track.sectorS[0]) return 0;
  if (s < track.sectorS[1]) return 1;
  return 2;
}

function updateStandings(race) {
  const sorted = race.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((car, i) => { car.position = i + 1; });
  race.standings = sorted;
}

export function gapToLeader(race, car) {
  const leader = race.standings[0];
  if (!leader || leader === car) return 0;
  const dist = leader.progress - car.progress;
  const refSpeed = Math.max(160, (leader.speed + car.speed) / 2);
  return dist / refSpeed;
}

function popup(race, text, kind) {
  race.popups.push({ text, kind, ttl: 2.2, max: 2.2 });
  if (race.popups.length > 3) race.popups.shift();
}

function onLapCrossing(race, car) {
  const lapTime = race.time - car.lapStart;
  if (car.lap > 1 || race.time > 1) {
    car.lastLap = lapTime;
    if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
    const secTime = race.time - car.sectorStart;
    car.lastSectors[2] = secTime;
    if (car.bestSectors[2] === 0 || secTime < car.bestSectors[2]) car.bestSectors[2] = secTime;
  }
  car.lapStart = race.time;
  car.sectorStart = race.time;
  car.sectorIndex = 0;
  if (car.lap >= race.laps) {
    car.finished = true;
    car.finishTime = race.time;
    if (!race.winner) race.winner = car;
    if (car.isPlayer) {
      race.phase = 'finished';
      buildResults(race);
    }
  } else {
    car.lap += 1;
    if (car.isPlayer) {
      if (car.lap === race.laps && !race.finalLapAnnounced) {
        race.finalLapAnnounced = true;
        popup(race, 'FINAL LAP', 'lap');
        race.events.push({ type: 'finalLap', car });
      } else if (car.lastLap > 0) {
        popup(race, `LAP ${car.lap} · ${formatTime(car.lastLap)}`, 'lap');
        race.events.push({ type: 'lapDone', car });
      }
    }
  }
}

function buildResults(race) {
  const rows = race.cars.map((car) => {
    let time = car.finishTime;
    if (!car.finished) {
      const remaining = race.laps * race.track.length - car.progress;
      const avg = Math.max(170, car.progress / Math.max(1, race.time));
      time = race.time + remaining / avg;
    }
    return { car, time, finished: car.finished };
  });
  rows.sort((a, b) => a.time - b.time);
  rows.forEach((row, i) => { row.position = i + 1; });
  race.results = rows;
  race.playerResult = rows.find((r) => r.car.isPlayer);
}

// Advance the race by one fixed step. playerInput is the human (or the
// test autopilot) input object; rivals are driven here.
export function stepRace(race, dt, playerInput) {
  race.events.length = 0;
  for (const p of race.popups) p.ttl -= dt;
  race.popups = race.popups.filter((p) => p.ttl > 0);

  if (race.phase === 'countdown') {
    race.countdown -= dt;
    if (race.countdown <= 0) {
      race.phase = 'racing';
      race.events.push({ type: 'go' });
      popup(race, 'GO!', 'go');
    }
    return;
  }
  if (race.phase === 'finished') return;

  race.time += dt;
  const { track, player } = race;
  player.input = playerInput;
  for (const car of race.cars) {
    if (car.isPlayer) continue;
    const pace = rubberBandPace(car, player);
    driveAI(car, race.drivers.get(car), track, race.cars, dt, race.rng, pace);
  }
  const prevPositions = new Map(race.cars.map((c) => [c, c.position]));
  // Slipstream: a car 25–120 units behind a rival on nearly the same
  // line is in the tow (physics turns that into speed).
  for (const car of race.cars) {
    car.slipstream = false;
    if (!car.finished && car.speed > 160) {
      for (const other of race.cars) {
        if (other === car || other.finished) continue;
        const gap = other.progress - car.progress;
        if (gap > 25 && gap < 120 && Math.abs(other.lateral - car.lateral) < 24) {
          car.slipstream = true;
          break;
        }
      }
    }
    if (car.slipstream) {
      const prevSlipTime = car.slipstreamTime;
      car.slipstreamTime += dt;
      if (car.isPlayer && prevSlipTime <= 0.4 && car.slipstreamTime > 0.4 && race.time > 2) {
        popup(race, 'SLIPSTREAM', 'slipstream');
        race.events.push({ type: 'slipstream', car });
      }
    } else {
      car.slipstreamTime = 0;
    }
  }
  for (const car of race.cars) {
    const prevLapProgress = car.progress;
    const prevSector = sectorOf(track, car.s);
    stepCar(car, track, dt, race.events);
    if (car.finished) continue;
    const sector = sectorOf(track, car.s);
    if (sector !== prevSector && car.progress > 0) {
      const doneSector = prevSector;
      const secTime = race.time - car.sectorStart;
      car.lastSectors[doneSector] = secTime;
      if (car.bestSectors[doneSector] === 0 || secTime < car.bestSectors[doneSector]) {
        car.bestSectors[doneSector] = secTime;
      }
      car.sectorStart = race.time;
      car.sectorIndex = sector;
    }
    const lapLine = car.lap * track.length;
    if (prevLapProgress < lapLine && car.progress >= lapLine) {
      onLapCrossing(race, car);
    }
  }
  resolveCarCollisions(race.cars, race.events);
  updateStandings(race);

  const gained = prevPositions.get(player) - player.position;
  if (gained > 0 && race.time > 2) {
    player.overtakes += gained;
    popup(race, `OVERTAKE · P${player.position}`, 'overtake');
    race.events.push({ type: 'overtake', car: player });
  }
  // Drift payout feedback for the player.
  for (const ev of race.events) {
    if (ev.type === 'driftBoost' && ev.car.isPlayer) {
      popup(race, `DRIFT +${Math.round(ev.amount * 0.55)} BOOST`, 'drift');
    }
  }
  // The race also ends when every rival is home and the player is still
  // out there (a parked or crawling player is classified last), or when
  // the clock runs far past any plausible finish.
  const rivalsDone = race.cars.every((c) => c.isPlayer || c.finished);
  if (race.phase === 'racing' && (rivalsDone || race.time > race.laps * 80)) {
    race.phase = 'finished';
    if (!race.results) buildResults(race);
  }
}

// Corner the player is in or about to enter, for the HUD banner.
export function currentCorner(track, s) {
  for (const corner of track.corners) {
    const inRange = corner.fromS <= corner.toS
      ? s >= corner.fromS && s <= corner.toS
      : s >= corner.fromS || s <= corner.toS;
    if (inRange) return corner;
  }
  return null;
}

export function formatTime(seconds) {
  if (!seconds || seconds <= 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function formatGap(seconds) {
  if (seconds <= 0) return 'LEADER';
  return `+${seconds.toFixed(1)}s`;
}
