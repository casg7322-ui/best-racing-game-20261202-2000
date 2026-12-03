// World rendering. The static circuit (ground, asphalt, kerbs, pit lane,
// grandstands, scenery) is painted once per track into an offscreen canvas;
// each frame blits the camera window and draws skid marks, particles and
// cars on top. Cars get distinct silhouettes per shape so the field reads
// at thumbnail size.
//
// Conditions are painted, not just tinted: the night circuit gets track
// lights with pools of light on the asphalt, glowing brake boards, lit
// harbour windows and a floodlit infield lake; the rain circuit gets
// puddles on the racing surface and standing water on the grass; the
// sunset circuit gets long shadows from every tree, stand and car. Cars
// carry the conditions with them — headlight cones and taillights at
// night (dimmer cones in the rain), spray fans off the rear tyres in the
// wet, and a long boost flame that reads at thumbnail size.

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
    for (let i = 0; i < 34; i++) {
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

  // Infield lake: the middle of the loop is the ground the chase camera
  // frames most, so it gets a real feature — open water with a tree ring
  // (and, at night, light reflections) instead of flat grass.
  drawInfieldLake(ctx, track, rng);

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
  if (def.theme === 'dune') drawFestival(ctx, track, rng);
  drawBillboards(ctx, track, rng);
  drawScenery(ctx, track, rng);
  drawCornerBoards(ctx, track);
  drawBrakeBoards(ctx, track);
  if (def.condition && def.condition.id === 'night') drawTrackLights(ctx, track, rng);
  if (def.condition && def.condition.id === 'rain') drawPuddles(ctx, track, rng);
  if (def.condition && def.condition.id === 'sunset') drawSunsetGlow(ctx, track);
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
    // City blocks with lit windows on the landward side. The night race
    // runs past a harbour town that is awake: darker silhouettes, more
    // windows lit, warm spill on the roofs.
    const night = def.condition && def.condition.id === 'night';
    for (let i = 0; i < 130; i++) {
      const x = 60 + rng() * (W - 160);
      const y = 60 + rng() * (H - 160);
      if (nearTrack(track, x, y, clear + 30) || inWater(x, y)) continue;
      const bw = range(rng, 46, 96);
      const bh = range(rng, 36, 80);
      ctx.fillStyle = night
        ? ['#241d26', '#2b2330', '#1e2633', '#2e2620'][Math.floor(rng() * 4)]
        : ['#5b4a52', '#6b5a4a', '#4a5568', '#715c46'][Math.floor(rng() * 4)];
      ctx.fillRect(x, y, bw, bh);
      if (night) {
        ctx.fillStyle = 'rgba(255,200,110,0.14)';
        ctx.fillRect(x, y, bw, 5);
      }
      ctx.fillStyle = night ? 'rgba(255,214,120,0.95)' : 'rgba(255,214,120,0.85)';
      for (let wy = y + 8; wy < y + bh - 8; wy += 13) {
        for (let wx = x + 7; wx < x + bw - 7; wx += 12) {
          if (rng() < (night ? 0.72 : 0.55)) ctx.fillRect(wx, wy, 5, 6);
        }
      }
      if (night && rng() < 0.4) {
        ctx.fillStyle = '#ffe9a8';
        ctx.beginPath();
        ctx.arc(x + bw / 2, y + 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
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
  const treeCount = def.theme === 'forest' ? 430 : def.theme === 'dune' ? 560 : 330;
  for (let i = 0; i < treeCount; i++) {
    const x = 30 + rng() * (W - 60);
    const y = 30 + rng() * (H - 60);
    if (nearTrack(track, x, y, clear) || inWater(x, y)) continue;
    const r = range(rng, 10, 24);
    if (def.theme === 'dune') {
      // Palm: long sunset shadow, curved trunk, filled fronds.
      ctx.fillStyle = 'rgba(90,40,10,0.35)';
      ctx.beginPath();
      ctx.ellipse(x + r * 1.8, y + r * 0.9, r * 2.1, r * 0.6, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7a5a36';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.8);
      ctx.quadraticCurveTo(x + r * 0.3, y, x + r * 0.15, y - r * 0.5);
      ctx.stroke();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rng() * 0.5;
        ctx.save();
        ctx.translate(x + r * 0.15, y - r * 0.5);
        ctx.rotate(a);
        ctx.fillStyle = k % 2 ? '#2e8d54' : '#37a862';
        ctx.beginPath();
        ctx.ellipse(r * 0.95, 0, r * 1.05, r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#5d4426';
      ctx.beginPath();
      ctx.arc(x + r * 0.15, y - r * 0.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const condId = def.condition ? def.condition.id : '';
      if (condId === 'sunset') {
        // Long golden-hour shadow stretching away from the low sun.
        ctx.fillStyle = 'rgba(90,40,10,0.38)';
        ctx.beginPath();
        ctx.ellipse(x + r * 1.7, y + r * 0.85, r * 1.9, r * 0.62, 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath();
        ctx.arc(x + 3, y + 4, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = condId === 'night' ? '#0f2a1c' : def.theme === 'forest' ? '#1d4a2c' : '#256b45';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = condId === 'night' ? '#1a4530' : def.theme === 'forest' ? '#2f6b42' : '#35915e';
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


// Dune Coast festival ground: striped tents, banner poles and crowd
// clusters packed along every corner's outside and through the infield,
// so the sunset chase frame is festival all the way down, never flat sand.
function drawFestival(ctx, track, rng) {
  const tents = ['#e8452c', '#ffb03a', '#2ee6c8', '#ff7ab8', '#f5f0e6'];
  for (const corner of track.corners) {
    const p = pointAt(track, corner.apexS, 0);
    const side = p.sample.curv >= 0 ? -1 : 1;
    for (let k = -2; k <= 2; k++) {
      const q = pointAt(track, corner.apexS + k * 95, 0);
      const off = side * (track.halfW + 150 + (k % 2) * 46);
      const x = q.x + q.sample.nx * off;
      const y = q.y + q.sample.ny * off;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(q.heading);
      ctx.fillStyle = 'rgba(90,40,10,0.3)';
      ctx.beginPath();
      ctx.ellipse(14, 10, 34, 10, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tents[Math.abs(k + corner.index) % tents.length];
      ctx.beginPath();
      ctx.moveTo(-30, 16);
      ctx.lineTo(0, -22);
      ctx.lineTo(30, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(245,240,230,0.85)';
      ctx.beginPath();
      ctx.moveTo(-10, 16);
      ctx.lineTo(0, -22);
      ctx.lineTo(10, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#14161c';
      ctx.fillRect(-2, -30, 4, 10);
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.moveTo(2, -30);
      ctx.lineTo(16, -25);
      ctx.lineTo(2, -20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  // Trackside festival strip: a tent, banner or crowd bank every short
  // stretch on alternating sides, so any chase frame — not just corner
  // frames — is packed with festival ground.
  for (let sPos = 120; sPos < track.length; sPos += 185) {
    const q = pointAt(track, sPos, 0);
    const side = Math.floor(sPos / 185) % 2 === 0 ? 1 : -1;
    const off = side * (track.halfW + 105);
    const x = q.x + q.sample.nx * off;
    const y = q.y + q.sample.ny * off;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(q.heading);
    const kind = Math.floor(sPos / 185) % 3;
    if (kind === 0) {
      ctx.fillStyle = tents[Math.floor(sPos / 185) % tents.length];
      ctx.beginPath();
      ctx.moveTo(-34, 18);
      ctx.lineTo(0, -24);
      ctx.lineTo(34, 18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(245,240,230,0.85)';
      ctx.beginPath();
      ctx.moveTo(-11, 18);
      ctx.lineTo(0, -24);
      ctx.lineTo(11, 18);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 1) {
      ctx.fillStyle = '#14161c';
      ctx.fillRect(-58, -15, 116, 30);
      ctx.strokeStyle = '#ffd23e';
      ctx.lineWidth = 2;
      ctx.strokeRect(-58, -15, 116, 30);
      ctx.fillStyle = '#f5f0e6';
      ctx.font = '900 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(['SUNSET GP', 'PALM RESORT', 'OASIS FUEL', 'DUNE FEST'][Math.floor(sPos / 185) % 4], 0, 5);
    } else {
      ctx.fillStyle = track.def.palette.stand;
      ctx.fillRect(-62, -18, 124, 36);
      for (let i = 0; i < 110; i++) {
        ctx.fillStyle = tents[Math.floor(rng() * tents.length)];
        ctx.fillRect(-58 + rng() * 116, -14 + rng() * 28, 3.4, 3.4);
      }
    }
    ctx.restore();
  }
  // Sand tufts and rocks so open sand never reads as flat colour.
  for (let i = 0; i < 340; i++) {
    const x = 40 + rng() * (track.def.world.w - 80);
    const y = 40 + rng() * (track.def.world.h - 80);
    if (nearTrack(track, x, y, track.halfW + 26)) continue;
    if (track.def.water && x > track.def.water.x - 10 && x < track.def.water.x + track.def.water.w + 10 && y > track.def.water.y - 10 && y < track.def.water.y + track.def.water.h + 10) continue;
    if (rng() < 0.6) {
      ctx.strokeStyle = 'rgba(120,130,60,0.75)';
      ctx.lineWidth = 2.4;
      for (let b = 0; b < 4; b++) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (b - 1.5) * 5, y - range(rng, 8, 16));
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = 'rgba(140,100,60,0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y, range(rng, 6, 14), range(rng, 4, 8), rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Bunting strings and crowd dots scattered through the infield.
  const { def } = track;
  for (let i = 0; i < 260; i++) {
    const x = 60 + rng() * (def.world.w - 120);
    const y = 60 + rng() * (def.world.h - 120);
    if (nearTrack(track, x, y, track.halfW + 70)) continue;
    if (def.water && x > def.water.x - 10 && x < def.water.x + def.water.w + 10 && y > def.water.y - 10 && y < def.water.y + def.water.h + 10) continue;
    ctx.fillStyle = tents[Math.floor(rng() * tents.length)];
    ctx.fillRect(x, y, 4, 4);
  }
  for (let i = 0; i < 22; i++) {
    const x = 80 + rng() * (def.world.w - 160);
    const y = 80 + rng() * (def.world.h - 160);
    if (nearTrack(track, x, y, track.halfW + 90)) continue;
    ctx.strokeStyle = 'rgba(20,22,28,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 46, y);
    ctx.quadraticCurveTo(x, y + 14, x + 46, y);
    ctx.stroke();
    for (let b = 0; b < 7; b++) {
      ctx.fillStyle = tents[b % tents.length];
      const bx = x - 38 + b * 13;
      const by = y + 4 + Math.sin((b / 6) * Math.PI) * 8;
      ctx.beginPath();
      ctx.moveTo(bx - 5, by);
      ctx.lineTo(bx + 5, by);
      ctx.lineTo(bx, by + 10);
      ctx.closePath();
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

// Brake boards 3-2-1 on the outside of every named corner: the countdown
// every driver reads before the braking zone. At night they glow.
function drawBrakeBoards(ctx, track) {
  const night = track.def.condition && track.def.condition.id === 'night';
  for (const corner of track.corners) {
    const apex = pointAt(track, corner.apexS, 0);
    const side = apex.sample.curv >= 0 ? -1 : 1;
    for (let k = 3; k >= 1; k--) {
      const p = pointAt(track, corner.apexS - (70 + k * 58), 0);
      const off = side * (track.halfW + 30);
      const x = p.x + p.sample.nx * off;
      const y = p.y + p.sample.ny * off;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.heading);
      if (night) {
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
        glow.addColorStop(0, 'rgba(255,233,168,0.5)');
        glow.addColorStop(1, 'rgba(255,233,168,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#23262e';
      ctx.fillRect(-2, 8, 4, 10);
      ctx.fillStyle = '#f5f0e6';
      ctx.fillRect(-12, -13, 24, 24);
      ctx.strokeStyle = '#14161c';
      ctx.lineWidth = 2;
      ctx.strokeRect(-12, -13, 24, 24);
      if (Math.cos(p.heading) < 0) ctx.rotate(Math.PI);
      ctx.fillStyle = '#14161c';
      ctx.font = '900 16px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(k), 0, 6);
      ctx.restore();
    }
  }
}

// Night track lighting: a lamp every stretch of road on both edges, each
// throwing a pool of warm light onto the asphalt so the racing surface
// glows between the dark grass.
function drawTrackLights(ctx, track, rng) {
  const samples = track.samples;
  for (let i = 0; i < samples.length; i += 11) {
    const sm = samples[i];
    for (const side of [-1, 1]) {
      const off = side * (track.halfW + 20);
      const x = sm.x + sm.nx * off;
      const y = sm.y + sm.ny * off;
      const glow = ctx.createRadialGradient(x, y, 2, x, y, 92);
      glow.addColorStop(0, 'rgba(255,226,150,0.52)');
      glow.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 92, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(sm.x + sm.nx * side * track.halfW * 0.55, sm.y + sm.ny * side * track.halfW * 0.55);
      ctx.rotate(sm.heading);
      ctx.fillStyle = 'rgba(255,236,180,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 72, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5f0e6';
      ctx.beginPath();
      ctx.arc(x, y, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  void rng;
}

// Rain standing water: puddles sheeting the asphalt (with a bright sky
// streak in each) and duller pools on the grass.
function drawPuddles(ctx, track, rng) {
  const samples = track.samples;
  for (let i = 0; i < samples.length; i += 7) {
    if (rng() < 0.35) continue;
    const sm = samples[i];
    const lat = (rng() - 0.5) * track.halfW * 1.1;
    const x = sm.x + sm.nx * lat;
    const y = sm.y + sm.ny * lat;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sm.heading);
    ctx.fillStyle = 'rgba(165,212,242,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 0, range(rng, 34, 64), range(rng, 10, 18), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(235,250,255,0.6)';
    ctx.beginPath();
    ctx.ellipse(-4, -2, range(rng, 18, 36), 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const { def } = track;
  for (let i = 0; i < 70; i++) {
    const x = 40 + rng() * (def.world.w - 80);
    const y = 40 + rng() * (def.world.h - 80);
    if (nearTrack(track, x, y, track.halfW + 30)) continue;
    ctx.fillStyle = 'rgba(140,185,220,0.20)';
    ctx.beginPath();
    ctx.ellipse(x, y, range(rng, 18, 44), range(rng, 6, 12), rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Sunset: a low warm wash from the sea side plus a bright sun disc low
// over the water, so the whole circuit reads golden-hour at a glance.
function drawSunsetGlow(ctx, track) {
  const { def } = track;
  const grad = ctx.createLinearGradient(0, 0, def.world.w, def.world.h);
  grad.addColorStop(0, 'rgba(255,150,70,0.24)');
  grad.addColorStop(0.55, 'rgba(255,120,55,0.1)');
  grad.addColorStop(1, 'rgba(140,50,70,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, def.world.w, def.world.h);
  if (def.water) {
    const sx = def.water.x + def.water.w * 0.5;
    const sy = def.water.y + def.water.h * 0.42;
    const sun = ctx.createRadialGradient(sx, sy, 4, sx, sy, 130);
    sun.addColorStop(0, 'rgba(255,190,90,0.85)');
    sun.addColorStop(0.35, 'rgba(255,140,60,0.4)');
    sun.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, sy, 130, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,224,155,0.95)';
    ctx.beginPath();
    ctx.arc(sx, sy, 26, 0, Math.PI * 2);
    ctx.fill();
    // Sun glitter path across the water toward the circuit.
    ctx.strokeStyle = 'rgba(255,190,100,0.55)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 16; i++) {
      const gy = sy - 70 + i * 11;
      const gw = 30 + (i % 4) * 22;
      ctx.beginPath();
      ctx.moveTo(sx - gw / 2, gy);
      ctx.lineTo(sx + gw / 2, gy);
      ctx.stroke();
    }
  }
}

// The infield lake sits at the interior point furthest from the road, so
// it never crowds the circuit. A ring of dense trees and (at night) lamp
// reflections finish it.
function drawInfieldLake(ctx, track, rng) {
  const { def } = track;
  const pal = def.palette;
  const night = def.condition && def.condition.id === 'night';
  let best = null;
  let bestD = 0;
  for (let gx = 200; gx < def.world.w - 200; gx += 70) {
    for (let gy = 200; gy < def.world.h - 200; gy += 70) {
      let minD = Infinity;
      for (let i = 0; i < track.samples.length; i += 3) {
        const dx = track.samples[i].x - gx;
        const dy = track.samples[i].y - gy;
        const d = dx * dx + dy * dy;
        if (d < minD) minD = d;
      }
      if (def.water) {
        const w = def.water;
        if (gx > w.x - 160 && gx < w.x + w.w + 160 && gy > w.y - 160 && gy < w.y + w.h + 160) continue;
      }
      if (minD > bestD) { bestD = minD; best = { x: gx, y: gy }; }
    }
  }
  if (!best || bestD < 240 * 240) return;
  const rx = 150;
  const ry = 96;
  ctx.fillStyle = pal.water;
  ctx.beginPath();
  ctx.ellipse(best.x, best.y, rx, ry, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.waterHi;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(best.x, best.y, rx - 6, ry - 6, 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = night ? 'rgba(255,220,140,0.55)' : 'rgba(245,240,230,0.4)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 10; i++) {
    const y = best.y - ry + 24 + rng() * (ry * 2 - 48);
    const x = best.x - rx + 30 + rng() * (rx * 2 - 110);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + range(rng, 30, 80), y);
    ctx.stroke();
  }
  // Dense tree ring around the shore.
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rng() * 0.2;
    const x = best.x + Math.cos(a) * (rx + range(rng, 16, 44));
    const y = best.y + Math.sin(a) * (ry + range(rng, 14, 38));
    if (nearTrack(track, x, y, track.halfW + 40)) continue;
    const r = range(rng, 11, 22);
    ctx.fillStyle = night ? '#0f2a1c' : def.theme === 'forest' ? '#1d4a2c' : '#256b45';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = night ? '#1a4530' : def.theme === 'forest' ? '#2f6b42' : '#35915e';
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  if (night) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const x = best.x + Math.cos(a) * (rx + 8);
      const y = best.y + Math.sin(a) * (ry + 8);
      const glow = ctx.createRadialGradient(x, y, 2, x, y, 40);
      glow.addColorStop(0, 'rgba(255,220,140,0.45)');
      glow.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------ dynamic layer

export function makeSkidCanvas(track) {
  const canvas = document.createElement('canvas');
  canvas.width = track.def.world.w;
  canvas.height = track.def.world.h;
  return canvas;
}

export function stampSkid(skidCtx, car, wet = false) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const lx = -fy;
  const ly = fx;
  // Wet rubber leaves a paler, washed mark than dry rubber.
  skidCtx.fillStyle = wet ? 'rgba(30,34,44,0.34)' : 'rgba(18,18,22,0.5)';
  for (const side of [-1, 1]) {
    const wx = car.x - fx * 11 + lx * side * 8;
    const wy = car.y - fy * 11 + ly * side * 8;
    skidCtx.beginPath();
    skidCtx.arc(wx, wy, 3.2, 0, Math.PI * 2);
    skidCtx.fill();
  }
}

export function drawCar(ctx, car, time, conditionId = '') {
  const spec = car.spec;
  const night = conditionId === 'night';
  const rain = conditionId === 'rain';
  const sunset = conditionId === 'sunset';
  ctx.save();
  ctx.translate(car.x, car.y);
  // Headlight cones first, under everything else: long bright trapezoids
  // at night, shorter dimmer ones in the rain (lights on, spray lit).
  // Parked podium cars keep their lamps off.
  if ((night || rain) && !car.parked) {
    ctx.save();
    ctx.rotate(car.heading);
    ctx.globalCompositeOperation = 'lighter';
    const reach = night ? 155 : 96;
    const spread = night ? 34 : 24;
    const cone = ctx.createLinearGradient(14, 0, 14 + reach, 0);
    cone.addColorStop(0, night ? 'rgba(255,238,180,0.5)' : 'rgba(255,238,180,0.26)');
    cone.addColorStop(0.55, night ? 'rgba(255,220,140,0.22)' : 'rgba(255,220,140,0.1)');
    cone.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(13, -6);
    ctx.lineTo(14 + reach, -spread);
    ctx.lineTo(14 + reach, spread);
    ctx.lineTo(13, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = night ? 'rgba(255,233,168,0.16)' : 'rgba(255,233,168,0.07)';
    ctx.beginPath();
    ctx.ellipse(14 + reach * 0.62, 0, reach * 0.4, spread * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Rain spray fans off the rear tyres: a translucent rooster tail that
  // grows with speed and billows when the car slides.
  if (rain && car.speed > 130) {
    ctx.save();
    ctx.rotate(car.heading);
    const strength = clamp((car.speed - 130) / 320, 0, 1) * (car.drifting ? 1.5 : 1);
    const fanLen = 52 + strength * 62;
    for (const side of [-1, 1]) {
      const fan = ctx.createLinearGradient(-13, side * 7, -13 - fanLen, side * 7);
      fan.addColorStop(0, `rgba(230,248,255,${0.5 * strength + 0.14})`);
      fan.addColorStop(1, 'rgba(225,243,255,0)');
      ctx.fillStyle = fan;
      ctx.beginPath();
      ctx.moveTo(-13, side * 4);
      ctx.lineTo(-13 - fanLen, side * (8 + strength * 15));
      ctx.lineTo(-13 - fanLen * 0.82, side * 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  // Slipstream wind lines streaming past a car in the tow.
  if (car.slipstream) {
    ctx.save();
    ctx.rotate(car.heading);
    ctx.strokeStyle = 'rgba(46,230,200,0.9)';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const wob = Math.sin(time * 18 + i * 1.7 + car.x * 0.05) * 3;
      const yOff = -19 + i * 7.6 + wob * 0.4;
      ctx.beginPath();
      ctx.moveTo(-78 - (i % 2) * 16, yOff);
      ctx.lineTo(-24, yOff);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Hero-sized arcade proportions: a pack of these fills the chase
  // frame and every car reads at contact-sheet size.
  ctx.scale(1.85, 1.85);
  // Shadow first: a long low-sun shadow at sunset, a soft pool otherwise.
  ctx.save();
  if (sunset) {
    ctx.translate(11, 8);
    ctx.rotate(car.heading + 0.3);
    ctx.fillStyle = 'rgba(70,30,5,0.42)';
    ctx.beginPath();
    ctx.ellipse(4, 0, 28, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.translate(4, 5);
    ctx.rotate(car.heading);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.rotate(car.heading + car.slip * 0.55);

  if (car.boosting) {
    // A long layered nitro flame: orange outer tongue, yellow-white core,
    // exhaust glow. Sized to read across the frame, not just up close.
    const flame = 74 + Math.sin(time * 40 + car.x) * 11;
    const grad = ctx.createLinearGradient(-16, 0, -16 - flame, 0);
    grad.addColorStop(0, 'rgba(255,244,190,0.98)');
    grad.addColorStop(0.35, 'rgba(255,170,50,0.92)');
    grad.addColorStop(0.7, 'rgba(255,100,30,0.55)');
    grad.addColorStop(1, 'rgba(255,60,20,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-15, -7.5);
    ctx.lineTo(-16 - flame, 0);
    ctx.lineTo(-15, 7.5);
    ctx.closePath();
    ctx.fill();
    const core = ctx.createLinearGradient(-16, 0, -16 - flame * 0.55, 0);
    core.addColorStop(0, 'rgba(255,255,240,0.98)');
    core.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(-15, -2.6);
    ctx.lineTo(-16 - flame * 0.55, 0);
    ctx.lineTo(-15, 2.6);
    ctx.closePath();
    ctx.fill();
    const glow = ctx.createRadialGradient(-17, 0, 1, -17, 0, 16);
    glow.addColorStop(0, 'rgba(255,200,90,0.55)');
    glow.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(-17, 0, 16, 0, Math.PI * 2);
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
  // Lamps: bright headlights and glowing taillights whenever the lights
  // are on (night and rain), small markers in daylight.
  if (night || rain) {
    ctx.fillStyle = '#fff6cf';
    ctx.beginPath();
    ctx.arc(16, -4.5, 2.2, 0, Math.PI * 2);
    ctx.arc(16, 4.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,60,50,0.35)';
    ctx.beginPath();
    ctx.arc(-16, -4.5, 4.6, 0, Math.PI * 2);
    ctx.arc(-16, 4.5, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff4038';
    ctx.beginPath();
    ctx.arc(-16, -4.5, 2.1, 0, Math.PI * 2);
    ctx.arc(-16, 4.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Name tag and player marker stay upright in world space.
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.font = '800 13px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(8,10,16,0.75)';
  const label = car.isPlayer ? 'YOU' : spec.short;
  ctx.strokeText(label, 0, -34);
  ctx.fillStyle = car.isPlayer ? '#ffd23e' : '#f5f0e6';
  ctx.fillText(label, 0, -34);
  if (car.isPlayer) {
    const bob = Math.sin(time * 5) * 2;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.moveTo(-8, -52 + bob);
    ctx.lineTo(8, -52 + bob);
    ctx.lineTo(0, -42 + bob);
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
    if (this.list.length > 720) this.list.shift();
    this.list.push({ kind, x, y, vx, vy, life, max: life, size, color });
  }
  burst(kind, x, y, count, rng) {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const sp = range(rng, 20, 90);
      const color = kind === 'spark' ? '#ffd23e' : kind === 'dust' ? 'rgba(196,164,110,0.5)' : kind === 'spray' ? 'rgba(220,240,255,0.6)' : 'rgba(230,230,235,0.45)';
      this.spawn(kind, x, y, Math.cos(a) * sp, Math.sin(a) * sp, range(rng, 0.3, 0.9), range(rng, 3, 8), color);
    }
  }
  // Directed spray off a car's rear tyres: droplets stream backwards and
  // billow outward, denser and wider while the car slides.
  spray(car, amount, rng) {
    const fx = Math.cos(car.heading);
    const fy = Math.sin(car.heading);
    const lx = -fy;
    const ly = fx;
    for (let i = 0; i < amount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = car.x - fx * 13 + lx * side * 7;
      const y = car.y - fy * 13 + ly * side * 7;
      const back = range(rng, 60, 150) + car.speed * 0.18;
      const vx = -fx * back + lx * side * range(rng, 6, 30) - car.vx * 0.08;
      const vy = -fy * back + ly * side * range(rng, 6, 30) - car.vy * 0.08;
      this.spawn('spray', x, y, vx, vy, range(rng, 0.3, 0.65), range(rng, 3, 6), 'rgba(190,225,255,0.6)');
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
      if (p.kind === 'spray') p.size += dt * 13;
    }
    this.list = this.list.filter((p) => p.life > 0);
  }
  draw(ctx) {
    for (const p of this.list) {
      const alpha = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = alpha * (p.kind === 'spark' ? 1 : p.kind === 'spray' ? 0.62 : 0.55);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
