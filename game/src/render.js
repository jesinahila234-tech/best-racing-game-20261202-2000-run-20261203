// render.js — everything drawn on the canvas: the pre-rendered grass, the
// asphalt track with curbs and the checkered start line, the cars, skid
// marks and particles, speed lines, the HUD, the minimap, and the menu,
// countdown and results screens. All art is drawn in code; no image files.

import { TOTAL_LAPS, formatTime, playerCar, playerPosition, racePositions, speedKmh, MENU_LAYOUT } from './game.js';
import { CAR_DEFS } from './car.js';
import { makeSeededRandom } from './track.js';

const TRACK_NAME = 'EMBER RIDGE LOOP';
const EVENT_NAME = 'EMBER RIDGE GRAND PRIX';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const renderer = {
    canvas, ctx,
    grassCanvas: null,
    width: 0, height: 0,
  };
  renderer.resize = function resizeRenderer() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.width = canvas.clientWidth || window.innerWidth;
    renderer.height = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(renderer.width * dpr);
    canvas.height = Math.round(renderer.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  renderer.resize();
  window.addEventListener('resize', renderer.resize);
  return renderer;
}

// --- static scenery ---------------------------------------------------------

export function buildGrassCanvas(track) {
  const w = track.maxX - track.minX + 240;
  const h = track.maxY - track.minY + 240;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const ox = track.minX - 120;
  const oy = track.minY - 120;
  g.fillStyle = '#4c8a3f';
  g.fillRect(0, 0, w, h);
  const rand = makeSeededRandom(77031);
  // Mown-grass stripes.
  for (let y = 0; y < h; y += 90) {
    g.fillStyle = (Math.floor(y / 90) % 2 === 0) ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
    g.fillRect(0, y, w, 90);
  }
  // Speckles and dirt patches.
  for (let i = 0; i < 5200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    g.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    g.fillRect(x, y, 3 + rand() * 5, 3 + rand() * 5);
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 30 + rand() * 90;
    g.fillStyle = 'rgba(120,90,40,0.10)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return { canvas: c, offsetX: ox, offsetY: oy };
}

// --- main frame -------------------------------------------------------------

export function renderFrame(renderer, game, audio) {
  const { ctx } = renderer;
  const W = renderer.width;
  const H = renderer.height;
  const track = game.track;
  if (!renderer.grassCanvas) renderer.grassCanvas = buildGrassCanvas(track);

  ctx.clearRect(0, 0, W, H);

  // World space.
  const cam = game.camera;
  renderer.lastCamera = cam;
  const shakeX = game.shake ? (Math.random() - 0.5) * game.shake : 0;
  const shakeY = game.shake ? (Math.random() - 0.5) * game.shake : 0;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x + shakeX, -cam.y + shakeY);
  drawGrass(renderer, track);
  drawTrackSurface(ctx, track);
  drawDecorations(ctx, track);
  drawStartLine(ctx, track);
  drawSkidMarks(ctx, game);
  drawCars(ctx, game);
  drawParticles(ctx, game);
  ctx.restore();

  // Screen space.
  drawSpeedLines(ctx, game, W, H);
  if (game.phase === 'menu') drawMenu(ctx, game, W, H);
  else drawHud(ctx, game, W, H, audio);
  if (game.phase === 'countdown') drawCountdown(ctx, game, W, H);
  if (game.phase === 'finished' && game.resultsShown) drawResults(ctx, game, W, H);
}

function drawGrass(renderer, track) {
  const { ctx } = renderer;
  const g = renderer.grassCanvas;
  // Base green across the whole visible world first: the camera can see
  // past the pre-rendered grass canvas near the track's edges.
  const cam = renderer.lastCamera;
  if (cam) {
    const hw = renderer.width / 2 / cam.zoom + 4;
    const hh = renderer.height / 2 / cam.zoom + 4;
    ctx.fillStyle = '#4c8a3f';
    ctx.fillRect(cam.x - hw, cam.y - hh, hw * 2, hh * 2);
  }
  ctx.drawImage(g.canvas, g.offsetX, g.offsetY);
}

function pathOfPoints(ctx, points, close) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  if (close) ctx.closePath();
}

function drawTrackSurface(ctx, track) {
  const pts = track.points;
  // Asphalt.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  pathOfPoints(ctx, pts, true);
  ctx.strokeStyle = '#3a3d46';
  ctx.lineWidth = track.width;
  ctx.stroke();
  // Inner asphalt shading.
  pathOfPoints(ctx, pts, true);
  ctx.strokeStyle = '#41444e';
  ctx.lineWidth = track.width - 34;
  ctx.stroke();
  // Edge lines.
  drawOffsetLine(ctx, track, track.halfWidth - 8, '#e8e8e8', 5);
  drawOffsetLine(ctx, track, -(track.halfWidth - 8), '#e8e8e8', 5);
  // Centre dashes.
  pathOfPoints(ctx, pts, true);
  ctx.strokeStyle = 'rgba(255,214,80,0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([46, 54]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Red/white curbs on the outside of the sharp corners.
  for (let i = 0; i < track.count; i += 2) {
    if (Math.abs(track.curvature[i]) < 0.0011) continue;
    const side = track.curvature[i] > 0 ? 1 : -1;
    const a = pts[i];
    const b = pts[(i + 2) % track.count];
    const nx = track.normal[i * 2];
    const ny = track.normal[i * 2 + 1];
    const off = track.halfWidth + 4;
    ctx.strokeStyle = (Math.floor(i / 14) % 2 === 0) ? '#d9382b' : '#f2f2f2';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(a[0] + nx * side * off, a[1] + ny * side * off);
    ctx.lineTo(b[0] + nx * side * off, b[1] + ny * side * off);
    ctx.stroke();
  }
}

function drawOffsetLine(ctx, track, offset, color, width) {
  ctx.beginPath();
  for (let i = 0; i <= track.count; i++) {
    const idx = i % track.count;
    const x = track.points[idx][0] + track.normal[idx * 2] * offset;
    const y = track.points[idx][1] + track.normal[idx * 2 + 1] * offset;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function drawStartLine(ctx, track) {
  const p = track.points[0];
  const tx = track.tangent[0];
  const ty = track.tangent[1];
  const nx = track.normal[0];
  const ny = track.normal[1];
  const cols = 8;
  const cellW = track.width / cols;
  ctx.save();
  ctx.translate(p[0], p[1]);
  ctx.rotate(Math.atan2(ty, tx));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f5f5f5';
      ctx.fillRect(-track.halfWidth + c * cellW, -14 + r * 14, cellW, 14);
    }
  }
  ctx.restore();
}

function drawDecorations(ctx, track) {
  const { trees, tireStacks, cones } = track.decorations;
  for (const t of trees) {
    ctx.fillStyle = t.shade > 0.5 ? '#2f6b2a' : '#3a7d33';
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2); ctx.fill();
  }
  for (const s of tireStacks) {
    ctx.fillStyle = '#1c1c1c';
    ctx.beginPath(); ctx.arc(s.x, s.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#333';
    ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2); ctx.fill();
  }
  for (const c of cones) {
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - 9); ctx.lineTo(c.x + 8, c.y + 7); ctx.lineTo(c.x - 8, c.y + 7);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(c.x - 4, c.y - 2, 8, 3);
  }
}

function drawSkidMarks(ctx, game) {
  if (game.skidMarks.length === 0) return;
  ctx.strokeStyle = 'rgba(15,15,15,0.45)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const m of game.skidMarks) {
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
  }
  ctx.stroke();
}

// --- cars -------------------------------------------------------------------

function drawCars(ctx, game) {
  // Furthest first so the leader draws on top.
  const order = [...game.cars].sort((a, b) => a.totalProgress - b.totalProgress);
  for (const car of order) drawCar(ctx, car, car.index === game.playerIndex);
}

function drawCar(ctx, car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading);
  const def = car.def;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, -21, -11, 46, 26, 8);
  ctx.fill();
  // Body.
  ctx.fillStyle = def.color;
  roundRect(ctx, -23, -13, 48, 26, 8);
  ctx.fill();
  ctx.fillStyle = def.dark;
  roundRect(ctx, -23, -13, 48, 7, 6);
  ctx.fill();
  // Nose stripe.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(8, -2, 13, 4);
  // Cockpit / windshield.
  ctx.fillStyle = '#18202e';
  roundRect(ctx, -4, -8, 13, 16, 4);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = def.dark;
  ctx.fillRect(-25, -15, 5, 30);
  // Front wheels (they turn with the steering).
  ctx.fillStyle = '#141414';
  const steer = car.steerVisual * 0.5;
  drawWheel(ctx, 12, -13, steer);
  drawWheel(ctx, 12, 13, steer);
  drawWheel(ctx, -14, -13, 0);
  drawWheel(ctx, -14, 13, 0);
  // Racing number.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(-8, 0, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = 'bold 8px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.index + 1), -8, 0.5);
  ctx.restore();

  if (isPlayer) {
    // Small chevron above the player's car so it is easy to find.
    ctx.save();
    ctx.translate(car.x, car.y - 34);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 8); ctx.lineTo(-8, -4); ctx.lineTo(8, -4);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawWheel(ctx, x, y, steer) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(steer);
  ctx.fillRect(-5, -3, 10, 6);
  ctx.restore();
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

function drawParticles(ctx, game) {
  for (const p of game.particles) {
    const a = Math.max(0, p.life / p.maxLife);
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(230,230,230,${0.5 * a})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = `rgba(255,200,60,${a})`;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
}

function drawSpeedLines(ctx, game, W, H) {
  const player = playerCar(game);
  if (game.phase !== 'racing' && game.phase !== 'finished') return;
  const ratio = Math.abs(player.speed) / player.def.topSpeed;
  if (ratio < 0.62) return;
  const alpha = (ratio - 0.62) * 1.4;
  ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.5, alpha)})`;
  ctx.lineWidth = 2;
  const rand = makeSeededRandom(Math.floor(performance.now() / 90));
  for (let i = 0; i < 14; i++) {
    const edge = rand();
    const x = rand() * W;
    const len = 40 + ratio * 90;
    ctx.beginPath();
    if (edge < 0.5) { ctx.moveTo(x, 0); ctx.lineTo(x - len * 0.2, len); }
    else { ctx.moveTo(x, H); ctx.lineTo(x - len * 0.2, H - len); }
    ctx.stroke();
  }
}

// --- HUD --------------------------------------------------------------------

function drawHud(ctx, game, W, H, audio) {
  const player = playerCar(game);
  const pos = playerPosition(game);
  const lapShown = Math.min(TOTAL_LAPS, player.lap + 1);
  ctx.textBaseline = 'alphabetic';

  // Top-left: event, lap, time.
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(10,12,16,0.55)';
  roundRect(ctx, 16, 14, 300, 92, 10); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText(EVENT_NAME, 30, 38);
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText(`LAP ${lapShown}/${TOTAL_LAPS}`, 30, 72);
  ctx.font = '16px Arial, sans-serif';
  ctx.fillStyle = '#ffd24d';
  ctx.fillText(`TIME ${formatTime(game.raceTime)}`, 30, 96);

  // Top-right: position.
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(10,12,16,0.55)';
  roundRect(ctx, W - 216, 14, 200, 92, 10); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px Arial, sans-serif';
  ctx.fillText(`${pos}${ordinalSuffix(pos)}`, W - 32, 66);
  ctx.font = '15px Arial, sans-serif';
  ctx.fillStyle = '#c8d2e0';
  ctx.fillText(`of ${game.cars.length}  ·  BEST ${formatTime(player.bestLapTime)}`, W - 32, 94);

  // Bottom-right: speed.
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(10,12,16,0.55)';
  roundRect(ctx, W - 236, H - 108, 220, 92, 10); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.fillText(String(speedKmh(player)), W - 78, H - 40);
  ctx.font = 'bold 16px Arial, sans-serif';
  ctx.fillStyle = '#c8d2e0';
  ctx.fillText('km/h', W - 30, H - 40);
  if (player.drifting) {
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillStyle = '#ff9a3d';
    ctx.fillText('DRIFT!', W - 30, H - 116);
  } else if (player.offTrack) {
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillStyle = '#ff5d5d';
    ctx.fillText('OFF TRACK — SLOW!', W - 30, H - 116);
  }

  // Bottom-left: minimap.
  drawMinimap(ctx, game, 16, H - 176, 220, 160);

  // Centre flash message (GO!, LAP 2, DRIFT!, FINISH!).
  if (game.message && game.messageTimer > 0) {
    const a = Math.min(1, game.messageTimer / 0.4);
    ctx.textAlign = 'center';
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px Arial, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18;
    ctx.fillText(game.message.text, W / 2, H * 0.32);
    if (game.message.sub) {
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillText(game.message.sub, W / 2, H * 0.32 + 40);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  // Mute hint.
  ctx.textAlign = 'left';
  ctx.font = '13px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText(audio.muted ? 'M — sound off' : 'M — mute · R — restart', 250, H - 24);
}

function ordinalSuffix(n) {
  if (n === 1) return 'st';
  if (n === 2) return 'nd';
  if (n === 3) return 'rd';
  return 'th';
}

function drawMinimap(ctx, game, x, y, w, h) {
  const track = game.track;
  ctx.fillStyle = 'rgba(10,12,16,0.55)';
  roundRect(ctx, x, y, w, h, 10); ctx.fill();
  const sx = w / (track.maxX - track.minX);
  const sy = h / (track.maxY - track.minY);
  const s = Math.min(sx, sy) * 0.92;
  const ox = x + (w - (track.maxX - track.minX) * s) / 2;
  const oy = y + (h - (track.maxY - track.minY) * s) / 2;
  const mx = (px) => ox + (px - track.minX) * s;
  const my = (py) => oy + (py - track.minY) * s;
  ctx.beginPath();
  ctx.moveTo(mx(track.points[0][0]), my(track.points[0][1]));
  for (let i = 1; i < track.count; i++) ctx.lineTo(mx(track.points[i][0]), my(track.points[i][1]));
  ctx.closePath();
  ctx.strokeStyle = '#e8e8e8';
  ctx.lineWidth = 4;
  ctx.stroke();
  // Start line tick.
  ctx.fillStyle = '#ffd24d';
  ctx.fillRect(mx(track.points[0][0]) - 3, my(track.points[0][1]) - 3, 6, 6);
  // Cars.
  for (const car of game.cars) {
    ctx.fillStyle = car.def.color;
    ctx.beginPath();
    ctx.arc(mx(car.x), my(car.y), car.index === game.playerIndex ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.index === game.playerIndex) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(TRACK_NAME, x + 10, y + 14);
}

// --- menu / countdown / results ---------------------------------------------
// These screens are laid out in a fixed 1280x800 logical space and scaled to
// the window, so the buttons always sit where the click handler expects them.

function drawMenu(ctx, game, W, H) {
  ctx.save();
  ctx.scale(W / 1280, H / 800);
  ctx.fillStyle = 'rgba(8,10,14,0.62)';
  ctx.fillRect(0, 0, 1280, 800);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd24d';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('MAKE.FUN  ·  BEST RACING GAME', 640, 118);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px Arial, sans-serif';
  ctx.fillText('EMBER RIDGE', 640, 205);
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillStyle = '#ffb347';
  ctx.fillText('GRAND PRIX', 640, 255);
  ctx.fillStyle = '#dfe6f0';
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText(`${TRACK_NAME}  ·  ${TOTAL_LAPS} LAPS  ·  4 DRIVERS  ·  FIRST TO THE LINE WINS`, 640, 300);

  // Car choice.
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PICK YOUR CAR — CLICK A COLOUR', 640, 360);
  const defs = [CAR_DEFS[0], CAR_DEFS[1], CAR_DEFS[2]];
  MENU_LAYOUT.swatches.forEach((s, i) => {
    const def = defs[i];
    ctx.fillStyle = def.color;
    roundRect(ctx, s.x, s.y, s.w, s.h, 12); ctx.fill();
    if (game.playerColorChoice === s.choice) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      roundRect(ctx, s.x - 4, s.y - 4, s.w + 8, s.h + 8, 14); ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.fillText(def.name, s.x + s.w / 2, s.y + s.h + 22);
  });

  // Start button.
  const b = MENU_LAYOUT.startButton;
  ctx.fillStyle = '#e5484d';
  roundRect(ctx, b.x, b.y, b.w, b.h, 12); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('START RACE', 640, b.y + 42);

  ctx.fillStyle = '#c8d2e0';
  ctx.font = '17px Arial, sans-serif';
  ctx.fillText('↑ / W accelerate · ↓ / S brake & reverse · ← → steer · SPACE handbrake drift', 640, 700);
  ctx.fillText('ENTER start · R restart · M mute — brake early for the hairpin, the field stays close', 640, 728);
  ctx.restore();
}

function drawCountdown(ctx, game, W, H) {
  ctx.save();
  ctx.scale(W / 1280, H / 800);
  const n = game.countdownLeft;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 150px Arial, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 24;
  ctx.fillText(String(n), 640, 400 + 40);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillStyle = '#ffd24d';
  ctx.fillText('LIGHTS OUT IN…', 640, 400 - 90);
  ctx.font = '18px Arial, sans-serif';
  ctx.fillStyle = '#dfe6f0';
  ctx.fillText('Hold ↑ to launch — don’t spin the wheels on the grass', 640, 400 + 90);
  ctx.restore();
}

function drawResults(ctx, game, W, H) {
  ctx.save();
  ctx.scale(W / 1280, H / 800);
  ctx.fillStyle = 'rgba(8,10,14,0.72)';
  ctx.fillRect(0, 0, 1280, 800);
  const order = racePositions(game);
  const player = playerCar(game);
  const pos = order.indexOf(player) + 1;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd24d';
  ctx.font = 'bold 56px Arial, sans-serif';
  ctx.fillText(pos === 1 ? 'YOU WIN!' : 'RACE COMPLETE', 640, 150);
  ctx.fillStyle = '#ffffff';
  ctx.font = '22px Arial, sans-serif';
  ctx.fillText(`${EVENT_NAME}  ·  ${TRACK_NAME}  ·  ${TOTAL_LAPS} LAPS`, 640, 190);

  const panelX = 640 - 330;
  const panelY = 230;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRect(ctx, panelX, panelY, 660, 300, 14); ctx.fill();
  ctx.font = 'bold 19px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#c8d2e0';
  ctx.fillText('POS', panelX + 28, panelY + 36);
  ctx.fillText('DRIVER', panelX + 110, panelY + 36);
  ctx.fillText('CAR', panelX + 300, panelY + 36);
  ctx.fillText('TIME', panelX + 470, panelY + 36);
  order.forEach((car, i) => {
    const y = panelY + 76 + i * 52;
    const isPlayer = car.index === game.playerIndex;
    ctx.fillStyle = isPlayer ? '#ffd24d' : '#ffffff';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText(`${i + 1}${ordinalSuffix(i + 1)}`, panelX + 28, y);
    ctx.fillText(isPlayer ? 'YOU' : car.def.driver, panelX + 110, y);
    ctx.fillStyle = car.def.color;
    ctx.fillRect(panelX + 300, y - 14, 26, 16);
    ctx.fillStyle = isPlayer ? '#ffd24d' : '#ffffff';
    ctx.font = '20px Arial, sans-serif';
    const timeText = car.finishTime !== null ? formatTime(car.finishTime) : `LAP ${car.lap + 1} / ${TOTAL_LAPS}`;
    ctx.fillText(timeText, panelX + 470, y);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#dfe6f0';
  ctx.font = '18px Arial, sans-serif';
  ctx.fillText(`Your best lap: ${formatTime(player.bestLapTime)}   ·   Press R to race again`, 640, 580);
  ctx.restore();
}
