// Arcade car physics: velocity split into forward and lateral parts, grip
// bleeding off the lateral part, a handbrake that breaks the rear loose,
// and a drift charge that pays out as boost. Walls live just off the
// asphalt; grass and sand drag hard, so cutting corners never pays.
//
// Conditions bite here: on a wet track the tyres hold less (grip scaled
// down for player and rivals alike), the brakes bite less, and the top
// speed drops a touch. The track's corner limits already dropped with the
// same condition, so a driver who respects the limits stays on the road —
// a driver who does not slides. Wet running also throws spray off the
// rear tyres, which the presentation layer draws.

import { clamp, angleDelta } from './rng.js';
import { nearestSample } from './tracks.js';

export const WALL_GAP = 44;
export const CAR_RADIUS = 17;

export function makeCarState(spec, isPlayer) {
  return {
    spec,
    isPlayer,
    x: 0, y: 0, heading: 0,
    vx: 0, vy: 0,
    steerVis: 0,
    sampleIndex: 0,
    s: 0,
    lateral: 0,
    lap: 1,
    progress: 0,
    prevS: 0,
    speed: 0,
    fwdSpeed: 0,
    slip: 0,
    drifting: false,
    driftCharge: 0,
    driftTime: 0,
    driftTotal: 0,
    boostMeter: 35,
    boosting: false,
    slipstream: false,
    slipstreamTime: 0,
    offTrack: false,
    scrape: 0,
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lastLap: 0,
    bestLap: 0,
    sectorStart: 0,
    sectorIndex: 0,
    bestSectors: [0, 0, 0],
    lastSectors: [0, 0, 0],
    topSpeedSeen: 0,
    overtakes: 0,
    position: 8,
    gridSlot: 0,
    input: { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false },
  };
}

export function placeOnGrid(car, track, slot) {
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  const s = track.length - 90 - row * 64;
  const samples = track.samples;
  let idx = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.abs(((samples[i].s - s) % track.length + track.length) % track.length);
    const dd = Math.min(d, track.length - d);
    if (dd < bestD) { bestD = dd; idx = i; }
  }
  const sm = samples[idx];
  car.x = sm.x + sm.nx * side * track.halfW * 0.42;
  car.y = sm.y + sm.ny * side * track.halfW * 0.42;
  car.heading = sm.heading;
  car.vx = 0; car.vy = 0;
  car.sampleIndex = idx;
  car.s = sm.s;
  car.prevS = sm.s;
  car.lateral = side * track.halfW * 0.42;
  car.lap = 1;
  car.progress = -90 - row * 64;
  car.gridSlot = slot;
  car.finished = false;
  car.finishTime = 0;
  car.lapStart = 0;
  car.lastLap = 0;
  car.bestLap = 0;
  car.sectorStart = 0;
  car.sectorIndex = 0;
  car.bestSectors = [0, 0, 0];
  car.lastSectors = [0, 0, 0];
  car.boostMeter = 35;
  car.driftTotal = 0;
  car.topSpeedSeen = 0;
  car.overtakes = 0;
}

// One fixed physics step. `events` collects scrape/drift/boost moments the
// presentation layer turns into particles and sound.
export function stepCar(car, track, dt, events) {
  const spec = car.spec;
  const inp = car.input;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const lx = -fy;
  const ly = fx;
  let vf = car.vx * fx + car.vy * fy;
  let vl = car.vx * lx + car.vy * ly;

  const near = nearestSample(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = near.index;
  car.lateral = near.lateral;
  const off = Math.abs(near.lateral) > track.halfW + 4;
  car.offTrack = off;

  const cond = track.condition || { grip: 1, brake: 1, topSpeed: 1, wet: false };
  const wantBoost = inp.boost && car.boostMeter > 1 && vf > 40;
  car.boosting = wantBoost;
  // Slipstream: tucked behind a rival the air does part of the work —
  // a higher ceiling and a small tow while the throttle is down.
  const slip = car.slipstream && !off && vf > 160;
  const topSpeed = spec.topSpeed * cond.topSpeed * (wantBoost ? 1.16 : 1) * (slip ? 1.07 : 1) * (off ? 0.55 : 1);
  if (slip && inp.throttle > 0) {
    car.vx += fx * 55 * dt;
    car.vy += fy * 55 * dt;
  }
  if (wantBoost) {
    car.boostMeter = Math.max(0, car.boostMeter - 34 * dt);
    car.vx += fx * 260 * dt;
    car.vy += fy * 260 * dt;
    if (events) events.push({ type: 'boost', car });
  }

  if (inp.throttle > 0) {
    const fade = clamp(1 - vf / Math.max(60, topSpeed), 0, 1);
    const push = inp.throttle * spec.accel * (0.35 + 0.65 * fade) * dt;
    car.vx += fx * push;
    car.vy += fy * push;
  }
  if (inp.brake > 0) {
    if (vf > 12) {
      car.vx -= fx * inp.brake * spec.brake * cond.brake * dt;
      car.vy -= fy * inp.brake * spec.brake * cond.brake * dt;
    } else if (vf > -85) {
      car.vx -= fx * inp.brake * 130 * dt;
      car.vy -= fy * inp.brake * 130 * dt;
    }
  }
  // Rolling drag plus a hard surface penalty off the asphalt; the
  // slipstream cuts the drag while a car sits in the tow.
  const drag = off ? 0.85 : slip ? 0.12 : 0.22;
  car.vx -= car.vx * drag * dt;
  car.vy -= car.vy * drag * dt;
  if (vf > topSpeed) {
    car.vx -= fx * (vf - topSpeed) * 1.6 * dt;
    car.vy -= fy * (vf - topSpeed) * 1.6 * dt;
  }

  // Steering rotates the heading; the velocity vector keeps its own
  // direction, so turning builds lateral slip that grip then bleeds off.
  // The handbrake cuts grip and adds yaw, which is what makes a drift.
  const handbrake = inp.handbrake && vf > 130;
  const wasDrifting = car.drifting;
  // A drift starts with the handbrake (or a genuinely huge slide) and
  // ends once the slide settles; grip ramps back up after release so the
  // car always recovers instead of staying sideways forever.
  if (handbrake || (Math.abs(vl) > (cond.wet ? 195 : 235) && vf > 200)) car.drifting = true;
  else if (car.drifting && (Math.abs(vl) < 85 || vf < 140 || car.driftTime > 1.6)) car.drifting = false;
  const steerAuthority = clamp(Math.abs(vf) / 150, 0, 1) * (vf < 0 ? -1 : 1);
  const speedTrim = 1 - clamp(Math.abs(vf) / spec.topSpeed, 0, 1) * 0.3;
  car.heading += inp.steer * spec.yaw * steerAuthority * speedTrim * (car.drifting ? 1.35 : 1) * dt;
  car.steerVis = inp.steer;

  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  const nlx = -nfy;
  const nly = nfx;
  const nvl = car.vx * nlx + car.vy * nly;
  // Wet tyres hold less in every state: cruising, drifting and handbrake
  // grip all scale with the condition, so slides start sooner and take
  // longer to catch — the recovery ramp still brings the car back.
  const grip = (handbrake ? 2.4 : car.drifting ? 5.4 : spec.grip) * cond.grip;
  const bleed = nvl * (1 - Math.exp(-grip * dt));
  car.vx -= nlx * bleed;
  car.vy -= nly * bleed;
  if (car.drifting) {
    car.driftTime += dt;
    car.driftTotal += dt;
    car.driftCharge = Math.min(100, car.driftCharge + Math.abs(nvl) * dt * 0.75 + 16 * dt);
    car.vx -= car.vx * 0.22 * dt;
    car.vy -= car.vy * 0.22 * dt;
    if (events && Math.abs(nvl) > 70) events.push({ type: 'smoke', car, amount: Math.abs(nvl) });
  } else if (wasDrifting) {
    if (car.driftCharge > 18) {
      car.boostMeter = Math.min(100, car.boostMeter + car.driftCharge * 0.55);
      if (events) events.push({ type: 'driftBoost', car, amount: car.driftCharge });
    }
    car.driftCharge = 0;
    car.driftTime = 0;
  }
  if (off && Math.abs(vf) > 60 && events) events.push({ type: 'dust', car });
  // Wet running throws a rooster tail off the rear tyres; a wet drift
  // throws a wall of it. The presentation layer turns these into spray.
  if (cond.wet && events && !off && Math.abs(vf) > 150) {
    events.push({ type: 'spray', car, amount: car.drifting ? 3 : 1 });
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Wall: a hard edge WALL_GAP beyond the asphalt. Push the car back in,
  // kill the outward velocity, keep most of the forward speed.
  const after = nearestSample(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = after.index;
  const limit = track.halfW + WALL_GAP;
  if (Math.abs(after.lateral) > limit) {
    const sm = after.sample;
    const side = Math.sign(after.lateral);
    car.x = sm.x + sm.nx * side * limit + sm.tx * ((car.x - sm.x) * sm.tx + (car.y - sm.y) * sm.ty);
    car.y = sm.y + sm.ny * side * limit + sm.ty * ((car.x - sm.x) * sm.tx + (car.y - sm.y) * sm.ty);
    const outV = car.vx * sm.nx * side + car.vy * sm.ny * side;
    if (outV > 0) {
      car.vx -= sm.nx * side * outV * 1.15;
      car.vy -= sm.ny * side * outV * 1.15;
    }
    car.vx *= 0.86;
    car.vy *= 0.86;
    car.scrape = 1;
    if (events) events.push({ type: 'scrape', car, x: car.x, y: car.y });
  } else {
    car.scrape = Math.max(0, car.scrape - dt * 3);
  }

  car.speed = Math.hypot(car.vx, car.vy);
  car.fwdSpeed = car.vx * nfx + car.vy * nfy;
  car.slip = Math.atan2(car.vx * (-nfy) + car.vy * nfx, Math.max(20, Math.abs(car.fwdSpeed)));
  if (car.speed > car.topSpeedSeen) car.topSpeedSeen = car.speed;

  // Progress along the lap, unwrapped so positions compare cleanly.
  const sNow = after.s;
  let delta = sNow - car.prevS;
  if (delta < -track.length / 2) delta += track.length;
  if (delta > track.length / 2) delta -= track.length;
  car.progress += delta;
  car.prevS = sNow;
  car.s = sNow;
  car.lateral = after.lateral;
}

// Push overlapping cars apart; a light touch costs both a little speed.
export function resolveCarCollisions(cars, events) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = CAR_RADIUS * 2;
      if (dist > 0.01 && dist < minDist) {
        const push = (minDist - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        if (rel < 0) {
          a.vx += ux * rel * 0.32; a.vy += uy * rel * 0.32;
          b.vx -= ux * rel * 0.32; b.vy -= uy * rel * 0.32;
          a.vx *= 0.97; a.vy *= 0.97;
          b.vx *= 0.97; b.vy *= 0.97;
          if (events) events.push({ type: 'bump', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, car: a });
        }
      }
    }
  }
}

// Heading the car should aim for to reach a world point, as a steer input.
export function steerToward(car, tx, ty) {
  const want = Math.atan2(ty - car.y, tx - car.x);
  return clamp(angleDelta(car.heading, want) * 2.4, -1, 1);
}
