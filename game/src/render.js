// World rendering. The static circuit (ground, asphalt, kerbs, pit lane,
// grandstands, scenery) is painted once per track into an offscreen canvas;
// each frame blits the camera window and draws skid marks, particles and
// cars on top. Cars get distinct silhouettes per shape so the field reads
// at thumbnail size.

import { mulberry32, range, clamp } from './rng.js';
import { pointAt } from './tracks.js';

export function makeWorldCanvas(track) {
  const { def } = track;
  const pal = def.palette;
  const canvas = document.createElement('canvas');
  canvas.width = def.world.w;
  canvas.height = def.world.h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(def.id.length * 977 + 41);
  const W = def.world.w;
  const H = def.world.h;

  // Ground: broad mow stripes plus a soft noise of darker patches so no
  // stretch of the frame is flat empty colour.
  ctx.fillStyle = pal.ground;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = pal.groundAlt;
  for (let y = 0; y < H; y += 120) {
    if ((y / 120) % 2 === 0) ctx.fillRect(0, y, W, 60);
  }
  for (let i = 0; i < 1700; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = range(rng, 4, 30);
    ctx.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Water with a lighter rim, placed clear of the circuit.
  if (def.water) {
    const wtr = def.water;
    ctx.fillStyle = pal.water;
    roundRect(ctx, wtr.x, wtr.y, wtr.w, wtr.h, 60);
    ctx.fill();
    ctx.strokeStyle = pal.waterHi;
    ctx.lineWidth = 6;
    for (let i = 0; i < 14; i++) {
      const y = wtr.y + 30 + rng() * (wtr.h - 60);
      const x = wtr.x + 30 + rng() * (wtr.w - 160);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + range(rng, 40, 110), y);
      ctx.stroke();
    }
    // A couple of boats so the water is not dead space either.
    for (let i = 0; i < 3; i++) {
      const bx = wtr.x + 60 + rng() * (wtr.w - 140);
      const by = wtr.y + 50 + rng() * (wtr.h - 100);
      ctx.fillStyle = '#f5f0e6';
      ctx.beginPath();
      ctx.moveTo(bx - 16, by + 6);
      ctx.lineTo(bx + 16, by + 6);
      ctx.lineTo(bx + 8, by + 13);
      ctx.lineTo(bx - 8, by + 13);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.moveTo(bx, by + 4);
      ctx.lineTo(bx, by - 18);
      ctx.lineTo(bx + 11, by + 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  const samples = track.samples;
  const tracePath = (offset, width, style) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    samples.forEach((sm, i) => {
      const x = sm.x + sm.nx * offset;
      const y = sm.y + sm.ny * offset;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
  };

  // Apron, asphalt, edge lines and a faint centre dash.
  tracePath(0, def.width + 34, pal.apron);
  tracePath(0, def.width + 10, pal.asphaltEdge);
  tracePath(0, def.width, pal.asphalt);
  tracePath(-track.halfW + 4, 4, pal.line);
  tracePath(track.halfW - 4, 4, pal.line);
  ctx.setLineDash([26, 30]);
  tracePath(0, 3, 'rgba(232,228,216,0.35)');
  ctx.setLineDash([]);

  // Kerbs on the corners: alternating blocks hugging both edges wherever
  // the road actually bends.
  for (let i = 0; i < samples.length; i++) {
    const sm = samples[i];
    if (Math.abs(sm.curv) < 0.0016) continue;
    if (i % 2 === 1) continue;
    const next = samples[(i + 2) % samples.length];
    const block = Math.floor(sm.s / 26) % 2 === 0 ? pal.kerbA : pal.kerbB;
    ctx.strokeStyle = block;
    ctx.lineWidth = 11;
    ctx.lineCap = 'butt';
    for (const side of [-1, 1]) {
      const off = side * (track.halfW + 5);
      ctx.beginPath();
      ctx.moveTo(sm.x + sm.nx * off, sm.y + sm.ny * off);
      ctx.lineTo(next.x + next.nx * off, next.y + next.ny * off);
      ctx.stroke();
    }
  }

  // Start/finish: chequered band across the road at s = 0.
  const start = pointAt(track, 0, 0);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(start.heading);
  const sq = 11;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < Math.floor(def.width / sq); c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111318' : '#f5f0e6';
      ctx.fillRect(r * sq - sq, -track.halfW + c * sq, sq, sq);
    }
  }
  ctx.restore();

  drawPitLane(ctx, track, rng);
  drawGrandstands(ctx, track, rng);
  drawBillboards(ctx, track, rng);
  drawScenery(ctx, track, rng);
  drawCornerBoards(ctx, track);
  return canvas;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawPitLane(ctx, track, rng) {
  const { def } = track;
  const pal = def.palette;
  // A pit strip that follows the start straight's own curve, offset to
  // the inside, with pit boxes and a building behind it.
  const off = track.halfW + 50;
  const strip = track.samples.filter((sm) => sm.s > track.length - 400 || sm.s < 240);
  strip.sort((a, b) => ((a.s + 400) % track.length) - ((b.s + 400) % track.length));
  const traceStrip = (style, width, dash) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    strip.forEach((sm, i) => {
      const x = sm.x + sm.nx * off;
      const y = sm.y + sm.ny * off;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  };
  traceStrip('#565b66', 34);
  traceStrip('rgba(245,240,230,0.7)', 2, [14, 12]);
  const mid = pointAt(track, 40, 0);
  const bx = mid.x + mid.sample.nx * (off + 52);
  const by = mid.y + mid.sample.ny * (off + 52);
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(mid.heading);
  ctx.fillStyle = pal.roof;
  ctx.fillRect(-150, -26, 300, 52);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(-150, -26, 300, 8);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = ['#e8452c', '#2456d8', '#1fae6b', '#ffb03a'][i % 4];
    ctx.fillRect(-138 + i * 36, 34, 22, 10);
  }
  if (Math.cos(mid.heading) < 0) ctx.rotate(Math.PI);
  ctx.fillStyle = '#f5f0e6';
  ctx.font = '800 19px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${def.short} PITS`, 0, 7);
  ctx.restore();
  void rng;
}

function drawGrandstands(ctx, track, rng) {
  const pal = track.def.palette;
  // The main stand faces the pits across the start straight; the others
  // sit outside the first hairpin and halfway round the lap.
  const spots = [
    { s: track.length - 430, side: -1 },
    { s: track.corners[0].apexS + 210, side: 0 },
    { s: track.length * 0.55, side: 0 },
  ];
  for (const spot of spots) {
    const p = pointAt(track, spot.s, 0);
    const side = spot.side !== 0 ? spot.side : (p.sample.curv >= 0 ? -1 : 1);
    const off = side * (track.halfW + 96);
    ctx.save();
    ctx.translate(p.x + p.sample.nx * off, p.y + p.sample.ny * off);
    ctx.rotate(p.heading);
    ctx.fillStyle = pal.stand;
    ctx.fillRect(-95, -24, 190, 48);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-95, -24, 190, 7);
    const crowd = ['#f5f0e6', '#ffb03a', '#e8452c', '#7fd4ff', '#ffd23e'];
    for (let i = 0; i < 170; i++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.fillRect(-90 + rng() * 180, -18 + rng() * 36, 3.4, 3.4);
    }
    if (Math.cos(p.heading) < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = '#f5f0e6';
    ctx.font = '800 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(track.def.short, 0, 4);
    ctx.restore();
  }
}

function drawBillboards(ctx, track, rng) {
  const pal = track.def.palette;
  const words = track.def.billboards;
  for (let i = 0; i < words.length; i++) {
    const s = (track.length / words.length) * i + 420;
    const p = pointAt(track, s, 0);
    const side = i % 2 === 0 ? 1 : -1;
    const off = side * (track.halfW + 62);
    ctx.save();
    ctx.translate(p.x + p.sample.nx * off, p.y + p.sample.ny * off);
    ctx.rotate(p.heading + (side > 0 ? 0 : Math.PI));
    ctx.fillStyle = '#14161c';
    ctx.fillRect(-72, -17, 144, 34);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(-72, -17, 144, 34);
    ctx.fillStyle = '#f5f0e6';
    ctx.font = '800 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(words[i], 0, 5);
    ctx.restore();
  }
  void rng;
}

function nearTrack(track, x, y, clearance) {
  const samples = track.samples;
  for (let i = 0; i < samples.length; i += 3) {
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    if (dx * dx + dy * dy < clearance * clearance) return true;
  }
  return false;
}

function drawScenery(ctx, track, rng) {
  const { def } = track;
  const pal = def.palette;
  const W = def.world.w;
  const H = def.world.h;
  const clear = track.halfW + 58;
  const inWater = (x, y) => def.water && x > def.water.x - 10 && x < def.water.x + def.water.w + 10 && y > def.water.y - 10 && y < def.water.y + def.water.h + 10;

  // Parking lots full of tiny spectator cars beside the grandstands.
  for (const s of [track.length - 430, track.corners[0].apexS + 210, track.length * 0.55]) {
    const p = pointAt(track, s + 230, 0);
    const side = p.sample.curv >= 0 ? -1 : 1;
    const off = side * (track.halfW + 110);
    ctx.save();
    ctx.translate(p.x + p.sample.nx * off, p.y + p.sample.ny * off);
    ctx.rotate(p.heading);
    ctx.fillStyle = '#4a4f59';
    ctx.fillRect(-80, -34, 160, 68);
    ctx.strokeStyle = 'rgba(245,240,230,0.5)';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.moveTo(-76, -22 + r * 22);
      ctx.lineTo(76, -22 + r * 22);
      ctx.stroke();
    }
    const carColors = ['#e8452c', '#2456d8', '#f5f0e6', '#ffb03a', '#1fae6b', '#9b5de5'];
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = carColors[Math.floor(rng() * carColors.length)];
      ctx.fillRect(-72 + rng() * 140, -30 + rng() * 56, 9, 5);
    }
    ctx.restore();
  }

  if (def.theme === 'harbor') {
    // City blocks with lit windows on the landward side.
    for (let i = 0; i < 130; i++) {
      const x = 60 + rng() * (W - 160);
      const y = 60 + rng() * (H - 160);
      if (nearTrack(track, x, y, clear + 30) || inWater(x, y)) continue;
      const bw = range(rng, 46, 96);
      const bh = range(rng, 36, 80);
      ctx.fillStyle = ['#5b4a52', '#6b5a4a', '#4a5568', '#715c46'][Math.floor(rng() * 4)];
      ctx.fillRect(x, y, bw, bh);
      ctx.fillStyle = 'rgba(255,214,120,0.85)';
      for (let wy = y + 8; wy < y + bh - 8; wy += 13) {
        for (let wx = x + 7; wx < x + bw - 7; wx += 12) {
          if (rng() < 0.55) ctx.fillRect(wx, wy, 5, 6);
        }
      }
    }
  }
  if (def.theme === 'dune') {
    // Dune ridges: soft arcs scattered over the sand.
    ctx.strokeStyle = 'rgba(122,84,40,0.35)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 60; i++) {
      const x = rng() * W;
      const y = rng() * H;
      if (nearTrack(track, x, y, clear) || inWater(x, y)) continue;
      ctx.beginPath();
      ctx.arc(x, y, range(rng, 26, 70), rng() * 2, rng() * 2 + 1.6);
      ctx.stroke();
    }
  }
  // Spectator banks on the outside of every named corner: a grass bank
  // packed with crowd dots and a corner-name banner, so the infield the
  // camera actually frames is never flat empty ground.
  for (const corner of track.corners) {
    const p = pointAt(track, corner.apexS, 0);
    const side = p.sample.curv >= 0 ? -1 : 1;
    const off = side * (track.halfW + 92);
    ctx.save();
    ctx.translate(p.x + p.sample.nx * off, p.y + p.sample.ny * off);
    ctx.rotate(p.heading);
    ctx.fillStyle = pal.stand;
    ctx.fillRect(-86, -26, 172, 52);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-86, -26, 172, 8);
    const crowd = ['#f5f0e6', '#ffb03a', '#e8452c', '#7fd4ff', '#ffd23e', '#ff7ab8'];
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.fillRect(-82 + rng() * 164, -22 + rng() * 42, 3.4, 3.4);
    }
    ctx.fillStyle = pal.accent;
    ctx.fillRect(-86, 26, 172, 13);
    if (Math.cos(p.heading) < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = '#14161c';
    ctx.font = '900 10.5px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`T${corner.index} · ${corner.name.toUpperCase()}`, 0, 36);
    ctx.restore();
  }

  // Trees (or palms on the coast): layered circles with a trunk dot.
  const treeCount = def.theme === 'forest' ? 430 : 330;
  for (let i = 0; i < treeCount; i++) {
    const x = 30 + rng() * (W - 60);
    const y = 30 + rng() * (H - 60);
    if (nearTrack(track, x, y, clear) || inWater(x, y)) continue;
    const r = range(rng, 10, 24);
    if (def.theme === 'dune') {
      ctx.strokeStyle = '#2e7d4f';
      ctx.lineWidth = 4;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + rng();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5);
        ctx.stroke();
      }
      ctx.fillStyle = '#8a6a44';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(x + 3, y + 4, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = def.theme === 'forest' ? '#1d4a2c' : '#256b45';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = def.theme === 'forest' ? '#2f6b42' : '#35915e';
      ctx.beginPath();
      ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Tyre stacks guarding the outside of each named corner.
  for (const corner of track.corners) {
    const p = pointAt(track, corner.apexS, 0);
    const side = p.sample.curv >= 0 ? -1 : 1;
    for (let k = -2; k <= 2; k++) {
      const q = pointAt(track, corner.apexS + k * 30, 0);
      const x = q.x + q.sample.nx * side * (track.halfW + 26);
      const y = q.y + q.sample.ny * side * (track.halfW + 26);
      ctx.fillStyle = '#14161c';
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.kerbA;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCornerBoards(ctx, track) {
  for (const corner of track.corners) {
    const p = pointAt(track, corner.fromS + 40, 0);
    const side = p.sample.curv >= 0 ? -1 : 1;
    const off = side * (track.halfW + 30);
    ctx.save();
    ctx.translate(p.x + p.sample.nx * off, p.y + p.sample.ny * off);
    ctx.rotate(p.heading);
    ctx.fillStyle = '#f5f0e6';
    ctx.fillRect(-16, -12, 32, 24);
    ctx.strokeStyle = '#14161c';
    ctx.lineWidth = 2;
    ctx.strokeRect(-16, -12, 32, 24);
    if (Math.cos(p.heading) < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = '#14161c';
    ctx.font = '900 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`T${corner.index}`, 0, 5);
    ctx.restore();
  }
}

// ------------------------------------------------------------ dynamic layer

export function makeSkidCanvas(track) {
  const canvas = document.createElement('canvas');
  canvas.width = track.def.world.w;
  canvas.height = track.def.world.h;
  return canvas;
}

export function stampSkid(skidCtx, car) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const lx = -fy;
  const ly = fx;
  skidCtx.fillStyle = 'rgba(18,18,22,0.5)';
  for (const side of [-1, 1]) {
    const wx = car.x - fx * 11 + lx * side * 8;
    const wy = car.y - fy * 11 + ly * side * 8;
    skidCtx.beginPath();
    skidCtx.arc(wx, wy, 3.2, 0, Math.PI * 2);
    skidCtx.fill();
  }
}

export function drawCar(ctx, car, time) {
  const spec = car.spec;
  ctx.save();
  ctx.translate(car.x, car.y);
  // Slipstream wind lines streaming past a car in the tow.
  if (car.slipstream) {
    ctx.save();
    ctx.rotate(car.heading);
    ctx.strokeStyle = 'rgba(46,230,200,0.55)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const wob = Math.sin(time * 18 + i * 1.7 + car.x * 0.05) * 3;
      const yOff = -13 + i * 8.5 + wob * 0.4;
      ctx.beginPath();
      ctx.moveTo(-34 - (i % 2) * 9, yOff);
      ctx.lineTo(-19, yOff);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Chunky arcade proportions so the field reads at thumbnail size.
  ctx.scale(1.16, 1.16);
  // Shadow first, offset down-right.
  ctx.save();
  ctx.translate(4, 5);
  ctx.rotate(car.heading);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.rotate(car.heading + car.slip * 0.55);

  if (car.boosting) {
    const flame = 16 + Math.sin(time * 40 + car.x) * 5;
    const grad = ctx.createLinearGradient(-16, 0, -16 - flame, 0);
    grad.addColorStop(0, 'rgba(255,240,180,0.95)');
    grad.addColorStop(0.5, 'rgba(255,140,40,0.85)');
    grad.addColorStop(1, 'rgba(255,60,20,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-15, -4);
    ctx.lineTo(-16 - flame, 0);
    ctx.lineTo(-15, 4);
    ctx.closePath();
    ctx.fill();
  }

  // Wheels.
  ctx.fillStyle = '#101216';
  const wheelAt = (x, y, steer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steer ? car.steerVis * 0.4 : 0);
    ctx.fillRect(-4.5, -2.6, 9, 5.2);
    ctx.restore();
  };
  if (spec.shape === 'aero') {
    wheelAt(11, -10, true); wheelAt(11, 10, true);
    wheelAt(-11, -11, false); wheelAt(-11, 11, false);
  } else {
    wheelAt(10, -8.5, true); wheelAt(10, 8.5, true);
    wheelAt(-10, -8.5, false); wheelAt(-10, 8.5, false);
  }

  // Body by shape.
  ctx.fillStyle = spec.color;
  if (spec.shape === 'aero') {
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(8, -4.5);
    ctx.lineTo(-6, -5);
    ctx.lineTo(-14, -3);
    ctx.lineTo(-14, 3);
    ctx.lineTo(-6, 5);
    ctx.lineTo(8, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = spec.trim;
    ctx.fillRect(-17, -9, 5, 18);
    ctx.fillRect(14, -8, 4, 16);
    ctx.fillStyle = spec.stripe;
    ctx.fillRect(-8, -1.8, 22, 3.6);
    ctx.fillStyle = '#14161c';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 5.5, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.shape === 'rally') {
    roundRect(ctx, -15, -8.5, 31, 17, 6);
    ctx.fill();
    ctx.fillStyle = spec.stripe;
    ctx.fillRect(-15, -2, 31, 4);
    ctx.fillStyle = '#18222e';
    roundRect(ctx, -6, -6, 13, 12, 3);
    ctx.fill();
    ctx.fillStyle = spec.trim;
    ctx.fillRect(-16, -8, 4, 16);
    ctx.fillStyle = '#f5f0e6';
    ctx.beginPath();
    ctx.arc(8, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#14161c';
    ctx.font = '900 6px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String((car.gridSlot % 8) + 1), 8, 2);
  } else {
    roundRect(ctx, -16, -8, 33, 16, 7);
    ctx.fill();
    ctx.fillStyle = spec.stripe;
    ctx.fillRect(-16, -1.8, 33, 3.6);
    ctx.fillStyle = '#18222e';
    roundRect(ctx, -7, -5.5, 14, 11, 4);
    ctx.fill();
    ctx.fillStyle = spec.trim;
    ctx.fillRect(-17, -7.5, 4, 15);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(15, -6, 2.4, 3.4);
    ctx.fillRect(15, 2.6, 2.4, 3.4);
  }
  ctx.restore();

  // Name tag and player marker stay upright in world space.
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.font = '800 11px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(8,10,16,0.75)';
  const label = car.isPlayer ? 'YOU' : spec.short;
  ctx.strokeText(label, 0, -22);
  ctx.fillStyle = car.isPlayer ? '#ffd23e' : '#f5f0e6';
  ctx.fillText(label, 0, -22);
  if (car.isPlayer) {
    const bob = Math.sin(time * 5) * 2;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.moveTo(-7, -36 + bob);
    ctx.lineTo(7, -36 + bob);
    ctx.lineTo(0, -28 + bob);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawStartGantry(ctx, track, countdown) {
  const p = pointAt(track, 0, 0);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.heading);
  ctx.fillStyle = '#23262e';
  ctx.fillRect(-5, -track.halfW - 14, 10, 12);
  ctx.fillRect(-5, track.halfW + 2, 10, 12);
  ctx.fillRect(-4, -track.halfW - 14, 8, track.halfW * 2 + 28);
  const lit = countdown > 1.6 ? 1 : countdown > 0.8 ? 2 : countdown > 0 ? 3 : 0;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = countdown <= 0 ? '#2ee06b' : i < lit ? '#e8452c' : '#3a3f47';
    ctx.beginPath();
    ctx.arc(0, -22 + i * 22, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export class Particles {
  constructor() {
    this.list = [];
  }
  spawn(kind, x, y, vx, vy, life, size, color) {
    if (this.list.length > 420) this.list.shift();
    this.list.push({ kind, x, y, vx, vy, life, max: life, size, color });
  }
  burst(kind, x, y, count, rng) {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const sp = range(rng, 20, 90);
      const color = kind === 'spark' ? '#ffd23e' : kind === 'dust' ? 'rgba(196,164,110,0.5)' : 'rgba(230,230,235,0.45)';
      this.spawn(kind, x, y, Math.cos(a) * sp, Math.sin(a) * sp, range(rng, 0.3, 0.9), range(rng, 3, 8), color);
    }
  }
  update(dt) {
    for (const p of this.list) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      if (p.kind === 'smoke' || p.kind === 'dust') p.size += dt * 16;
    }
    this.list = this.list.filter((p) => p.life > 0);
  }
  draw(ctx) {
    for (const p of this.list) {
      const alpha = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = alpha * (p.kind === 'spark' ? 1 : 0.55);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
