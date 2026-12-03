// main.js — boot the game: create the canvas, the input, the audio and the
// race, run the frame loop, and expose a tiny read-only state handle so an
// automated play-test can check the phase, lap, speed and position.

import { createGame, updateGame, playerCar, playerPosition, speedKmh } from './game.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, renderFrame } from './render.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(window.location.search);

const game = createGame();
const input = createInput(canvas);
const audio = createAudio();
const renderer = createRenderer(canvas);

game.autodrive = params.get('autodrive') === '1';
const shot = params.get('shot');
if (shot) applyShot(game, shot);

let lastTime = performance.now();
let statusTimer = 0;

function frame(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  game.viewW = renderer.width;
  game.viewH = renderer.height;
  updateGame(game, input, audio, dt);
  renderFrame(renderer, game, audio);
  // Screen-reader status line, updated twice a second.
  statusTimer += dt;
  if (statusTimer > 0.5) {
    statusTimer = 0;
    const player = playerCar(game);
    statusEl.textContent =
      `Ember Ridge Grand Prix: ${game.phase}, lap ${Math.min(3, player.lap + 1)} of 3, ` +
      `position ${playerPosition(game)} of 4, ${speedKmh(player)} kilometres per hour.`;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Read-only handle for automated play-tests (never used by the game itself).
window.__race = {
  state() {
    const player = playerCar(game);
    return {
      phase: game.phase,
      lap: player.lap,
      lapShown: Math.min(3, player.lap + 1),
      speedKmh: speedKmh(player),
      position: playerPosition(game),
      raceTime: game.raceTime,
      finished: player.finished,
      resultsShown: game.resultsShown,
      carsFinished: game.cars.filter((c) => c.finished).length,
      trackLength: game.track.length,
      playerProgress: player.raceDistance,
    };
  },
};
