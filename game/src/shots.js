// shots.js — deterministic game states for the screenshots (?shot=...).
// Each preset puts the cars, the lap counter and the HUD into a real,
// playable state and lets the normal update loop run from there, so the
// screenshots are genuine renders of the game, not mock-ups.
//
//   ?shot=start   the grid at the start line, countdown on "3" (the cover)
//   ?shot=race    lap 2, flat out on the main straight, field bunched up
//   ?shot=drift   the player drifting through the hairpin, smoke and skids
//   ?shot=finish  the results screen after a win on the final lap

import { placeOnTrack } from './car.js';
import { sampleIndexAtDistance } from './track.js';
import { TOTAL_LAPS } from './game.js';

function syncShotCar(car, track, lap, progress, speed) {
  placeOnTrack(car, track, progress, 0, speed);
  car.lap = lap;
  car.gridBack = 0;
  car.distanceTravelled = lap * track.length + progress;
  car.raceDistance = car.distanceTravelled;
  car.totalProgress = car.raceDistance;
  car.lastProgress = car.progress;
  car.crossedLine = true;
  car.lapStartTime = 0;
  car.bestLapTime = 92.4 + car.index * 1.7;
}

export function applyShot(game, shot) {
  const track = game.track;
  const L = track.length;
  if (shot === 'start') {
    // Countdown, cars on the grid, the checkered line right in front.
    game.phase = 'countdown';
    game.countdownLeft = 3;
    game.countdownTimer = 0.4;
    game.cars.forEach((car) => { car.lapStartTime = null; });
    return true;
  }
  if (shot === 'race') {
    game.phase = 'racing';
    game.autodrive = true; // keep the field at racing speed for the shot
    game.raceTime = 118.632;
    const spots = [0.34, 0.335, 0.345, 0.33];
    const laterals = [0, -52, 48, -20];
    const speeds = [470, 452, 448, 430];
    game.cars.forEach((car, i) => {
      syncShotCar(car, track, 1, L * spots[i], speeds[i]);
      // Lateral offset from the racing line, so the field looks bunched up.
      const idx = sampleIndexAtDistance(track.cum, track.count, car.progress);
      car.x += track.normal[idx * 2] * laterals[i];
      car.y += track.normal[idx * 2 + 1] * laterals[i];
    });
    game.cars[0].lapStartTime = 118.632 - 61.2;
    return true;
  }
  if (shot === 'drift') {
    game.phase = 'racing';
    game.raceTime = 203.417;
    const player = game.cars[0];
    // Hairpin at ~62% of the lap: arrive sideways, handbrake on, on the
    // inside of the corner so the slide stays on the asphalt for the shot.
    syncShotCar(player, track, 1, L * 0.615, 460);
    player.lateralSpeed = 150;
    player.drifting = true;
    player.heading += 0.35;
    player.vx = Math.cos(player.heading) * 460 - Math.sin(player.heading) * 150;
    player.vy = Math.sin(player.heading) * 460 + Math.cos(player.heading) * 150;
    const didx = sampleIndexAtDistance(track.cum, track.count, player.progress);
    player.x -= track.normal[didx * 2] * 30;
    player.y -= track.normal[didx * 2 + 1] * 30;
    // Two rivals right behind, one more ahead into the corner.
    syncShotCar(game.cars[1], track, 1, L * 0.606, 285);
    syncShotCar(game.cars[2], track, 1, L * 0.612, 295);
    syncShotCar(game.cars[3], track, 1, L * 0.621, 305);
    // Pre-seed a trail of skid marks and smoke behind the player.
    for (let k = 0; k < 26; k++) {
      const back = 12 + k * 9;
      const px = player.x - Math.cos(player.heading) * back - Math.sin(player.heading) * 8;
      const py = player.y - Math.sin(player.heading) * back + Math.cos(player.heading) * 8;
      game.skidMarks.push({ x1: px, y1: py, x2: px + 6, y2: py + 6, alpha: 0.5, car: 0, leftX: px, leftY: py, rightX: px, rightY: py });
      if (k % 3 === 0) {
        game.particles.push({
          kind: 'smoke', x: px, y: py,
          vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
          size: 12 + k * 0.6, grow: 20, life: 0.9, maxLife: 0.9,
        });
      }
    }
    return true;
  }
  if (shot === 'finish') {
    game.phase = 'finished';
    game.resultsShown = true;
    game.raceTime = 284.913;
    const player = game.cars[0];
    syncShotCar(player, track, TOTAL_LAPS, 240, 120);
    player.finished = true;
    player.finishTime = 284.913;
    player.bestLapTime = 91.205;
    player.lastLapTime = 91.205;
    syncShotCar(game.cars[1], track, TOTAL_LAPS, 180, 110);
    game.cars[1].finished = true;
    game.cars[1].finishTime = 286.402;
    syncShotCar(game.cars[2], track, TOTAL_LAPS, 120, 100);
    game.cars[2].finished = true;
    game.cars[2].finishTime = 288.917;
    syncShotCar(game.cars[3], track, 2, L * 0.985, 240);
    game.cars[3].lap = 2;
    game.cars[3].bestLapTime = 94.8;
    return true;
  }
  return false;
}
