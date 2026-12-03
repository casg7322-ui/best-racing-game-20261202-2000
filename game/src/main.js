// Copperbay Grand Prix: screen flow and the frame loop. Title screen runs
// a live attract race behind the menus; the race screen follows the player
// with a speed-aware camera; the results screen builds the podium. A
// ?shot= parameter stages deterministic scenes for screenshots, driving
// the player car with the same autopilot the headless test proves can win.
//
// Conditions live here too: rain streaks fall across the frame and spray
// streams off every car in the wet, the night attract race runs under its
// floodlights behind the title cards, and each circuit card carries its
// condition chip (NIGHT / RAIN / SUNSET) so the choice is informed.

import { clamp, mulberry32 } from './rng.js';
import { TRACK_DEFS, buildTrack } from './tracks.js';
import { PLAYER_CARS } from './cars.js';
import { createRace, stepRace, formatTime, formatGap } from './race.js';
import { makeDriver, driveAI, driveAutopilot, makeAutopilot } from './ai.js';
import { makeWorldCanvas, makeSkidCanvas, stampSkid, drawCar, drawStartGantry, Particles } from './render.js';
import { drawHud, drawTrackOutline } from './hud.js';
import { RaceAudio } from './audio.js';
import { Input } from './input.js';

const VIEW_W = 1280;
const VIEW_H = 720;
const STEP = 1 / 60;

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');
const input = new Input(canvas);
const audio = new RaceAudio();
const fxRng = mulberry32(20261203);

const state = {
  screen: 'title',
  trackId: 'copperbay',
  carId: 'falcon',
  race: null,
  worldCanvas: null,
  skidCanvas: null,
  skidCtx: null,
  particles: new Particles(),
  attract: null,
  attractWorld: null,
  attractDriver: null,
  paused: false,
  shake: 0,
  countdownMark: 4,
  buttons: [],
  bestLaps: loadBestLaps(),
  shotMode: null,
};

function loadBestLaps() {
  try {
    return JSON.parse(localStorage.getItem('copperbay-best') || '{}');
  } catch {
    return {};
  }
}

function saveBestLap(trackId, lapTime) {
  if (!lapTime) return;
  const prev = state.bestLaps[trackId];
  if (!prev || lapTime < prev) {
    state.bestLaps[trackId] = lapTime;
    try {
      localStorage.setItem('copperbay-best', JSON.stringify(state.bestLaps));
    } catch {
      // Storage can be unavailable on some static hosts; the game plays on.
    }
  }
}

function startAttract() {
  state.attract = createRace(state.trackId, state.carId, 777);
  state.attract.phase = 'racing';
  state.attract.countdown = 0;
  state.attractDriver = makeAutopilot(state.attract.player.spec);
  state.attractWorld = makeWorldCanvas(state.attract.track);
}

function startRace() {
  const seed = (Date.now() % 100000) + 7;
  state.race = createRace(state.trackId, state.carId, seed);
  state.worldCanvas = makeWorldCanvas(state.race.track);
  state.skidCanvas = makeSkidCanvas(state.race.track);
  state.skidCtx = state.skidCanvas.getContext('2d');
  state.particles = new Particles();
  state.screen = 'race';
  state.paused = false;
  state.countdownMark = 4;
  state.shake = 0;
  audio.ensure();
}

function pointerWorld(camera) {
  if (!input.mouse.seen) return null;
  return {
    x: camera.x + (input.mouse.x - VIEW_W / 2) / camera.scale,
    y: camera.y + (input.mouse.y - VIEW_H / 2) / camera.scale,
  };
}

function cameraFor(car) {
  // Close chase camera: the pack fills the frame and the cars read at
  // thumbnail size; speed pulls the view back a little for braking room.
  const speedRatio = clamp(car.speed / 540, 0, 1);
  const scale = 2.02 - speedRatio * 0.28;
  return {
    x: car.x + car.vx * 0.3,
    y: car.y + car.vy * 0.3,
    scale,
  };
}

function handleEvents(race) {
  for (const ev of race.events) {
    if (ev.type === 'scrape') {
      state.particles.burst('spark', ev.x, ev.y, 7, fxRng);
      if (ev.car.isPlayer) {
        state.shake = Math.min(1, state.shake + 0.55);
        audio.scrape();
      }
    } else if (ev.type === 'bump') {
      state.particles.burst('spark', ev.x, ev.y, 5, fxRng);
    } else if (ev.type === 'smoke') {
      const car = ev.car;
      if (race.track.wet) {
        // A wet slide throws spray, not tyre smoke.
        state.particles.spray(car, 3, fxRng);
      } else {
        state.particles.spawn('smoke', car.x - Math.cos(car.heading) * 12, car.y - Math.sin(car.heading) * 12, -car.vx * 0.12, -car.vy * 0.12, 0.7, 6, 'rgba(235,235,240,0.5)');
      }
    } else if (ev.type === 'spray') {
      state.particles.spray(ev.car, ev.amount || 1, fxRng);
    } else if (ev.type === 'dust') {
      const car = ev.car;
      if (fxRng() < 0.6) state.particles.spawn('dust', car.x, car.y, -car.vx * 0.1, -car.vy * 0.1, 0.6, 5, 'rgba(196,164,110,0.5)');
    } else if (ev.type === 'go') {
      audio.countBeep(true);
    } else if (ev.type === 'lapDone' || ev.type === 'finalLap') {
      audio.lapChime();
    } else if (ev.type === 'overtake') {
      audio.overtakeBlip();
    }
  }
}

function stepRaceScreen(dt) {
  const race = state.race;
  if (state.paused) return;
  const camera = cameraFor(race.player);
  const drive = input.driveInput(race.player, pointerWorld(camera));
  const prevPhase = race.phase;
  stepRace(race, dt, drive);
  handleEvents(race);

  if (race.phase === 'countdown') {
    const mark = race.countdown > 1.6 ? 3 : race.countdown > 0.8 ? 2 : 1;
    if (mark !== state.countdownMark) {
      state.countdownMark = mark;
      audio.countBeep(false);
    }
  }
  for (const car of race.cars) {
    if ((car.drifting || Math.abs(car.slip) > 0.3) && car.speed > 120) {
      stampSkid(state.skidCtx, car, race.track.wet);
    }
  }
  state.particles.update(dt);
  state.shake = Math.max(0, state.shake - dt * 2.4);
  const player = race.player;
  audio.updateEngine(clamp(player.speed / 540, 0, 1), Math.abs(player.slip), player.boosting);
  if (prevPhase !== 'finished' && race.phase === 'finished') {
    saveBestLap(race.def.id, player.bestLap);
    audio.finishJingle(race.playerResult && race.playerResult.position === 1);
    audio.stopEngine();
    state.screen = 'results';
  }
}

function drawRaceWorld(race, worldCanvas, skidCanvas, camera, time) {
  ctx.fillStyle = race.def.palette.ground;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.save();
  const shakeX = state.shake > 0 ? (fxRng() - 0.5) * 9 * state.shake : 0;
  const shakeY = state.shake > 0 ? (fxRng() - 0.5) * 9 * state.shake : 0;
  ctx.translate(VIEW_W / 2 + shakeX, VIEW_H / 2 + shakeY);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-camera.x, -camera.y);
  ctx.drawImage(worldCanvas, 0, 0);
  if (skidCanvas) ctx.drawImage(skidCanvas, 0, 0);
  if (race.phase === 'countdown' || race.time < 2) drawStartGantry(ctx, race.track, race.countdown);
  state.particles.draw(ctx);
  const condId = race.def.condition ? race.def.condition.id : '';
  const ordered = race.cars.slice().sort((a, b) => a.y - b.y);
  for (const car of ordered) drawCar(ctx, car, time, condId);
  ctx.restore();

  // Rain falls across the whole frame: slanted streaks drifting with the
  // camera, denser and brighter than a drizzle so a still frame reads wet.
  if (condId === 'rain') {
    ctx.strokeStyle = 'rgba(190,220,255,0.4)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 110; i++) {
      const x = ((i * 173 + Math.floor(time * 620)) % (VIEW_W + 120)) - 60;
      const y = ((i * 281 + Math.floor(time * 980)) % (VIEW_H + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 17);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(120,170,220,0.05)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // Speed streaks at the frame edges when the car is really moving.
  const speedRatio = clamp(race.player.speed / 540, 0, 1);
  if (speedRatio > 0.78 && race.phase === 'racing') {
    ctx.strokeStyle = 'rgba(245,240,230,0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const y = (i * 173 + Math.floor(time * 900)) % VIEW_H;
      const len = 40 + speedRatio * 60;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(len, y);
      ctx.moveTo(VIEW_W, y + 30);
      ctx.lineTo(VIEW_W - len, y + 30);
      ctx.stroke();
    }
  }
}

// ------------------------------------------------------------------- title

function fitCamera(track) {
  const scale = Math.min(VIEW_W / track.def.world.w, VIEW_H / track.def.world.h) * 1.02;
  return { x: track.def.world.w / 2, y: track.def.world.h / 2, scale };
}

function addButton(x, y, w, h, action, label) {
  state.buttons.push({ x, y, w, h, action, label });
}

function drawTitle(time) {
  const race = state.attract;
  const camera = fitCamera(race.track);
  drawRaceWorld(race, state.attractWorld, null, camera, time);
  ctx.fillStyle = 'rgba(6,10,18,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.textAlign = 'left';
  ctx.font = '900 54px Arial, sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(6,10,18,0.85)';
  ctx.strokeText('COPPERBAY', 36, 72);
  ctx.fillStyle = '#ffb03a';
  ctx.fillText('COPPERBAY', 36, 72);
  ctx.font = '900 30px Arial, sans-serif';
  ctx.strokeText('GRAND PRIX', 38, 108);
  ctx.fillStyle = '#f5f0e6';
  ctx.fillText('GRAND PRIX', 38, 108);
  ctx.font = '700 16px Arial, sans-serif';
  ctx.fillStyle = '#2ee6c8';
  ctx.fillText('3 circuits · night / rain / sunset · drift-boost + slipstream · beat the pack', 38, 134);
  // One big feature line that survives thumbnail size.
  ctx.fillStyle = 'rgba(8,12,20,0.88)';
  ctx.beginPath();
  ctx.roundRect(36, 148, 812, 48, 10);
  ctx.fill();
  ctx.strokeStyle = '#ffb03a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = '900 27px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.fillText('8-CAR PACK · DRIFT BOOST · SLIPSTREAM · SECTOR SPLITS', 442, 182);
  ctx.textAlign = 'left';

  // Track cards.
  state.buttons = [];
  TRACK_DEFS.forEach((def, i) => {
    const x = 36 + i * 272;
    const y = 452;
    const w = 256;
    const h = 168;
    const selected = state.trackId === def.id;
    ctx.fillStyle = selected ? 'rgba(255,176,58,0.2)' : 'rgba(8,12,20,0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffb03a' : 'rgba(245,240,230,0.25)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '900 16px Arial, sans-serif';
    ctx.fillStyle = '#f5f0e6';
    ctx.fillText(def.name.toUpperCase(), x + 14, y + 26);
    ctx.font = '700 13px Arial, sans-serif';
    ctx.fillStyle = '#ffb03a';
    ctx.fillText(`[${i + 1}]`, x + w - 38, y + 26);
    // Condition chip: what the weather will do to the driving, up front.
    const cond = def.condition || { label: '', chip: '#2ee6c8' };
    ctx.fillStyle = cond.chip;
    ctx.beginPath();
    ctx.roundRect(x + 14, y + 34, 82, 20, 6);
    ctx.fill();
    ctx.font = '900 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#10141c';
    ctx.fillText(cond.label, x + 55, y + 48);
    ctx.textAlign = 'left';
    ctx.font = '700 11px Arial, sans-serif';
    ctx.fillStyle = 'rgba(245,240,230,0.8)';
    ctx.fillText(cond.detail, x + 104, y + 48);
    const track = buildTrack(def);
    drawTrackOutline(ctx, track, { x: x + 16, y: y + 60, w: w - 32, h: 52 }, 4);
    ctx.textAlign = 'left';
    ctx.font = '600 12px Arial, sans-serif';
    ctx.fillStyle = 'rgba(245,240,230,0.85)';
    wrapText(def.tagline, x + 14, y + 128, w - 28, 15);
    const best = state.bestLaps[def.id];
    ctx.font = '800 12px Arial, sans-serif';
    ctx.fillStyle = best ? '#2ee6c8' : 'rgba(245,240,230,0.55)';
    ctx.fillText(best ? `BEST LAP ${formatTime(best)}` : `${def.corners.length} NAMED CORNERS · ${def.laps} LAPS`, x + 14, y + 158);
    addButton(x, y, w, h, () => selectTrack(def.id), def.name);
  });

  // Car cards on the right.
  PLAYER_CARS.forEach((car, i) => {
    const x = 880;
    const y = 160 + i * 96;
    const w = 364;
    const h = 84;
    const selected = state.carId === car.id;
    ctx.fillStyle = selected ? 'rgba(46,230,200,0.16)' : 'rgba(8,12,20,0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? '#2ee6c8' : 'rgba(245,240,230,0.25)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = car.color;
    ctx.fillRect(x + 14, y + 14, 34, 20);
    ctx.fillStyle = car.stripe;
    ctx.fillRect(x + 14, y + 22, 34, 4);
    ctx.font = '900 18px Arial, sans-serif';
    ctx.fillStyle = '#f5f0e6';
    ctx.fillText(car.name, x + 58, y + 28);
    ctx.font = '600 12px Arial, sans-serif';
    ctx.fillStyle = 'rgba(245,240,230,0.8)';
    ctx.fillText(car.blurb, x + 58, y + 46);
    const bars = [['SPD', car.bars.speed], ['ACC', car.bars.accel], ['GRP', car.bars.grip]];
    bars.forEach(([label, v], bi) => {
      const bx = x + 58 + bi * 100;
      ctx.font = '800 10px Arial, sans-serif';
      ctx.fillStyle = 'rgba(245,240,230,0.7)';
      ctx.fillText(label, bx, y + 64);
      ctx.fillStyle = 'rgba(245,240,230,0.16)';
      ctx.fillRect(bx + 30, y + 56, 56, 8);
      ctx.fillStyle = '#ffb03a';
      ctx.fillRect(bx + 30, y + 56, 56 * v, 8);
    });
    addButton(x, y, w, h, () => { state.carId = car.id; }, car.name);
  });

  // Start button and controls.
  const sx = 880;
  const sy = 452;
  ctx.fillStyle = '#e8452c';
  ctx.beginPath();
  ctx.roundRect(sx, sy, 364, 64, 14);
  ctx.fill();
  ctx.font = '900 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('START RACE', sx + 182, sy + 41);
  ctx.textAlign = 'left';
  addButton(sx, sy, 364, 64, () => startRace(), 'Start');
  ctx.font = '600 13px Arial, sans-serif';
  ctx.fillStyle = 'rgba(245,240,230,0.9)';
  ctx.fillText('Drive: WASD / arrows, or hold mouse to steer', sx, sy + 92);
  ctx.fillText('SPACE drift charges boost · SHIFT boost · slipstream to tow', sx, sy + 112);
  ctx.fillText('R reset · P pause · M mute · Rain = brake early!', sx, sy + 132);
}

function wrapText(str, x, y, maxWidth, lineHeight) {
  const words = str.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      yy += lineHeight;
      line = word;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, yy);
}

function selectTrack(id) {
  if (state.trackId === id) return;
  state.trackId = id;
  startAttract();
}

// ----------------------------------------------------------------- results

function drawResults(time) {
  const race = state.race;
  const camera = fitCamera(race.track);
  drawRaceWorld(race, state.worldCanvas, state.skidCanvas, camera, time);
  ctx.fillStyle = 'rgba(6,10,18,0.48)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const result = race.playerResult;
  const pos = result ? result.position : 8;
  const headline = pos === 1 ? 'VICTORY!' : pos <= 3 ? `PODIUM · P${pos}` : `FINISHED P${pos}`;
  ctx.textAlign = 'center';
  ctx.font = '900 52px Arial, sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(6,10,18,0.85)';
  ctx.strokeText(headline, VIEW_W / 2, 84);
  ctx.fillStyle = pos === 1 ? '#ffd23e' : '#f5f0e6';
  ctx.fillText(headline, VIEW_W / 2, 84);
  ctx.font = '700 17px Arial, sans-serif';
  ctx.fillStyle = '#2ee6c8';
  ctx.fillText(`${race.def.name} · ${race.laps} laps · ${formatTime(result ? result.time : race.time)}`, VIEW_W / 2, 114);

  // Podium blocks with the top three cars parked on top.
  const podium = [[1, 0], [0, 1], [2, 2]];
  const baseY = 398;
  podium.forEach(([rowIdx, slot]) => {
    const row = race.results[rowIdx];
    if (!row) return;
    const cx = VIEW_W / 2 + (slot - 1) * 190;
    const heights = [150, 104, 78];
    const hgt = heights[rowIdx];
    ctx.fillStyle = rowIdx === 0 ? '#8a6d2f' : rowIdx === 1 ? '#5d6675' : '#7a4a2f';
    ctx.fillRect(cx - 80, baseY - hgt, 160, hgt);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(cx - 80, baseY - hgt, 160, 8);
    ctx.font = '900 34px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(rowIdx + 1), cx, baseY - hgt / 2 + 12);
    ctx.save();
    ctx.translate(cx, baseY - hgt - 38);
    ctx.scale(1.22, 1.22);
    const ghost = { ...row.car, x: 0, y: 0, heading: -Math.PI / 2, slip: 0, boosting: false, speed: 0, slipstream: false, parked: true };
    drawCar(ctx, ghost, time, race.def.condition ? race.def.condition.id : '');
    ctx.restore();
    ctx.font = '900 16px Arial, sans-serif';
    ctx.fillStyle = row.car.isPlayer ? '#ffd23e' : '#f5f0e6';
    ctx.fillText(row.car.spec.short, cx, baseY + 24);
    ctx.font = '600 13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(245,240,230,0.85)';
    ctx.fillText(formatTime(row.time), cx, baseY + 44);
  });

  // Full classification table.
  const tx = VIEW_W / 2 - 330;
  const ty = 452;
  ctx.fillStyle = 'rgba(8,12,20,0.85)';
  ctx.beginPath();
  ctx.roundRect(tx, ty, 660, 164, 12);
  ctx.fill();
  const winnerTime = race.results[0].time;
  race.results.forEach((row, i) => {
    const ry = ty + 26 + i * 18;
    ctx.font = '800 14px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = row.car.spec.color;
    ctx.fillRect(tx + 16, ry - 10, 9, 11);
    ctx.fillStyle = row.car.isPlayer ? '#ffd23e' : '#f5f0e6';
    ctx.fillText(`P${row.position}  ${row.car.spec.name}`, tx + 34, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(245,240,230,0.85)';
    ctx.fillText(row.position === 1 ? formatTime(row.time) : `+${(row.time - winnerTime).toFixed(1)}s`, tx + 644, ry);
    ctx.textAlign = 'left';
  });

  const player = race.player;
  ctx.textAlign = 'center';
  ctx.font = '700 15px Arial, sans-serif';
  ctx.fillStyle = '#2ee6c8';
  ctx.fillText(`Best lap ${formatTime(player.bestLap)} · Top speed ${Math.round(player.topSpeedSeen * 0.55)} km/h · Overtakes ${player.overtakes} · Drift ${player.driftTotal.toFixed(1)}s`, VIEW_W / 2, 642);

  state.buttons = [];
  drawMenuButton(VIEW_W / 2 - 230, 658, 220, 44, 'RACE AGAIN', () => startRace());
  drawMenuButton(VIEW_W / 2 + 10, 658, 220, 44, 'CHANGE TRACK', () => { state.screen = 'title'; startAttract(); });
}

function drawMenuButton(x, y, w, h, label, action) {
  ctx.fillStyle = '#e8452c';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.font = '900 18px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, x + w / 2, y + h / 2 + 6);
  ctx.textAlign = 'left';
  addButton(x, y, w, h, action, label);
}

function drawPaused() {
  ctx.fillStyle = 'rgba(6,10,18,0.6)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.font = '900 44px Arial, sans-serif';
  ctx.fillStyle = '#f5f0e6';
  ctx.fillText('PAUSED', VIEW_W / 2, 300);
  ctx.font = '600 16px Arial, sans-serif';
  ctx.fillText('P resume · R restart race · Esc back to title', VIEW_W / 2, 334);
  ctx.textAlign = 'left';
  state.buttons = [];
  drawMenuButton(VIEW_W / 2 - 110, 360, 220, 48, 'RESUME', () => { state.paused = false; });
  drawMenuButton(VIEW_W / 2 - 110, 420, 220, 48, 'RESTART', () => startRace());
  drawMenuButton(VIEW_W / 2 - 110, 480, 220, 48, 'TITLE', () => { state.screen = 'title'; startAttract(); });
}

function resetPlayerToTrack() {
  const race = state.race;
  const car = race.player;
  const sm = race.track.samples[car.sampleIndex];
  car.x = sm.x + sm.nx * clamp(car.lateral, -trackHalf(race), trackHalf(race));
  car.y = sm.y + sm.ny * clamp(car.lateral, -trackHalf(race), trackHalf(race));
  car.heading = sm.heading;
  car.vx = 0;
  car.vy = 0;
}

function trackHalf(race) {
  return race.track.halfW * 0.5;
}

// -------------------------------------------------------------------- loop

let lastStamp = 0;
let accumulator = 0;
let clock = 0;

function frame(stamp) {
  requestAnimationFrame(frame);
  if (!lastStamp) lastStamp = stamp;
  let dt = Math.min(0.1, (stamp - lastStamp) / 1000);
  lastStamp = stamp;
  clock += dt;
  accumulator += dt;

  handleMenuInput();
  while (accumulator >= STEP) {
    accumulator -= STEP;
    if (state.screen === 'title') {
      stepRace(state.attract, STEP, driveAutopilot(state.attract.player, state.attractDriver, state.attract.track, state.attract.cars, STEP, state.attract.rng));
      state.particles.update(STEP);
    } else if (state.screen === 'race') {
      stepRaceScreen(STEP);
    } else if (state.screen === 'results') {
      state.particles.update(STEP);
    }
  }

  if (state.screen === 'title') {
    drawTitle(clock);
  } else if (state.screen === 'race') {
    const race = state.race;
    drawRaceWorld(race, state.worldCanvas, state.skidCanvas, cameraFor(race.player), clock);
    drawHud(ctx, race, { w: VIEW_W, h: VIEW_H });
    if (state.paused) drawPaused();
  } else if (state.screen === 'results') {
    drawResults(clock);
  }
  input.endFrame();
}

function handleMenuInput() {
  const clicks = input.takeClicks();
  if (state.screen === 'title') {
    if (input.wasPressed('1')) selectTrack(TRACK_DEFS[0].id);
    if (input.wasPressed('2')) selectTrack(TRACK_DEFS[1].id);
    if (input.wasPressed('3')) selectTrack(TRACK_DEFS[2].id);
    if (input.wasPressed('enter')) startRace();
  } else if (state.screen === 'race') {
    if (input.wasPressed('p')) state.paused = !state.paused;
    if (input.wasPressed('escape')) {
      if (state.paused) { state.screen = 'title'; startAttract(); }
      else state.paused = true;
    }
    if (input.wasPressed('r') && !state.paused) resetPlayerToTrack();
    if (input.wasPressed('m')) audio.toggleMute();
  } else if (state.screen === 'results') {
    if (input.wasPressed('enter')) startRace();
    if (input.wasPressed('escape')) { state.screen = 'title'; startAttract(); }
  }
  for (const click of clicks) {
    for (const button of state.buttons) {
      if (click.x >= button.x && click.x <= button.x + button.w && click.y >= button.y && click.y <= button.y + button.h) {
        audio.ensure();
        button.action();
        break;
      }
    }
  }
}

// ------------------------------------------------------------- shot staging

function stageRace(seed, trackId = 'copperbay', carId = 'falcon') {
  const race = createRace(trackId, carId, seed);
  race.phase = 'racing';
  race.countdown = 0;
  const pilot = makeAutopilot(race.player.spec);
  state.race = race;
  state.worldCanvas = makeWorldCanvas(race.track);
  state.skidCanvas = makeSkidCanvas(race.track);
  state.skidCtx = state.skidCanvas.getContext('2d');
  state.particles = new Particles();
  state.screen = 'race';
  return { race, pilot };
}

function stepStaged(race, pilot, steps, override) {
  for (let i = 0; i < steps; i++) {
    const drive = override
      ? override(race, i)
      : driveAutopilot(race.player, pilot, race.track, race.cars, STEP, race.rng);
    stepRace(race, STEP, drive);
    for (const car of race.cars) {
      if ((car.drifting || Math.abs(car.slip) > 0.3) && car.speed > 120) stampSkid(state.skidCtx, car, race.track.wet);
    }
    handleEvents(race);
    state.particles.update(STEP);
    if (race.phase === 'finished') break;
  }
}

function stageShot(name) {
  state.shotMode = name;
  if (name === 'title') {
    startAttract();
    for (let i = 0; i < 1500; i++) {
      stepRace(state.attract, STEP, driveAutopilot(state.attract.player, state.attractDriver, state.attract.track, state.attract.cars, STEP, state.attract.rng));
      state.particles.update(STEP);
    }
    state.screen = 'title';
    drawTitle(12);
    return;
  }
  if (name === 'finish') {
    for (const seed of [7, 11, 23, 42, 99, 5, 31]) {
      const { race, pilot } = stageRace(seed);
      stepStaged(race, pilot, 60 * 240);
      if (race.playerResult && race.playerResult.position === 1) break;
    }
    state.screen = 'results';
    drawResults(12);
    return;
  }
  if (name === 'cover') {
    // Sunset final-lap overtake at Dune Coast: the player P2 in the tow,
    // nitro lit, hunting a drifting leader through a festival corner.
    // Probe several seeds over the deterministic sim and keep the moment
    // with the densest pack on the final lap — bodies in frame first,
    // then the slipstream story inside that pack, at real speed so the
    // analog dial reads ~200 km/h.
    let bestSeed = 7;
    let bestStep = 60 * 60;
    let bestScore = -Infinity;
    for (const seed of [7, 11, 23, 42, 99, 5, 31, 17, 53, 71, 13, 29]) {
      const probe = stageRace(seed, 'dunecoast', 'falcon');
      for (let step = 0; step < 60 * 300; step++) {
        stepStaged(probe.race, probe.pilot, 1);
        const p = probe.race.player;
        if (probe.race.phase === 'finished') break;
        if (p.lap < probe.race.laps) continue;
        // The cover story is the P2 overtake: only P2 moments compete.
        if (p.position !== 2) continue;
        let near = 0;
        let aheadNear = 0;
        let rivalDrifting = false;
        let towGap = Infinity;
        let crowdPenalty = 0;
        const nearCars = [];
        for (const car of probe.race.cars) {
          if (car === p) continue;
          const dist = Math.hypot(car.x - p.x, car.y - p.y);
          if (dist < 72) crowdPenalty += 20;
          if (dist < 400) {
            near++;
            nearCars.push(car);
            if (car.progress > p.progress - 60) aheadNear++;
            if (car.drifting && car.progress > p.progress) rivalDrifting = true;
          }
          const gap = car.progress - p.progress;
          if (gap > 0 && gap < towGap) towGap = gap;
        }
        const inCorner = probe.race.track.corners.some((c) => {
          return c.fromS <= c.toS ? p.s >= c.fromS && p.s <= c.toS + 140 : p.s >= c.fromS || p.s <= c.toS + 140;
        });
        for (let a = 0; a < nearCars.length; a++) {
          for (let b = a + 1; b < nearCars.length; b++) {
            if (Math.hypot(nearCars[a].x - nearCars[b].x, nearCars[a].y - nearCars[b].y) < 84) crowdPenalty += 18;
          }
        }
        let shapePenalty = 0;
        if (nearCars.length >= 2) {
          const all = [p, ...nearCars];
          const bw = Math.max(...all.map((c) => c.x)) - Math.min(...all.map((c) => c.x));
          const bh = Math.max(...all.map((c) => c.y)) - Math.min(...all.map((c) => c.y));
          // A tall narrow string of cars fights the HUD clock and popups;
          // a diagonal or horizontal pack fills the wide frame.
          if (bh > bw * 1.25) shapePenalty = 18;
          if (bw > 120 && bh > 70 && bh <= bw * 1.25) shapePenalty = -8;
        }
        const kmh = Math.abs(p.fwdSpeed) * 0.55;
        const limitHere = probe.race.track.samples[p.sampleIndex] ? probe.race.track.samples[p.sampleIndex].limit : 0;
        const score = near * 11 + aheadNear * 4 + (near >= 4 ? 18 : near <= 2 ? -22 : 0)
          + (p.position === 2 ? 32 : p.position === 3 ? 10 : p.position === 1 ? -12 : p.position === 4 ? -8 : -22)
          + (p.slipstream ? 14 : -30)
          + (towGap >= 48 && towGap <= 120 ? 9 : towGap < 42 ? -10 : 0)
          + (rivalDrifting ? 9 : 0)
          + (inCorner ? 4 : 0)
          - crowdPenalty - shapePenalty
          + (kmh >= 205 ? 16 : kmh >= 195 ? 12 : kmh >= 185 ? 6 : kmh >= 172 ? -4 : -12)
          + (limitHere > 400 ? 7 : limitHere > 320 ? 3 : 0)
          + (p.drifting ? -7 : 0)
          + (p.scrape > 0 ? -8 : 0)
          + (p.offTrack ? -16 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestStep = step;
          bestSeed = seed;
        }
        if (near >= 5 && aheadNear >= 2 && p.position === 2 && p.slipstream && rivalDrifting && kmh >= 195 && crowdPenalty === 0) break;
      }
    }
    const staged = stageRace(bestSeed, 'dunecoast', 'falcon');
    stepStaged(staged.race, staged.pilot, bestStep);
    staged.race.player.boostMeter = Math.max(staged.race.player.boostMeter, 82);
    // Short boost burst: long nitro flame lit, tow still holding.
    stepStaged(staged.race, staged.pilot, 19, (r) => {
      const d = driveAutopilot(r.player, staged.pilot, r.track, r.cars, STEP, r.rng);
      return { ...d, boost: true, throttle: 1, handbrake: false };
    });
    const p = staged.race.player;
    let hunted = null;
    let huntedGap = Infinity;
    for (const car of staged.race.cars) {
      if (car === p) continue;
      const gap = car.progress - p.progress;
      if (gap > 0 && gap < huntedGap) { huntedGap = gap; hunted = car; }
    }
    // The leader ahead is sliding: lay its skid marks and tyre smoke
    // through the corner so the still frame tells the overtake story.
    if (hunted) {
      const fx = Math.cos(hunted.heading);
      const fy = Math.sin(hunted.heading);
      for (let k = 0; k < 9; k++) {
        const back = k * 13;
        const ghost = { ...hunted, x: hunted.x - fx * back - fy * k * 1.6, y: hunted.y - fy * back + fx * k * 1.6 };
        stampSkid(state.skidCtx, ghost, false);
        state.particles.spawn('smoke', ghost.x - fx * 14, ghost.y - fy * 14, -hunted.vx * 0.1, -hunted.vy * 0.1, 0.85, 7 + k * 0.7, 'rgba(240,240,246,0.55)');
      }
    }
    // Two clean headlines, big: the final lap and the tow.
    staged.race.popups = [
      { text: 'FINAL LAP', kind: 'lap', ttl: 2.2, max: 2.2 },
      { text: 'SLIPSTREAM', kind: 'slipstream', ttl: 2.2, max: 2.2 },
    ];
    state.particles.list = state.particles.list.filter((pt) => pt.kind !== 'spark');
    // Frame the pack, not the sand: centre on the chase, a touch closer
    // than the race camera, pushed ahead along the player's velocity so
    // the track diagonal and festival infield fill the frame.
    const pack = staged.race.cars.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) < 520);
    const xs = pack.map((c) => c.x);
    const ys = pack.map((c) => c.y);
    const bcx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const bcy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const bw = Math.max(...xs) - Math.min(...xs) + 190;
    const bh = Math.max(...ys) - Math.min(...ys) + 190;
    const cam = cameraFor(p);
    // Fit the whole pack inside the HUD-safe frame, hero-close when the
    // pack is tight, a step wider when it strings out.
    cam.scale = Math.max(1.62, Math.min(2.08, Math.min(1020 / bw, 540 / bh)));
    cam.x = bcx * 0.62 + p.x * 0.24 + (hunted ? hunted.x : p.x) * 0.14 + p.vx * 0.06;
    cam.y = bcy * 0.62 + p.y * 0.24 + (hunted ? hunted.y : p.y) * 0.14 + p.vy * 0.06;
    drawRaceWorld(staged.race, state.worldCanvas, state.skidCanvas, cam, 12);
    drawHud(ctx, staged.race, { w: VIEW_W, h: VIEW_H });
    return;
  }
  if (name === 'drift') {
    // Wet drift at Pinewood: the Lynx sliding through the Ridge Esses in
    // the rain, spray billowing, puddles sheeting the road. The drift is
    // driven through the real wet physics — lower grip, earlier braking —
    // and pays out through the real game logic.
    const { race, pilot } = stageRace(7, 'pinewood', 'lynx');
    const esses = race.track.corners[2];
    let guard = 0;
    while (guard < 60 * 180) {
      stepStaged(race, pilot, 1);
      guard++;
      const p = race.player;
      if (p.lap >= 2 && p.s > esses.fromS + 40 && p.s < esses.apexS + 60 && p.speed > 170) break;
      if (race.phase === 'finished') break;
    }
    stepStaged(race, pilot, 38, (r) => {
      const d = driveAutopilot(r.player, pilot, r.track, r.cars, STEP, r.rng);
      return { throttle: 0.85, brake: 0, steer: d.steer, handbrake: true, boost: false };
    });
    // Release the handbrake so the drift pays out through the real game
    // logic: boost meter jumps and the DRIFT popup is the game's own.
    // Spray from the slide is still airborne at the capture.
    stepStaged(race, pilot, 3, (r) => {
      const d = driveAutopilot(r.player, pilot, r.track, r.cars, STEP, r.rng);
      return { ...d, handbrake: false };
    });
    // Keep the capture readable: the drift payout is the story here,
    // not a stack of overtake popups from the run-up.
    race.popups = race.popups.filter((p) => p.kind === 'drift');
    const driftCam = cameraFor(race.player);
    driftCam.scale *= 1.12;
    drawRaceWorld(race, state.worldCanvas, state.skidCanvas, driftCam, 12);
    drawHud(ctx, race, { w: VIEW_W, h: VIEW_H });
    return;
  }
  const { race, pilot } = stageRace(7);
  void pilot;
  drawRaceWorld(race, state.worldCanvas, state.skidCanvas, cameraFor(race.player), 12);
  drawHud(ctx, race, { w: VIEW_W, h: VIEW_H });
}

// --------------------------------------------------------------------- boot

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot) {
  document.body.classList.add('shot');
  stageShot(shot);
  document.title = 'shot-ready';
} else {
  startAttract();
  requestAnimationFrame(frame);
}
