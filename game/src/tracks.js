// The three Copperbay circuits. Each one is a closed loop of control points;
// buildTrack turns them into a sampled centerline with curvature, a racing
// line, corner speed limits, named corners and sector boundaries. All of the
// driving code reads this sampled form, never the raw points.
//
// Every circuit races in its own conditions, and the conditions are real
// systems, not paint: Copperbay runs at NIGHT under floodlights (headlight
// cones, track lights, lit harbour windows), Pinewood runs in RAIN (wet grip
// and braking in the physics, lower corner limits, earlier AI braking, spray
// and puddles), Dune Coast runs at SUNSET (warm light, long shadows). The
// condition rides on the track object so physics, AI, rendering and the HUD
// all read the same truth.

import { clamp } from './rng.js';

export const TRACK_DEFS = [
  {
    id: 'copperbay',
    name: 'Copperbay Circuit',
    short: 'COPPERBAY',
    tagline: 'Night race: harbor hairpin, copper esses, lighthouse sweep',
    laps: 3,
    width: 118,
    world: { w: 2900, h: 2000 },
    theme: 'harbor',
    condition: {
      id: 'night', label: 'NIGHT', detail: 'FLOODLIT',
      chip: '#7fd4ff', grip: 1, brake: 1, lat: 1, topSpeed: 1, wet: false,
    },
    palette: {
      ground: '#14352a', groundAlt: '#1a4233', apron: '#46525e',
      asphalt: '#232833', asphaltEdge: '#141922', line: '#f5eedd',
      kerbA: '#e05244', kerbB: '#fdf6e3', water: '#0d2f44', waterHi: '#2a6b8a',
      accent: '#ffb03a', roof: '#3a2f33', stand: '#1c2f52',
    },
    points: [
      [620, 1620], [1450, 1620], [2100, 1540], [2440, 1290], [2400, 940],
      [2070, 720], [1720, 880], [1400, 660], [1120, 430], [680, 360],
      [400, 620], [560, 940], [360, 1260],
    ],
    corners: [
      { at: 3, name: 'Harbor Hairpin', hint: 'Brake hard, late apex' },
      { at: 6, name: 'Copper Esses', hint: 'Link them, stay off the kerb' },
      { at: 8, name: 'Lighthouse Bend', hint: 'Flat if you trust it' },
      { at: 11, name: 'Dockyard Chicane', hint: 'Slow in, fast out' },
      { at: 12, name: 'Grandstand Curve', hint: 'Carry speed onto the straight' },
    ],
    water: { x: 2280, y: 60, w: 560, h: 700 },
    billboards: ['COPPERBAY GP', 'HARBOR FUEL', 'LIGHTHOUSE ALE', 'COPPER TYRES'],
  },
  {
    id: 'pinewood',
    name: 'Pinewood Loop',
    short: 'PINEWOOD',
    tagline: 'Rain race: wet switchbacks, sawmill hairpin, spray everywhere',
    laps: 3,
    width: 112,
    world: { w: 2700, h: 1950 },
    theme: 'forest',
    condition: {
      id: 'rain', label: 'RAIN', detail: 'WET GRIP',
      chip: '#6ec6ff', grip: 0.82, brake: 0.88, lat: 0.8, topSpeed: 0.97, wet: true,
    },
    palette: {
      ground: '#1e3d2a', groundAlt: '#26503a', apron: '#5d6b60',
      asphalt: '#2c313a', asphaltEdge: '#1d2129', line: '#eef2e8',
      kerbA: '#e05244', kerbB: '#fdf6e3', water: '#2a6b8a', waterHi: '#7fc4e8',
      accent: '#ffd23e', roof: '#43302a', stand: '#2c4630',
    },
    points: [
      [560, 1580], [1350, 1660], [2050, 1520], [2350, 1100], [2050, 760],
      [1500, 900], [1150, 620], [1250, 300], [700, 260], [380, 560],
      [520, 950], [360, 1300],
    ],
    corners: [
      { at: 3, name: 'Sawmill Hairpin', hint: 'Second gear, patient throttle' },
      { at: 5, name: 'Fern Hollow', hint: 'Blind crest, commit early' },
      { at: 6, name: 'Ridge Esses', hint: 'Short-shift and flow' },
      { at: 9, name: 'Timber Yard Turn', hint: 'Watch the inside stump' },
      { at: 11, name: 'Meadow Sweep', hint: 'Open the wheel early' },
    ],
    water: { x: 1050, y: 760, w: 520, h: 330 },
    billboards: ['PINEWOOD GP', 'SAWMILL CO', 'FERN & CO', 'RIDGE TYRES'],
  },
  {
    id: 'dunecoast',
    name: 'Dune Coast GP',
    short: 'DUNE COAST',
    tagline: 'Sunset race: golden sweepers, long shadows, sand traps',
    laps: 3,
    width: 122,
    world: { w: 2950, h: 2000 },
    theme: 'dune',
    condition: {
      id: 'sunset', label: 'SUNSET', detail: 'LONG SHADOWS',
      chip: '#ff9a3c', grip: 1, brake: 1, lat: 1, topSpeed: 1, wet: false,
    },
    palette: {
      ground: '#d9a35c', groundAlt: '#e8b06a', apron: '#b07f45',
      asphalt: '#4a3f3a', asphaltEdge: '#332b28', line: '#fdf3d8',
      kerbA: '#e05244', kerbB: '#fdf6e3', water: '#2a7a9e', waterHi: '#ffab5e',
      accent: '#ff7a3c', roof: '#7a4a36', stand: '#7a3b4f',
    },
    points: [
      [620, 1650], [1550, 1600], [2300, 1660], [2620, 1300], [2400, 900],
      [2620, 520], [2050, 300], [1400, 480], [900, 260], [420, 520],
      [560, 950], [420, 1350],
    ],
    corners: [
      { at: 3, name: 'Oasis Bend', hint: 'Sand on the exit, keep it tidy' },
      { at: 5, name: 'Mirage Chicane', hint: 'Flick left, trust the grip' },
      { at: 7, name: 'Dune Crest', hint: 'Light over the top' },
      { at: 9, name: 'Palm Hairpin', hint: 'Trail-brake to the apex' },
      { at: 11, name: 'Sunset Sweep', hint: 'Full throttle to the line' },
    ],
    water: { x: 60, y: 60, w: 700, h: 520 },
    billboards: ['DUNE COAST GP', 'OASIS FUEL', 'PALM RESORT', 'MIRAGE TYRES'],
  },
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the closed spline at roughly even spacing, then derive tangents,
// normals, curvature, the racing-line offset and a speed limit per sample.
export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(8, Math.round(segLen / 14));
    for (let k = 0; k < steps; k++) {
      const [x, y] = catmullRom(p0, p1, p2, p3, k / steps);
      raw.push({ x, y, seg: i });
    }
  }
  const m = raw.length;
  const samples = [];
  let total = 0;
  for (let i = 0; i < m; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % m];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    samples.push({ x: a.x, y: a.y, seg: a.seg, s: total });
  }
  // Re-base s so s = 0 sits mid-way along the opening straight (between
  // control points 0 and 1), putting the start line and the grid on a
  // proper straight instead of a corner exit.
  const length = total;
  for (const sm of samples) sm.s = (sm.s - samples[0].s + length) % length;
  samples.sort((p, q) => p.s - q.s);
  const midX = (pts[0][0] + pts[1][0]) / 2;
  const midY = (pts[0][1] + pts[1][1]) / 2;
  let startIdx = 0;
  let startD = Infinity;
  samples.forEach((sm, i) => {
    const d = (sm.x - midX) ** 2 + (sm.y - midY) ** 2;
    if (d < startD) { startD = d; startIdx = i; }
  });
  const startS = samples[startIdx].s;
  for (const sm of samples) sm.s = (sm.s - startS + length) % length;
  samples.sort((p, q) => p.s - q.s);
  const count = samples.length;
  for (let i = 0; i < count; i++) {
    const prev = samples[(i - 1 + count) % count];
    const next = samples[(i + 1) % count];
    const sm = samples[i];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    sm.tx = tx; sm.ty = ty;
    sm.nx = -ty; sm.ny = tx;
    sm.heading = Math.atan2(ty, tx);
  }
  // Curvature from heading change over a short window.
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 4 + count) % count];
    const b = samples[(i + 4) % count];
    let dh = b.heading - a.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const ds = Math.max(1, (b.s - a.s + length) % length);
    samples[i].curv = dh / ds;
  }
  const halfW = def.width / 2;
  // Racing line: lean toward the inside of the bend that is coming up.
  const rawOffset = samples.map((sm, i) => {
    let ahead = 0;
    let wsum = 0;
    for (let k = 0; k < 16; k++) {
      const w = 1 - k / 20;
      ahead += samples[(i + k) % count].curv * w;
      wsum += w;
    }
    ahead /= wsum;
    return clamp(-ahead * 5200, -halfW * 0.62, halfW * 0.62);
  });
  for (let i = 0; i < count; i++) {
    let acc = 0;
    let wsum = 0;
    for (let k = -10; k <= 10; k++) {
      const w = 1 - Math.abs(k) / 14;
      acc += rawOffset[(i + k + count) % count] * w;
      wsum += w;
    }
    samples[i].lineOffset = acc / wsum;
  }
  // Corner speed limit from curvature, then a backward braking pass so a
  // driver who follows the limit can always slow down in time. In the rain
  // the lateral budget and the braking budget both shrink, so every limit
  // drops and the braking pass reaches further back: wet corners are
  // genuinely slower and every driver (AI and autopilot alike) brakes
  // earlier for them.
  const cond = def.condition || { lat: 1, brake: 1, grip: 1, topSpeed: 1, wet: false };
  const LAT = 330 * cond.lat;
  for (const sm of samples) {
    const c = Math.abs(sm.curv);
    sm.limit = c < 0.0004 ? 9999 : clamp(Math.sqrt(LAT / c), 105, 9999);
  }
  const brakeDecel = 300 * cond.brake;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = count - 1; i >= 0; i--) {
      const cur = samples[i];
      const nxt = samples[(i + 1) % count];
      const ds = (nxt.s - cur.s + length) % length || 8;
      const reachable = Math.sqrt(nxt.limit * nxt.limit + 2 * brakeDecel * ds);
      if (reachable < cur.limit) cur.limit = reachable;
    }
  }
  // Named corners: anchor each to the sample nearest its control point.
  const corners = def.corners.map((c, idx) => {
    const [cx, cy] = def.points[c.at % def.points.length];
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const d = (samples[i].x - cx) ** 2 + (samples[i].y - cy) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    const apexS = samples[best].s;
    return {
      index: idx + 1,
      name: c.name,
      hint: c.hint,
      apexS,
      fromS: (apexS - 260 + length) % length,
      toS: (apexS + 200) % length,
      sample: best,
    };
  });
  return {
    def,
    samples,
    length,
    halfW,
    corners,
    sectorS: [length / 3, (length * 2) / 3],
    condition: cond,
    wet: !!cond.wet,
  };
}

// Position on the centerline at arc distance s (wraps), with an optional
// lateral offset along the normal.
export function pointAt(track, s, lateral = 0) {
  const len = track.length;
  const wrapped = ((s % len) + len) % len;
  const samples = track.samples;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= wrapped) lo = mid;
    else hi = mid - 1;
  }
  const a = samples[lo];
  const b = samples[(lo + 1) % samples.length];
  const span = (b.s - a.s + len) % len || 1;
  const t = ((wrapped - a.s + len) % len) / span;
  const x = a.x + (b.x - a.x) * t + a.nx * lateral;
  const y = a.y + (b.y - a.y) * t + a.ny * lateral;
  return { x, y, heading: a.heading, index: lo, sample: a };
}

// Nearest centerline sample to a world point, searching a window around a
// hint index first (cars move smoothly, so the window almost always hits).
export function nearestSample(track, x, y, hint = 0) {
  const samples = track.samples;
  const count = samples.length;
  let best = hint % count;
  let bestD = Infinity;
  const WINDOW = 90;
  for (let k = -WINDOW; k <= WINDOW; k++) {
    const i = (hint + k + count * 2) % count;
    const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (bestD > 320 * 320) {
    for (let i = 0; i < count; i++) {
      const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  const sm = samples[best];
  const lateral = (x - sm.x) * sm.nx + (y - sm.y) * sm.ny;
  const along = (x - sm.x) * sm.tx + (y - sm.y) * sm.ty;
  return { index: best, sample: sm, lateral, s: (sm.s + along + track.length) % track.length };
}
