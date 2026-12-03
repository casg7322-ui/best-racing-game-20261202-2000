// The car roster. The player picks one of three machines that genuinely
// drive differently; the seven rivals draw from the same shapes with their
// own liveries, names and pace. Silhouettes differ so a screenshot can tell
// the field apart at a glance.

export const PLAYER_CARS = [
  {
    id: 'falcon',
    name: 'Falcon GT',
    blurb: 'Balanced coupe. Forgiving, quick everywhere.',
    shape: 'gt',
    color: '#e8452c', stripe: '#f5f0e6', trim: '#23262e',
    topSpeed: 512, accel: 300, brake: 430, grip: 9.6, yaw: 2.55,
    bars: { speed: 0.72, accel: 0.7, grip: 0.74 },
  },
  {
    id: 'viper',
    name: 'Viper Aero',
    blurb: 'Top-speed wing car. Fast, nervous in hairpins.',
    shape: 'aero',
    color: '#2456d8', stripe: '#ffd23e', trim: '#14161c',
    topSpeed: 548, accel: 318, brake: 432, grip: 8.9, yaw: 2.52,
    bars: { speed: 0.92, accel: 0.78, grip: 0.55 },
  },
  {
    id: 'lynx',
    name: 'Lynx Rally',
    blurb: 'Grip monster hatch. Slower, dances through esses.',
    shape: 'rally',
    color: '#1fae6b', stripe: '#101820', trim: '#f5f0e6',
    topSpeed: 488, accel: 292, brake: 452, grip: 11.2, yaw: 2.75,
    bars: { speed: 0.58, accel: 0.66, grip: 0.94 },
  },
];

export const RIVAL_DEFS = [
  { name: 'MARA', full: 'Mara Voss', shape: 'aero', color: '#f2f2f2', stripe: '#e8452c', trim: '#23262e', skill: 0.985, aggression: 0.8 },
  { name: 'KOBO', full: 'Kobo Ade', shape: 'gt', color: '#ffb03a', stripe: '#23262e', trim: '#23262e', skill: 0.962, aggression: 0.65 },
  { name: 'PIA', full: 'Pia Lind', shape: 'rally', color: '#9b5de5', stripe: '#f5f0e6', trim: '#23262e', skill: 0.95, aggression: 0.55 },
  { name: 'REN', full: 'Ren Sato', shape: 'gt', color: '#00b4d8', stripe: '#ffffff', trim: '#123', skill: 0.942, aggression: 0.7 },
  { name: 'ZED', full: 'Zed Marlow', shape: 'aero', color: '#23262e', stripe: '#ff2e88', trim: '#ff2e88', skill: 0.93, aggression: 0.9 },
  { name: 'IVY', full: 'Ivy Chen', shape: 'rally', color: '#ef476f', stripe: '#ffd23e', trim: '#23262e', skill: 0.918, aggression: 0.5 },
  { name: 'OTTO', full: 'Otto Braun', shape: 'gt', color: '#8ac926', stripe: '#23262e', trim: '#f5f0e6', skill: 0.905, aggression: 0.45 },
];

// Build the runtime spec for a rival from its definition: same physics
// fields as a player car, pace scaled by skill so the field spreads out
// but stays beatable.
export function rivalSpec(def) {
  const base = PLAYER_CARS.find((c) => c.shape === def.shape) || PLAYER_CARS[0];
  return {
    id: def.name.toLowerCase(),
    name: def.full,
    short: def.name,
    shape: def.shape,
    color: def.color, stripe: def.stripe, trim: def.trim,
    topSpeed: base.topSpeed * (0.86 + def.skill * 0.1),
    accel: base.accel * (0.86 + def.skill * 0.12),
    brake: base.brake * (0.9 + def.skill * 0.1),
    grip: base.grip,
    yaw: base.yaw,
    skill: def.skill,
    aggression: def.aggression,
  };
}

export function playerSpec(carId) {
  const car = PLAYER_CARS.find((c) => c.id === carId) || PLAYER_CARS[0];
  return { ...car, short: 'YOU', skill: 1, aggression: 0.7 };
}
