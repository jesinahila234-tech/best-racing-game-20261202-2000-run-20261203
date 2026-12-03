// input.js — keyboard and mouse input, kept in one place so the game logic
// only ever reads a plain object: { up, down, left, right, handbrake } plus
// edge-triggered actions (start pressed, restart pressed, clicks).

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    up: false, down: false, left: false, right: false, handbrake: false,
    startPressed: false,   // Enter or Space on a menu (consumed by the game)
    restartPressed: false, // R (consumed by the game)
    mutePressed: false,    // M (consumed by the game)
    clickX: null, clickY: null, // last click in canvas CSS pixels
    clickConsumed: true,
    anyKey: false,
  };

  const GAME_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ',
    'w', 'a', 's', 'd', 'W', 'A', 'S', 'D',
  ]);

  function refreshHeld() {
    input.up = keys.has('ArrowUp') || keys.has('w') || keys.has('W');
    input.down = keys.has('ArrowDown') || keys.has('s') || keys.has('S');
    input.left = keys.has('ArrowLeft') || keys.has('a') || keys.has('A');
    input.right = keys.has('ArrowRight') || keys.has('d') || keys.has('D');
    input.handbrake = keys.has(' ');
  }

  window.addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.key);
    input.anyKey = true;
    if (e.key === 'Enter') input.startPressed = true;
    if (e.key === 'r' || e.key === 'R') input.restartPressed = true;
    if (e.key === 'm' || e.key === 'M') input.mutePressed = true;
    refreshHeld();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.key);
    refreshHeld();
  });
  window.addEventListener('blur', () => { keys.clear(); refreshHeld(); });

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    input.clickX = e.clientX - rect.left;
    input.clickY = e.clientY - rect.top;
    input.clickConsumed = false;
    input.anyKey = true;
  });

  // Reading a click once: returns the point and marks it consumed.
  input.takeClick = function takeClick() {
    if (input.clickConsumed || input.clickX === null) return null;
    input.clickConsumed = true;
    return { x: input.clickX, y: input.clickY };
  };

  // Steering / throttle shape the game reads every frame.
  input.driveInput = function driveInput() {
    let steer = 0;
    if (input.left) steer -= 1;
    if (input.right) steer += 1;
    return {
      throttle: input.up ? 1 : 0,
      brake: input.down,
      steer,
      handbrake: input.handbrake,
    };
  };

  return input;
}
