// track.js — the Ember Ridge Loop: a closed-loop race track built from a
// Catmull-Rom spline through hand-placed control points, resampled to an
// evenly spaced centreline with tangents, normals and curvature per sample.
// Also owns lap/checkpoint bookkeeping helpers and the track decorations.

export const TRACK_WIDTH = 250;
export const HALF_WIDTH = TRACK_WIDTH / 2;

// Hand-placed control points (world coordinates). The loop has a long main
// straight, a fast right-hand kink, a tight hairpin at the far end, an
// S-curve section and a downhill sweeper back to the start line.
const CONTROL_POINTS = [
  [560, 620], [1350, 430], [2150, 470], [2880, 640], [3300, 1080],
  [3220, 1680], [2680, 1960], [2920, 2440], [2260, 2680], [1480, 2540],
  [860, 2660], [420, 2260], [330, 1560], [300, 980],
];

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Small deterministic PRNG (mulberry32) so the scenery is identical every run.
export function makeSeededRandom(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildTrack() {
  const n = CONTROL_POINTS.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < 24; j++) raw.push(catmullRomPoint(p0, p1, p2, p3, j / 24));
  }

  // Resample to evenly spaced points, ~10 px apart.
  const spacing = 10;
  const points = [];
  let carry = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    let seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = carry / seg;
    while (t < 1) {
      points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      t += spacing / seg;
    }
    carry = (t - 1) * seg;
  }

  const count = points.length;
  const cum = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % count];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const length = cum[count];

  // Tangent, normal and smoothed curvature per sample.
  const tangent = new Float64Array(count * 2);
  const normal = new Float64Array(count * 2);
  const curvature = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = points[(i - 6 + count) % count];
    const b = points[(i + 6) % count];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    tangent[i * 2] = tx; tangent[i * 2 + 1] = ty;
    normal[i * 2] = -ty; normal[i * 2 + 1] = tx;
  }
  for (let i = 0; i < count; i++) {
    const a1 = Math.atan2(tangent[((i - 10 + count) % count) * 2 + 1], tangent[((i - 10 + count) % count) * 2]);
    const a2 = Math.atan2(tangent[((i + 10) % count) * 2 + 1], tangent[((i + 10) % count) * 2]);
    let d = a2 - a1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    curvature[i] = d / (cum[Math.min(i + 10, count - 1)] - cum[Math.max(i - 10, 0)] + 1);
  }

  const track = {
    points, count, length, cum, tangent, normal, curvature,
    width: TRACK_WIDTH,
    halfWidth: HALF_WIDTH,
    // World bounds of the track (for the grass canvas and the minimap).
    minX: 120, minY: 240, maxX: 3500, maxY: 2860,
    decorations: buildDecorations(points, count, cum, length),
  };
  return track;
}

function buildDecorations(points, count, cum, length) {
  const rand = makeSeededRandom(20261203);
  const trees = [];
  const tireStacks = [];
  const cones = [];
  // Scatter trees on the grass, never on the asphalt.
  for (let tries = 0; tries < 900 && trees.length < 150; tries++) {
    const x = 180 + rand() * 3260;
    const y = 300 + rand() * 2500;
    const near = nearestSample(points, count, x, y);
    const d = Math.hypot(points[near][0] - x, points[near][1] - y);
    if (d > HALF_WIDTH + 70) trees.push({ x, y, r: 14 + rand() * 16, shade: rand() });
  }
  // Tire stacks guard the outside of the sharpest corners.
  for (let i = 0; i < count; i += 6) {
    const c = Math.abs(curvatureAtIndex(i));
    if (c > 0.0016) {
      const side = curvatureAtIndex(i) > 0 ? 1 : -1;
      const px = points[i][0] + normalAtIndex(i)[0] * side * (HALF_WIDTH + 26);
      const py = points[i][1] + normalAtIndex(i)[1] * side * (HALF_WIDTH + 26);
      tireStacks.push({ x: px, y: py });
    }
  }
  // Cones mark the braking zone before the hairpin (around 62% of the lap).
  const hairpinAt = length * 0.62;
  for (let k = -3; k <= 3; k++) {
    const s = hairpinAt - 260 + k * 60;
    const idx = sampleIndexAtDistance(cum, count, s);
    const nx = normalAtIndex(idx)[0];
    const ny = normalAtIndex(idx)[1];
    cones.push({ x: points[idx][0] + nx * (HALF_WIDTH - 14), y: points[idx][1] + ny * (HALF_WIDTH - 14) });
    cones.push({ x: points[idx][0] - nx * (HALF_WIDTH - 14), y: points[idx][1] - ny * (HALF_WIDTH - 14) });
  }
  // Helpers closed over the arrays above (kept local to this builder).
  function curvatureAtIndex(i) { return curvatureOf(points, count, i); }
  function normalAtIndex(i) {
    const a = points[(i - 6 + count) % count];
    const b = points[(i + 6) % count];
    let tx = b[0] - a[0]; let ty = b[1] - a[1];
    const tl = Math.hypot(tx, ty) || 1;
    return [-(ty / tl), tx / tl];
  }
  return { trees, tireStacks, cones };
}

// Curvature recomputed on demand for the decoration pass (same smoothing window).
function curvatureOf(points, count, i) {
  const a = points[(i - 10 + count) % count];
  const b = points[(i + 10) % count];
  const aPrev = points[(i - 16 + count) % count];
  const bNext = points[(i + 16) % count];
  const ang1 = Math.atan2(a[1] - aPrev[1], a[0] - aPrev[0]);
  const ang2 = Math.atan2(bNext[1] - b[1], bNext[0] - b[0]);
  let d = ang2 - ang1;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d / 320;
}

export function nearestSample(points, count, x, y) {
  let best = 0;
  let bestD = Infinity;
  // Coarse pass, then refine around the winner.
  for (let i = 0; i < count; i += 4) {
    const dx = points[i][0] - x;
    const dy = points[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  for (let k = -4; k <= 4; k++) {
    const i = (best + k + count) % count;
    const dx = points[i][0] - x;
    const dy = points[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function sampleIndexAtDistance(cum, count, s) {
  const total = cum[count];
  let d = ((s % total) + total) % total;
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid + 1; else hi = mid;
  }
  return Math.max(0, lo - 1);
}

// Centreline point, heading and signed lateral offset at a distance along the lap.
export function pointAtDistance(track, s) {
  const idx = sampleIndexAtDistance(track.cum, track.count, s);
  const p = track.points[idx];
  return {
    x: p[0],
    y: p[1],
    heading: Math.atan2(track.tangent[idx * 2 + 1], track.tangent[idx * 2]),
    curvature: track.curvature[idx],
    index: idx,
  };
}

// Signed distance from the centreline: negative = left of travel direction.
export function lateralOffset(track, x, y, hintIndex) {
  let idx = hintIndex;
  if (idx === undefined || idx === null) idx = nearestSample(track.points, track.count, x, y);
  const p = track.points[idx];
  const nx = track.normal[idx * 2];
  const ny = track.normal[idx * 2 + 1];
  return { offset: (x - p[0]) * nx + (y - p[1]) * ny, index: idx };
}

// Highest curvature magnitude in the stretch ahead of distance s.
export function maxCurvatureAhead(track, s, lookAhead) {
  let max = 0;
  const steps = 8;
  for (let k = 1; k <= steps; k++) {
    const pt = pointAtDistance(track, s + (lookAhead * k) / steps);
    const c = Math.abs(pt.curvature);
    if (c > max) max = c;
  }
  return max;
}
