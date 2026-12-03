// Heads-up display: position tower, lap and sector timing, minimap with
// the whole circuit, a big analog speed dial with boost and slipstream
// meters, corner banners and popups. Everything is drawn big and
// high-contrast so it survives being shrunk into a contact sheet. The
// circuit's condition (NIGHT / RAIN / SUNSET) rides in the lap panel and
// the minimap header, so a single frame says where and in what weather
// the race is happening.

import { clamp } from './rng.js';
import { formatTime, formatGap, gapToLeader, currentCorner } from './race.js';

const PANEL = 'rgba(8,12,20,0.82)';
const INK = '#f5f0e6';
const AMBER = '#ffb03a';
const TEAL = '#2ee6c8';

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,240,230,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function text(ctx, str, x, y, size, color = INK, align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px Arial, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

export function drawHud(ctx, race, view) {
  const { w, h } = view;
  const player = race.player;
  const track = race.track;

  // Top-left: lap and position, the two numbers a racer checks first,
  // with the circuit's condition chip under them.
  const cond = race.def.condition || { label: '', detail: '', chip: TEAL };
  panel(ctx, 14, 12, 212, 108);
  text(ctx, `LAP ${Math.min(player.lap, race.laps)}/${race.laps}`, 28, 48, 31, AMBER, 'left', 900);
  text(ctx, `P${player.position}`, 28, 86, 34, INK, 'left', 900);
  if (player.lap === race.laps && !player.finished) {
    ctx.fillStyle = '#ff5a4e';
    ctx.beginPath();
    ctx.roundRect(104, 60, 104, 26, 7);
    ctx.fill();
    text(ctx, 'FINAL LAP', 156, 79, 15.5, '#14161c', 'center', 900);
  } else {
    text(ctx, `of ${race.cars.length}`, 100, 86, 16, 'rgba(245,240,230,0.75)', 'left', 600);
  }
  ctx.fillStyle = cond.chip;
  ctx.beginPath();
  ctx.roundRect(24, 92, 192, 20, 6);
  ctx.fill();
  text(ctx, `${cond.label} · ${cond.detail}`, 120, 106, 11.5, '#10141c', 'center', 900);

  // Top-centre: race clock, last and best lap.
  panel(ctx, w / 2 - 130, 12, 260, 66);
  text(ctx, formatTime(race.time), w / 2, 42, 26, INK, 'center');
  const lapLine = player.bestLap > 0
    ? `BEST ${formatTime(player.bestLap)}`
    : 'BEST --:--.---';
  text(ctx, lapLine, w / 2, 66, 14, TEAL, 'center', 700);

  // Sector chips under the clock: S1 S2 S3 with the live delta colour.
  const sector = player.s < track.sectorS[0] ? 0 : player.s < track.sectorS[1] ? 1 : 2;
  for (let i = 0; i < 3; i++) {
    const x = w / 2 - 78 + i * 54;
    const done = i < sector || player.lap > 1;
    const best = player.bestSectors[i];
    const last = player.lastSectors[i];
    let color = 'rgba(245,240,230,0.35)';
    if (i === sector) color = AMBER;
    else if (done && last > 0 && best > 0) color = last <= best + 0.001 ? TEAL : '#ff5a4e';
    panel(ctx, x, 84, 48, 24);
    text(ctx, `S${i + 1}`, x + 24, 101, 14, color, 'center', 900);
  }

  drawTower(ctx, race, 14, 128);
  drawMinimap(ctx, race, 14, h - 196, 196, 140);
  drawSpeedo(ctx, race, w - 262, h - 176);
  drawCornerBanner(ctx, race, w);
  drawPopups(ctx, race, w, h);

  if (player.offTrack && race.phase === 'racing') {
    text(ctx, 'OFF TRACK', w / 2, h - 26, 17, '#ff5a4e', 'center', 900);
  }
  if (race.phase === 'countdown') {
    const n = race.countdown > 1.6 ? '3' : race.countdown > 0.8 ? '2' : '1';
    ctx.font = '900 110px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(8,12,20,0.8)';
    ctx.strokeText(n, w / 2, h / 2 + 10);
    ctx.fillStyle = '#e8452c';
    ctx.fillText(n, w / 2, h / 2 + 10);
    const cond = race.def.condition || { label: '', detail: '' };
    text(ctx, `${race.def.name} · ${cond.label} · ${race.laps} laps · beat the pack`, w / 2, h / 2 + 48, 18, INK, 'center', 700);
    text(ctx, cond.detail, w / 2, h / 2 + 72, 14, cond.chip || TEAL, 'center', 800);
  }
}

function drawTower(ctx, race, x, y) {
  const rowH = 24;
  panel(ctx, x, y, 196, race.cars.length * rowH + 34);
  text(ctx, 'POSITIONS', x + 12, y + 21, 13, AMBER, 'left', 900);
  race.standings.forEach((car, i) => {
    const ry = y + 34 + i * rowH;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,62,0.16)';
      ctx.fillRect(x + 4, ry - 15, 188, 21);
    }
    ctx.fillStyle = car.spec.color;
    ctx.fillRect(x + 10, ry - 11, 8, 12);
    text(ctx, `${i + 1}`, x + 24, ry, 14, INK, 'left', 900);
    text(ctx, car.spec.short, x + 44, ry, 14, car.isPlayer ? '#ffd23e' : INK, 'left', 800);
    const gap = car.finished ? 'FIN' : formatGap(gapToLeader(race, car));
    text(ctx, gap, x + 188, ry, 12, 'rgba(245,240,230,0.8)', 'right', 600);
  });
}

export function trackPathPoints(track, box) {
  const { def } = track;
  const scale = Math.min(box.w / def.world.w, box.h / def.world.h);
  const ox = box.x + (box.w - def.world.w * scale) / 2;
  const oy = box.y + (box.h - def.world.h * scale) / 2;
  return { scale, ox, oy };
}

export function drawTrackOutline(ctx, track, box, lineWidth = 5, color = 'rgba(245,240,230,0.9)') {
  const { scale, ox, oy } = trackPathPoints(track, box);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((sm, i) => {
    const x = ox + sm.x * scale;
    const y = oy + sm.y * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  // Start tick and numbered corner dots.
  const s0 = track.samples[0];
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.arc(ox + s0.x * scale, oy + s0.y * scale, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '800 10px Arial, sans-serif';
  ctx.textAlign = 'center';
  for (const corner of track.corners) {
    const sm = track.samples[corner.sample];
    ctx.fillStyle = '#ffb03a';
    ctx.beginPath();
    ctx.arc(ox + sm.x * scale, oy + sm.y * scale, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#14161c';
    ctx.fillText(String(corner.index), ox + sm.x * scale, oy + sm.y * scale + 3.5);
  }
  return { scale, ox, oy };
}

function drawMinimap(ctx, race, x, y, w, h) {
  panel(ctx, x, y, w, h);
  const cond = race.def.condition || { label: '', chip: AMBER };
  text(ctx, race.def.short, x + 10, y + 18, 12, AMBER, 'left', 900);
  text(ctx, cond.label, x + w - 10, y + 18, 12, cond.chip, 'right', 900);
  const box = { x: x + 8, y: y + 24, w: w - 16, h: h - 32 };
  const { scale, ox, oy } = drawTrackOutline(ctx, race.track, box, 4);
  for (const car of race.cars) {
    ctx.fillStyle = car.isPlayer ? '#ffd23e' : car.spec.color;
    ctx.strokeStyle = 'rgba(8,12,20,0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ox + car.x * scale, oy + car.y * scale, car.isPlayer ? 4.6 : 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// The speedometer is a proper analog dial: a 270-degree arc with ticks,
// a red zone, a needle and the digital speed under the hub. Boost and
// slipstream keep their own labelled bars beside it, so one glance reads
// speed, charge and tow together.
function drawSpeedo(ctx, race, x, y) {
  const player = race.player;
  panel(ctx, x, y, 248, 162);
  const kmh = Math.round(Math.abs(player.fwdSpeed) * 0.55);
  const MAX_KMH = 320;
  const cx = x + 74;
  const cy = y + 80;
  const R = 56;
  const startA = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const frac = clamp(kmh / MAX_KMH, 0, 1);
  // Dial face.
  ctx.fillStyle = 'rgba(245,240,230,0.06)';
  ctx.beginPath();
  ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,240,230,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
  ctx.stroke();
  // Track arc and red zone.
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(245,240,230,0.18)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, R, startA, startA + sweep);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,90,78,0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, R, startA + sweep * (260 / MAX_KMH), startA + sweep);
  ctx.stroke();
  // Live arc.
  ctx.strokeStyle = player.boosting ? '#ff7a3c' : TEAL;
  ctx.beginPath();
  ctx.arc(cx, cy, R, startA, startA + sweep * frac);
  ctx.stroke();
  // Ticks and numerals.
  for (let v = 0; v <= MAX_KMH; v += 40) {
    const a = startA + sweep * (v / MAX_KMH);
    const major = v % 80 === 0;
    const r1 = R - (major ? 13 : 9);
    ctx.strokeStyle = v >= 260 ? '#ff5a4e' : 'rgba(245,240,230,0.8)';
    ctx.lineWidth = major ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4));
    ctx.stroke();
    if (major && v > 0 && v < MAX_KMH) {
      text(ctx, String(v), cx + Math.cos(a) * (R - 24), cy + Math.sin(a) * (R - 24) + 4, 11, 'rgba(245,240,230,0.85)', 'center', 800);
    }
  }
  // Needle and hub.
  const na = startA + sweep * frac;
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * 10, cy - Math.sin(na) * 10);
  ctx.lineTo(cx + Math.cos(na) * (R - 12), cy + Math.sin(na) * (R - 12));
  ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#14161c';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
  ctx.fill();
  // Digital speed under the hub.
  text(ctx, String(kmh), cx, cy + 40, 35, INK, 'center', 900);
  text(ctx, 'km/h', cx, cy + 54, 12, 'rgba(245,240,230,0.7)', 'center', 700);
  // Meters beside the dial: boost, slipstream, drift state.
  const mx = x + 148;
  const mw = 86;
  text(ctx, 'BOOST', mx, y + 34, 13, AMBER, 'left', 900);
  ctx.fillStyle = 'rgba(245,240,230,0.14)';
  ctx.fillRect(mx, y + 42, mw, 13);
  const boostColor = player.boosting ? '#ff7a3c' : player.boostMeter > 60 ? '#ffd23e' : AMBER;
  ctx.fillStyle = boostColor;
  ctx.fillRect(mx, y + 42, mw * (player.boostMeter / 100), 13);
  text(ctx, 'SLIPSTREAM', mx, y + 78, 13, TEAL, 'left', 900);
  ctx.fillStyle = 'rgba(245,240,230,0.14)';
  ctx.fillRect(mx, y + 86, mw, 13);
  ctx.fillStyle = TEAL;
  ctx.fillRect(mx, y + 86, mw * (player.slipstream ? clamp(player.slipstreamTime / 2, 0.15, 1) : 0), 13);
  if (player.drifting) {
    text(ctx, 'DRIFTING', mx, y + 122, 14, '#ff5a4e', 'left', 900);
    ctx.fillStyle = 'rgba(245,240,230,0.14)';
    ctx.fillRect(mx, y + 129, mw, 8);
    ctx.fillStyle = '#ff5a4e';
    ctx.fillRect(mx, y + 129, mw * (player.driftCharge / 100), 8);
  } else if (player.slipstream) {
    text(ctx, 'IN THE TOW', mx, y + 122, 13, TEAL, 'left', 900);
    text(ctx, 'PULL OUT!', mx, y + 140, 12, 'rgba(245,240,230,0.75)', 'left', 700);
  } else {
    text(ctx, player.boostMeter > 25 ? 'SHIFT = BOOST' : 'DRIFT TO', mx, y + 122, 12, 'rgba(245,240,230,0.65)', 'left', 700);
    text(ctx, player.boostMeter > 25 ? 'SPACE = DRIFT' : 'CHARGE BOOST', mx, y + 140, 12, 'rgba(245,240,230,0.65)', 'left', 700);
  }
}

function drawCornerBanner(ctx, race, w) {
  if (race.phase !== 'racing') return;
  const corner = currentCorner(race.track, race.player.s);
  if (!corner) return;
  const label = `T${corner.index} · ${corner.name.toUpperCase()}`;
  ctx.font = '900 19px Arial, sans-serif';
  const tw = ctx.measureText(label).width + 34;
  panel(ctx, w / 2 - tw / 2, 116, tw, 34);
  text(ctx, label, w / 2, 139, 19, INK, 'center', 900);
}

function drawPopups(ctx, race, w, h) {
  race.popups.forEach((p, i) => {
    const alpha = clamp(p.ttl / 0.5, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.font = '900 40px Arial, sans-serif';
    ctx.textAlign = 'center';
    const y = h * 0.25 + i * 50;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(8,12,20,0.85)';
    ctx.strokeText(p.text, w / 2, y);
    ctx.fillStyle = p.kind === 'go' ? '#2ee06b' : p.kind === 'drift' ? '#ff7a3c' : p.kind === 'overtake' || p.kind === 'slipstream' ? TEAL : '#ffd23e';
    ctx.fillText(p.text, w / 2, y);
    ctx.globalAlpha = 1;
  });
}
