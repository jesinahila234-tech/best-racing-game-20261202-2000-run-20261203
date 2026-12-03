// car.js — arcade car physics and the AI drivers.
// One shared physics step for the player and the AI cars; each car carries
// its own handling character (top speed, acceleration, grip, steering).

import { lateralOffset, maxCurvatureAhead, pointAtDistance } from './track.js';

export const PX_PER_KMH = 0.36; // display conversion: px/s -> km/h on the HUD

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function angleDifference(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// The four entries on the grid. The player picks one of the three colours;
// the AI take the rest, each with a different driving character.
export const CAR_DEFS = [
  { id: 'comet', name: 'Comet S', driver: 'YOU', color: '#ffcf3d', dark: '#c78d00', topSpeed: 560, accel: 400, grip: 7.2, turn: 2.4, ai: null },
  { id: 'astra', name: 'Astra GT', driver: 'MIRA', color: '#e5484d', dark: '#8f1d20', topSpeed: 590, accel: 380, grip: 6.4, turn: 2.2, ai: { skill: 0.97, line: -46, aggression: 0.9 } },
  { id: 'zephyr', name: 'Zephyr R', driver: 'KAI', color: '#2fbf71', dark: '#166b3c', topSpeed: 540, accel: 430, grip: 8.6, turn: 2.6, ai: { skill: 0.94, line: 52, aggression: 0.7 } },
  { id: 'boulder', name: 'Boulder X', driver: 'OTTO', color: '#3d8bff', dark: '#17457f', topSpeed: 575, accel: 350, grip: 7.8, turn: 2.1, ai: { skill: 0.99, line: 0, aggression: 0.8 } },
];

export function makeCar(def, index) {
  return {
    def,
    index,
    x: 0, y: 0, heading: 0,
    vx: 0, vy: 0,
    speed: 0,           // forward speed along the heading, px/s
    lateralSpeed: 0,    // sideways slide, px/s (drifting shows when this is big)
    progress: 0,        // distance along the lap
    lap: 0,
    totalProgress: 0,   // race distance from the start line, for positions
    gridBack: 0,        // metres behind the line on the grid
    distanceTravelled: 0,
    raceDistance: 0,    // distanceTravelled - gridBack; 0 = the start line
    lastProgress: 0,    // progress on the previous frame (for delta tracking)
    crossedLine: false, // has the car crossed the line to start lap 1?
    lapStartTime: 0,
    lastLapTime: null,
    bestLapTime: null,
    finishTime: null,
    finished: false,
    offTrack: false,
    drifting: false,
    scraping: false,
    smokeTimer: 0,
    steerVisual: 0,     // smoothed steering for the drawn front wheels
    // Every car carries AI parameters (its own racing line and skill); the
    // player car only uses them in autodrive (?autodrive=1) test mode.
    ai: { skill: 0.98, line: 0, aggression: 0.8, ...(def.ai || {}), targetSpeed: 0, wobble: Math.random() * Math.PI * 2 },
  };
}

// Place a car on the starting grid, behind the start/finish line.
export function placeOnGrid(car, track, slot) {
  const back = 60 + slot * 62;
  const lateral = slot % 2 === 0 ? -58 : 58;
  const pt = pointAtDistance(track, track.length - back);
  const nx = track.normal[pt.index * 2];
  const ny = track.normal[pt.index * 2 + 1];
  car.x = pt.x + nx * lateral;
  car.y = pt.y + ny * lateral;
  car.heading = pt.heading;
  car.vx = 0; car.vy = 0;
  car.speed = 0; car.lateralSpeed = 0;
  car.progress = track.length - back;
  car.gridBack = back;
  car.distanceTravelled = 0;
  car.raceDistance = -back;
  car.totalProgress = -back;
  car.lastProgress = car.progress;
  car.crossedLine = false;
  car.lap = 0;
  car.totalProgress = car.progress;
  car.lapStartTime = 0;
  car.lastLapTime = null;
  car.bestLapTime = null;
  car.finishTime = null;
  car.finished = false;
}

// Place a car anywhere on the track (used by the screenshot presets).
export function placeOnTrack(car, track, progress, lateral, speed) {
  const pt = pointAtDistance(track, progress);
  const nx = track.normal[pt.index * 2];
  const ny = track.normal[pt.index * 2 + 1];
  car.x = pt.x + nx * lateral;
  car.y = pt.y + ny * lateral;
  car.heading = pt.heading;
  const fx = Math.cos(pt.heading);
  const fy = Math.sin(pt.heading);
  car.vx = fx * speed;
  car.vy = fy * speed;
  car.speed = speed;
  car.lateralSpeed = 0;
  car.progress = ((progress % track.length) + track.length) % track.length;
  car.totalProgress = car.progress;
}

// --- AI -------------------------------------------------------------------

// The AI steers at a point ahead on its own racing line, brakes early for
// corners it can see coming, and eases off when it is well ahead (so the
// field stays close) or pushes a little when it has fallen behind.
export function aiControlInput(car, track, playerTotalProgress, dt) {
  const ai = car.ai;
  const lookAhead = 130 + car.speed * 0.55;
  const target = pointAtDistance(track, car.progress + lookAhead);
  const nx = track.normal[target.index * 2];
  const ny = track.normal[target.index * 2 + 1];
  const tx = target.x + nx * ai.line;
  const ty = target.y + ny * ai.line;
  const targetAngle = Math.atan2(ty - car.y, tx - car.x);
  const steer = clamp(angleDifference(targetAngle, car.heading) * 2.4, -1, 1);

  // Brake early: the sharper the corner ahead, the lower the target speed.
  const corner = maxCurvatureAhead(track, car.progress, 320);
  const cornerFactor = clamp(1 - corner * 420, 0.42, 1);
  let targetSpeed = car.def.topSpeed * cornerFactor * ai.skill;
  const gap = playerTotalProgress - car.totalProgress;
  if (gap > 500) targetSpeed *= 1.06;        // rubber-band: chase the leader
  else if (gap < -600) targetSpeed *= 0.96;  // ease off when comfortably ahead
  ai.targetSpeed = targetSpeed;

  let throttle = 0;
  let brake = false;
  if (car.speed < targetSpeed) throttle = 1;
  else if (car.speed > targetSpeed * 1.08) brake = true;
  // Occasionally lift slightly mid-corner so the AI does not look robotic.
  ai.wobble += dt * 0.7;
  if (Math.sin(ai.wobble) > 0.92 && corner > 0.0009) throttle *= 0.55;
  return { throttle, brake, steer, handbrake: false };
}

// --- shared physics -------------------------------------------------------

export function stepCarPhysics(car, input, track, dt) {
  const def = car.def;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  // Decompose velocity into forward / lateral parts relative to the heading.
  let forward = car.vx * fx + car.vy * fy;
  let lateral = -car.vx * fy + car.vy * fx;

  // Engine and brakes.
  if (input.throttle > 0) forward += def.accel * input.throttle * dt;
  if (input.brake) {
    if (forward > 40) forward -= 640 * dt;
    else forward -= 210 * dt; // reverse
  }
  forward = clamp(forward, -170, def.topSpeed * 1.04);

  // Steering: less authority at very low speed, a little less at top speed.
  const speedFactor = clamp(Math.abs(forward) / 130, 0, 1) * (1 - Math.abs(forward) / def.topSpeed * 0.45);
  const steerRate = def.turn * speedFactor * (forward < 0 ? -1 : 1);
  car.heading += input.steer * steerRate * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, dt * 10);

  // Grip pulls the velocity back toward the heading; the handbrake lets the
  // tail step out, which is what a drift is.
  const gripRate = input.handbrake ? 1.4 : def.grip;
  lateral *= Math.exp(-gripRate * dt);
  if (input.handbrake && Math.abs(forward) > 170) lateral -= input.steer * 260 * dt;

  // Drag and rolling resistance.
  forward *= Math.exp(-0.12 * dt);
  if (input.throttle <= 0 && !input.brake) forward *= Math.exp(-0.35 * dt);

  // Recompose the velocity vector.
  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  car.vx = nfx * forward - nfy * lateral;
  car.vy = nfy * forward + nfx * lateral;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = forward;
  car.lateralSpeed = lateral;

  // Track position, off-track drag and the outer barrier.
  const near = lateralOffset(track, car.x, car.y);
  const dist = Math.abs(near.offset);
  car.offTrack = dist > track.halfWidth + 6;
  car.scraping = false;
  if (car.offTrack) {
    car.vx *= Math.exp(-1.5 * dt);
    car.vy *= Math.exp(-1.5 * dt);
    car.speed *= Math.exp(-1.5 * dt);
  }
  if (dist > track.halfWidth + 105) {
    // Soft barrier: push the car back onto the grass and scrub speed.
    const push = dist - (track.halfWidth + 105);
    const nx = track.normal[near.index * 2];
    const ny = track.normal[near.index * 2 + 1];
    const side = near.offset > 0 ? 1 : -1;
    car.x -= nx * side * push;
    car.y -= ny * side * push;
    car.vx *= 0.62; car.vy *= 0.62;
    car.scraping = true;
  }
  car.progress = track.cum[near.index];

  // Drifting: fast, sliding sideways, on the asphalt.
  car.drifting = !car.offTrack && Math.abs(lateral) > 85 && Math.abs(forward) > 190;
  car.smokeTimer -= dt;
  return car.drifting;
}

// Simple circle push-apart between two cars so the field cannot overlap.
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 44;
  if (d > 0.01 && d < min) {
    const push = (min - d) / 2;
    const ux = dx / d;
    const uy = dy / d;
    a.x -= ux * push; a.y -= uy * push;
    b.x += ux * push; b.y += uy * push;
    const avgVx = (a.vx + b.vx) / 2;
    const avgVy = (a.vy + b.vy) / 2;
    a.vx = avgVx * 0.94; a.vy = avgVy * 0.94;
    b.vx = avgVx * 0.94; b.vy = avgVy * 0.94;
  }
}
