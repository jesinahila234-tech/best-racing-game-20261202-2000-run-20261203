// game.js — the race itself: phases (menu, countdown, racing, finished),
// lap counting, positions, race timing and the per-frame update that ties
// the cars, the track and the input together.

import { buildTrack } from './track.js';
import { aiControlInput, makeCar, placeOnGrid, separateCars, stepCarPhysics, CAR_DEFS, PX_PER_KMH } from './car.js';

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3;

export function createGame() {
  const track = buildTrack();
  const game = {
    track,
    cars: [],
    playerIndex: 0,
    playerColorChoice: 0, // 0 = yellow Comet, 1 = red, 2 = green (menu pick)
    phase: 'menu', // menu | countdown | racing | finished
    countdownLeft: COUNTDOWN_SECONDS,
    countdownTimer: 0,
    raceTime: 0,
    finishTimer: 0, // counts down after the player finishes, then results
    resultsShown: false,
    message: null, // { text, sub, until } centre-screen flash message
    messageTimer: 0,
    lapFlash: 0, // timer for the "LAP 2" banner
    particles: [],
    skidMarks: [],
    camera: { x: 0, y: 0, zoom: 0.62 },
    shake: 0,
    autodrive: false, // ?autodrive=1: the player car drives itself (testing)
    lastLapFlashShown: 0,
  };
  resetRace(game);
  return game;
}

// Build the grid: the player's chosen car plus the three AI rivals.
export function resetRace(game) {
  const track = game.track;
  const playerDef = CAR_DEFS[game.playerColorChoice];
  const rivals = CAR_DEFS.filter((d) => d !== playerDef);
  const defs = [playerDef, ...rivals];
  game.cars = defs.map((d, i) => makeCar(d, i));
  game.playerIndex = 0;
  game.cars.forEach((car, i) => {
    placeOnGrid(car, track, i);
    car.lapStartTime = null;
  });
  game.phase = 'menu';
  game.countdownLeft = COUNTDOWN_SECONDS;
  game.countdownTimer = 0;
  game.raceTime = 0;
  game.finishTimer = 0;
  game.resultsShown = false;
  game.message = null;
  game.messageTimer = 0;
  game.particles = [];
  game.skidMarks = [];
  game.shake = 0;
  game.lastLapFlashShown = 0;
  centreCameraOnPlayer(game, true);
}

export function playerCar(game) { return game.cars[game.playerIndex]; }

export function startCountdown(game) {
  game.phase = 'countdown';
  game.countdownLeft = COUNTDOWN_SECONDS;
  game.countdownTimer = 0;
  game.raceTime = 0;
  game.cars.forEach((car) => { car.lapStartTime = null; });
}

export function racePositions(game) {
  return [...game.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
}

export function playerPosition(game) {
  return racePositions(game).indexOf(playerCar(game)) + 1;
}

export function speedKmh(car) {
  return Math.max(0, Math.round(Math.abs(car.speed) * PX_PER_KMH));
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function showMessage(game, text, sub, seconds) {
  game.message = { text, sub: sub || '', until: seconds };
  game.messageTimer = seconds;
}

function centreCameraOnPlayer(game, snap) {
  const p = playerCar(game);
  const targetZoom = 0.62 - Math.min(0.1, Math.abs(p.speed) / 6000);
  if (snap) {
    game.camera.x = p.x;
    game.camera.y = p.y;
    game.camera.zoom = targetZoom;
    return;
  }
  game.camera.x += (p.x - game.camera.x) * 0.12;
  game.camera.y += (p.y - game.camera.y) * 0.12;
  game.camera.zoom += (targetZoom - game.camera.zoom) * 0.05;
}

// One simulation step. Returns nothing; the renderer reads game state.
export function updateGame(game, input, audio, dt) {
  dt = Math.min(dt, 0.05);
  const player = playerCar(game);

  // --- menu ---------------------------------------------------------------
  if (game.phase === 'menu') {
    if (input.mutePressed) { audio.toggleMute(); input.mutePressed = false; }
    const click = input.takeClick();
    if (click) handleMenuClick(game, click);
    if (input.startPressed) {
      input.startPressed = false;
      audio.ensure();
      startCountdown(game);
      audio.beep(3);
    }
    // Idle camera drift: slowly orbit the start line so the menu feels alive.
    const t = performance.now() / 1000;
    const pt = game.track.points[0];
    game.camera.x = pt[0] + Math.cos(t * 0.12) * 260;
    game.camera.y = pt[1] + Math.sin(t * 0.12) * 260;
    game.camera.zoom = 0.5;
    return;
  }

  // --- countdown ------------------------------------------------------------
  if (game.phase === 'countdown') {
    game.countdownTimer += dt;
    const left = COUNTDOWN_SECONDS - Math.floor(game.countdownTimer);
    if (left !== game.countdownLeft) {
      game.countdownLeft = left;
      audio.beep(left);
    }
    centreCameraOnPlayer(game, false);
    if (game.countdownTimer >= COUNTDOWN_SECONDS) {
      game.phase = 'racing';
      game.raceTime = 0;
      game.cars.forEach((car) => { car.lapStartTime = null; });
      showMessage(game, 'GO!', '', 0.9);
      audio.beep(0);
    }
    if (input.restartPressed) { input.restartPressed = false; resetRace(game); }
    return;
  }

  // --- racing / finished ----------------------------------------------------
  game.raceTime += dt;
  const racing = game.phase === 'racing';

  game.cars.forEach((car) => {
    if (car.finished) return;
    let ctrl;
    if (car.index === game.playerIndex && !game.autodrive && racing) {
      ctrl = input.driveInput();
    } else if (car.index === game.playerIndex && game.autodrive) {
      ctrl = aiControlInput(car, game.track, car.totalProgress, dt);
    } else if (racing) {
      ctrl = aiControlInput(car, game.track, player.totalProgress, dt);
    } else {
      // After the player finishes, the field cruises home gently.
      ctrl = aiControlInput(car, game.track, player.totalProgress, dt);
      ctrl.throttle *= 0.4;
    }
    const wasDrifting = car.drifting;
    stepCarPhysics(car, ctrl, game.track, dt);
    if (car.drifting && car.smokeTimer <= 0) {
      car.smokeTimer = 0.05;
      spawnSmoke(game, car);
      addSkidMark(game, car);
    }
    if (car.scraping && car.smokeTimer <= 0) {
      car.smokeTimer = 0.08;
      spawnSparks(game, car);
    }
    if (car.drifting && !wasDrifting && car.index === game.playerIndex) {
      showMessage(game, 'DRIFT!', '', 0.7);
    }
    // Race distance: ground covered since the grid, measured from the line,
    // so positions and lap times are exact even across the start line.
    let delta = car.progress - car.lastProgress;
    if (delta < -game.track.length * 0.5) delta += game.track.length;
    else if (delta > game.track.length * 0.5) delta -= game.track.length;
    car.lastProgress = car.progress;
    car.distanceTravelled += delta;
    car.raceDistance = car.distanceTravelled - car.gridBack;
    car.totalProgress = car.raceDistance;
    if (!car.crossedLine && car.raceDistance >= 0) {
      car.crossedLine = true;
      car.lapStartTime = game.raceTime;
    }
    // Lap counting: a lap is one full track length past the line.
    if (car.crossedLine && car.raceDistance >= (car.lap + 1) * game.track.length) {
      const lapTime = game.raceTime - car.lapStartTime;
      car.lastLapTime = lapTime;
      if (car.bestLapTime === null || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
      car.lapStartTime = game.raceTime;
      car.lap += 1;
      if (car.index === game.playerIndex) {
        if (car.lap >= TOTAL_LAPS) {
          car.finished = true;
          car.finishTime = game.raceTime;
          game.phase = 'finished';
          game.finishTimer = 2.2;
          showMessage(game, 'FINISH!', `Total ${formatTime(game.raceTime)}`, 2.2);
        } else {
          game.lapFlash = 1.4;
          showMessage(game, `LAP ${car.lap + 1}`, '', 1.2);
        }
      } else if (car.lap >= TOTAL_LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = game.raceTime;
      }
    }
  });

  // Car-to-car contact.
  for (let i = 0; i < game.cars.length; i++) {
    for (let j = i + 1; j < game.cars.length; j++) separateCars(game.cars[i], game.cars[j]);
  }

  // Particles and skid marks age.
  game.particles = game.particles.filter((p) => {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.size += p.grow * dt;
    return p.life > 0;
  });
  if (game.skidMarks.length > 500) game.skidMarks.splice(0, game.skidMarks.length - 500);

  // Camera follows the player; off-track rumble shakes it.
  centreCameraOnPlayer(game, false);
  game.shake = player.offTrack && Math.abs(player.speed) > 60 ? 5 : 0;

  if (game.messageTimer > 0) game.messageTimer -= dt;
  if (game.lapFlash > 0) game.lapFlash -= dt;

  // Audio follows the player car.
  audio.updateEngine(
    Math.abs(player.speed) / player.def.topSpeed,
    player.drifting,
    racing,
  );

  if (game.phase === 'finished') {
    game.finishTimer -= dt;
    if (game.finishTimer <= 0) game.resultsShown = true;
    if (input.restartPressed) { input.restartPressed = false; resetRace(game); }
  } else if (input.restartPressed) {
    input.restartPressed = false;
    resetRace(game);
  }
  if (input.mutePressed) { audio.toggleMute(); input.mutePressed = false; }
  input.startPressed = false;
}

// --- menu clicks ------------------------------------------------------------
// Menu buttons (canvas CSS pixels, 1280x800 layout): colour swatches and START.
export const MENU_LAYOUT = {
  startButton: { x: 490, y: 600, w: 300, h: 64 },
  swatches: [
    { x: 520, y: 500, w: 64, h: 64, choice: 0 },
    { x: 608, y: 500, w: 64, h: 64, choice: 1 },
    { x: 696, y: 500, w: 64, h: 64, choice: 2 },
  ],
};

export function handleMenuClick(game, click) {
  // Menu buttons live in a fixed 1280x800 logical space; scale the click in.
  const sx = click.x * (1280 / (game.viewW || 1280));
  const sy = click.y * (800 / (game.viewH || 800));
  const { startButton, swatches } = MENU_LAYOUT;
  for (const s of swatches) {
    if (sx >= s.x && sx <= s.x + s.w && sy >= s.y && sy <= s.y + s.h) {
      game.playerColorChoice = s.choice;
      resetRace(game);
      return;
    }
  }
  if (sx >= startButton.x && sx <= startButton.x + startButton.w &&
      sy >= startButton.y && sy <= startButton.y + startButton.h) {
    startCountdown(game);
  }
}

// --- particles --------------------------------------------------------------

function spawnSmoke(game, car) {
  const rear = rearAxlePoint(car);
  game.particles.push({
    kind: 'smoke', x: rear.x, y: rear.y,
    vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
    size: 10, grow: 26, life: 0.7, maxLife: 0.7,
  });
}

function spawnSparks(game, car) {
  for (let i = 0; i < 3; i++) {
    game.particles.push({
      kind: 'spark', x: car.x, y: car.y,
      vx: (Math.random() - 0.5) * 320, vy: (Math.random() - 0.5) * 320,
      size: 3, grow: -2, life: 0.35, maxLife: 0.35,
    });
  }
}

function rearAxlePoint(car) {
  const bx = Math.cos(car.heading);
  const by = Math.sin(car.heading);
  return { x: car.x - bx * 16, y: car.y - by * 16 };
}

function addSkidMark(game, car) {
  const rear = rearAxlePoint(car);
  const px = -Math.sin(car.heading);
  const py = Math.cos(car.heading);
  const left = { x: rear.x + px * 9, y: rear.y + py * 9 };
  const right = { x: rear.x - px * 9, y: rear.y - py * 9 };
  const prev = game.skidMarks.length > 0 ? game.skidMarks[game.skidMarks.length - 1] : null;
  const fromLeft = prev && prev.car === car.index ? { x: prev.leftX, y: prev.leftY } : left;
  const fromRight = prev && prev.car === car.index ? { x: prev.rightX, y: prev.rightY } : right;
  const mark = (x1, y1, x2, y2) => ({
    x1, y1, x2, y2, alpha: 0.5, car: car.index,
    leftX: left.x, leftY: left.y, rightX: right.x, rightY: right.y,
  });
  game.skidMarks.push(
    mark(fromLeft.x, fromLeft.y, left.x, left.y),
    mark(fromRight.x, fromRight.y, right.x, right.y),
  );
}
