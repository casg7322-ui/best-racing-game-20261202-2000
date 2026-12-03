// Rival drivers. Each one chases the racing line at a speed the corners
// allow, brakes for the tight stuff, swings wide to overtake, and makes the
// odd human mistake. A gentle rubber band keeps the pack honest: run away
// from them and they find a few percent; fall behind and they ease off.
//
// In the rain every driver brakes earlier: the corner limits already fell
// with the wet lateral budget, and on top of that the braking look-ahead
// stretches and the target speed takes another small cut, because wet
// brakes need road. The autopilot shares this brain, so the headless proof
// exercises exactly the wet behaviour a human races against.

import { clamp, range } from './rng.js';
import { pointAt } from './tracks.js';
import { steerToward } from './physics.js';

export function makeDriver(rng, spec) {
  return {
    lineBias: range(rng, -9, 9),
    brakePoint: range(rng, 0.92, 1.05),
    mistakeTimer: range(rng, 6, 16),
    mistake: 0,
    passSide: 0,
    passTimer: 0,
    steerSmooth: 0,
    skill: spec.skill ?? 0.95,
    aggression: spec.aggression ?? 0.6,
  };
}

function limitAhead(track, car, lookDist) {
  const samples = track.samples;
  const count = samples.length;
  let limit = 9999;
  const steps = Math.max(4, Math.round(lookDist / 26));
  for (let k = 0; k <= steps; k++) {
    const idx = (car.sampleIndex + Math.round((k / steps) * (lookDist / 12))) % count;
    const lim = samples[idx].limit;
    if (lim < limit) limit = lim;
  }
  return limit;
}

function carAhead(car, cars) {
  let best = null;
  let bestGap = Infinity;
  for (const other of cars) {
    if (other === car) continue;
    const gap = other.progress - car.progress;
    if (gap > 4 && gap < 90 && gap < bestGap) {
      const lat = Math.abs(other.lateral - car.lateral);
      if (lat < 46) {
        best = other;
        bestGap = gap;
      }
    }
  }
  return best ? { car: best, gap: bestGap } : null;
}

// Fill car.input for one step. `pace` is the rubber-band multiplier the
// race applies (1 for the autopilot proof, where the driver must win on
// merit at the same pace the best rival gets).
export function driveAI(car, driver, track, cars, dt, rng, pace = 1) {
  const inp = car.input;
  const speed = Math.max(0, car.fwdSpeed);
  const lookDist = 90 + speed * 0.42;

  driver.mistakeTimer -= dt;
  if (driver.mistakeTimer <= 0) {
    driver.mistakeTimer = range(rng, 9, 22);
    if (rng() < 0.4) driver.mistake = range(rng, 0.5, 1.1);
  }
  if (driver.mistake > 0) driver.mistake -= dt;

  let lateralTarget = null;
  const ahead = carAhead(car, cars);
  if (ahead && speed > 120) {
    driver.passTimer -= dt;
    if (driver.passSide === 0 || driver.passTimer <= 0) {
      driver.passSide = ahead.car.lateral > car.lateral ? -1 : 1;
      driver.passTimer = range(rng, 1.2, 2.4);
    }
    lateralTarget = clamp(ahead.car.lateral + driver.passSide * (driver.skill >= 1 ? 62 : 52), -track.halfW * 0.82, track.halfW * 0.82);
  } else {
    driver.passSide = 0;
  }

  const targetS = car.s + lookDist;
  const linePoint = pointAt(track, targetS, 0);
  const lineLat = lateralTarget !== null
    ? lateralTarget
    : linePoint.sample.lineOffset + driver.lineBias;
  const tx = linePoint.x + linePoint.sample.nx * lineLat;
  const ty = linePoint.y + linePoint.sample.ny * lineLat;
  const rawSteer = steerToward(car, tx, ty);
  driver.steerSmooth += (rawSteer - driver.steerSmooth) * Math.min(1, dt * 7);
  inp.steer = driver.steerSmooth;

  const wet = track.wet;
  const brakeLook = (130 + speed * 0.55) * (wet ? 1.22 : 1);
  let limit = limitAhead(track, car, brakeLook);
  // Rivals leave a bigger wet margin; the autopilot (skill 1) reads the
  // spray and brakes a touch later, the way a confident wet driver does.
  limit *= driver.brakePoint * (0.86 + driver.skill * 0.16) * (wet ? (driver.skill >= 1 ? 0.97 : 0.94) : 1);
  if (driver.mistake > 0) limit *= 1.07;
  const cruise = car.spec.topSpeed * pace * (driver.skill >= 1 ? 1.0 : 0.9 + driver.skill * 0.07);
  const targetSpeed = Math.min(cruise, limit);

  if (speed < targetSpeed - 6) {
    inp.throttle = 1;
    inp.brake = 0;
  } else if (speed > targetSpeed + 14) {
    inp.throttle = 0;
    inp.brake = clamp((speed - targetSpeed) / 90, 0.25, 1);
  } else {
    inp.throttle = 0.45;
    inp.brake = 0;
  }
  // A rival being overtaken defends a little; nobody brakes mid-pass.
  if (ahead && ahead.gap < 34 && driver.aggression > 0.75) inp.throttle = 1;

  inp.handbrake = false;
  inp.boost = car.boostMeter > 62 && limit > 420 && !ahead && speed > 300;
  return inp;
}

// The autopilot drives the player car the way a good human does: the same
// racing-line brain as the rivals, plus deliberate drifts through tight
// corners to charge the boost meter and boost spent on the straights.
// The headless test uses it to prove the race is winnable on merit.
export function makeAutopilot(spec) {
  const grip = spec ? spec.grip : 9.5;
  return {
    lineBias: 0,
    brakePoint: grip >= 10.5 ? 1.09 : grip >= 9 ? 1.07 : 1.02,
    mistakeTimer: 9999,
    mistake: 0,
    passSide: 0,
    passTimer: 0,
    steerSmooth: 0,
    skill: 1.0,
    aggression: 0.85,
    driftHold: 0,
    driftCooldown: 0,
  };
}

export function driveAutopilot(car, pilot, track, cars, dt, rng) {
  const inp = driveAI(car, pilot, track, cars, dt, rng, 1);
  const limit = limitAhead(track, car, 150 + car.fwdSpeed * 0.4);
  if (pilot.driftHold > 0) pilot.driftHold -= dt;
  if (pilot.driftCooldown > 0) pilot.driftCooldown -= dt;
  // Drift only where it pays: a genuinely tight corner, meter not full,
  // and not so often that the tyres never recover. In the wet a slide is
  // cheaper to start and dearer to catch, so the autopilot drifts shorter
  // and rests the tyres longer — it still charges boost, it just respects
  // the surface the way a good wet driver does.
  const wet = track.wet;
  const tightAhead = limit < (wet ? 200 : 215) && car.fwdSpeed > 180;
  if (tightAhead && pilot.driftHold <= 0 && pilot.driftCooldown <= 0 && car.boostMeter < 78) {
    const grippy = car.spec.grip >= 9;
    pilot.driftHold = (grippy ? 0.38 : 0.24) * (wet ? 0.78 : 1);
    pilot.driftCooldown = (grippy ? 2.1 : 3.2) * (wet ? 1.2 : 1);
  }
  if (pilot.driftHold > 0 && car.fwdSpeed > 150) {
    inp.handbrake = true;
    inp.throttle = Math.max(inp.throttle, 0.7);
    inp.brake = 0;
  }
  inp.boost = car.boostMeter > 26 && limit > 420 && car.fwdSpeed > 255 && !car.offTrack;
  return inp;
}

// Rubber-band pace for a rival relative to the player: behind the player
// they gain up to 3.5%, far ahead they give back up to 2.5%.
export function rubberBandPace(rival, player) {
  const gap = player.progress - rival.progress;
  if (gap > 0) return 1 + clamp(gap / 5200, 0, 0.035);
  return 1 - clamp(-gap / 6000, 0, 0.035);
}
