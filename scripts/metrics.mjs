// Measures a layout against the acceptance criteria. Ground truth is computed
// here, independently of the engine's distance and direction fields.
import { pathToFileURL } from 'node:url';
import { PATTERNS, renderPattern, layStones } from '../src/engine/index.js';

export const pointsOf = (p) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);

export function polygonArea(pts) {
  return pts.reduce((sum, [x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length];
    return sum + (x * ny - nx * y);
  }, 0) / 2;
}

// Sutherland-Hodgman intersection of two convex polygons.
function intersection(a, b) {
  const sign = Math.sign(polygonArea(b));
  let out = a;
  for (let i = 0; i < b.length && out.length; i++) {
    const [x0, y0] = b[i];
    const [x1, y1] = b[(i + 1) % b.length];
    const side = ([x, y]) => sign * ((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0));
    const next = [];
    for (let j = 0; j < out.length; j++) {
      const p = out[j];
      const q = out[(j + 1) % out.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) next.push(p);
      if (sp * sq < 0) {
        const t = sp / (sp - sq);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    out = next;
  }
  return out;
}

/** Stone area and pairwise overlap, both as fractions of the canvas. */
export function coverage({ width, height, stones }) {
  const polys = stones.map((s) => pointsOf(s.points));
  const boxes = polys.map((p) => ({
    x0: Math.min(...p.map((q) => q[0])),
    x1: Math.max(...p.map((q) => q[0])),
    y0: Math.min(...p.map((q) => q[1])),
    y1: Math.max(...p.map((q) => q[1])),
  }));
  const order = polys.map((_, i) => i).sort((a, b) => boxes[a].x0 - boxes[b].x0);
  let total = 0;
  let overlap = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    total += Math.abs(polygonArea(polys[i]));
    for (let m = k + 1; m < order.length && boxes[order[m]].x0 < boxes[i].x1; m++) {
      const j = order[m];
      if (boxes[j].y0 >= boxes[i].y1 || boxes[j].y1 <= boxes[i].y0) continue;
      const common = intersection(polys[i], polys[j]);
      if (common.length > 2) overlap += Math.abs(polygonArea(common));
    }
  }
  const canvas = width * height;
  return { covered: (total - overlap) / canvas, overlap: overlap / canvas };
}

/** Share of each stone lying on its own tone, sampled every quarter pixel. */
export function toneFidelity(stones, toneAt) {
  let sum = 0;
  let worst = 1;
  for (const stone of stones) {
    const pts = pointsOf(stone.points);
    const sign = Math.sign(polygonArea(pts));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    let inside = 0;
    let own = 0;
    for (let y = Math.min(...ys) + 0.125; y < Math.max(...ys); y += 0.25) {
      for (let x = Math.min(...xs) + 0.125; x < Math.max(...xs); x += 0.25) {
        const hit = pts.every(([ax, ay], i) => {
          const [bx, by] = pts[(i + 1) % pts.length];
          return sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) >= 0;
        });
        if (!hit) continue;
        inside++;
        if (toneAt(x, y) === stone.tone) own++;
      }
    }
    const share = own / inside;
    sum += share;
    worst = Math.min(worst, share);
  }
  return { mean: sum / stones.length, worst };
}

/** Exact tone of a repeating pattern at any point, matching renderPattern. */
export function exactTone(id, width, height) {
  const pattern = PATTERNS[id];
  const short = Math.min(width, height);
  const scale = pattern.centered ? short / 2 : short * pattern.tile;
  const ox = pattern.centered ? width / 2 : 0;
  const oy = pattern.centered ? height / 2 : 0;
  return (x, y) => pattern.sample((x - ox) / scale, (y - oy) / scale);
}

const WAVES = { copacabana: [1, 0.26], rossio: [2, 0.2] };

/** Nearest point of a wave border and the curve's tangent there, from the formula. */
function nearestOnWave(id, x, y, height) {
  const [waves, amplitude] = WAVES[id];
  const tile = height * PATTERNS[id].tile;
  const k = 2 * Math.PI * waves;
  let best = { d: Infinity };
  for (let px = x - 30; px <= x + 30; px += 0.25) {
    const offset = amplitude * Math.sin((k * px) / tile);
    const level = Math.round((y / tile + offset) * 2) / 2;
    const py = (level - offset) * tile;
    const d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { d, tangent: Math.atan(-amplitude * k * Math.cos((k * px) / tile)) };
  }
  return best;
}

const modDiff = (a, b, period) => Math.abs(a - b - Math.round((a - b) / period) * period);

/**
 * Mean angle error, in degrees, of stones touching a wave border: both the
 * reported angle and the polygon edge that actually faces the curve.
 */
export function edgeAlignment(id, result) {
  const spacing = Math.sqrt((result.width * result.height) / result.stones.length);
  let angle = 0;
  let edge = 0;
  let n = 0;
  for (const stone of result.stones) {
    const near = nearestOnWave(id, stone.x, stone.y, Math.min(result.width, result.height));
    if (near.d > spacing * 0.8) continue;
    const pts = pointsOf(stone.points);
    let facing = { d: Infinity };
    pts.forEach(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length];
      if (Math.hypot(bx - ax, by - ay) < spacing * 0.3) return;
      const mid = nearestOnWave(id, (ax + bx) / 2, (ay + by) / 2, Math.min(result.width, result.height));
      if (mid.d < facing.d) facing = { d: mid.d, dir: Math.atan2(by - ay, bx - ax) };
    });
    if (facing.d === Infinity) continue;
    angle += modDiff(stone.angle, near.tangent, Math.PI / 2);
    edge += modDiff(facing.dir, near.tangent, Math.PI);
    n++;
  }
  const degrees = 180 / Math.PI;
  return { angle: (angle / n) * degrees, edge: (edge / n) * degrees, stones: n };
}

export function lay(id, { width = 1200, height = 750, stones = 6000, iterations = 20, seed = 1 } = {}) {
  const mask = renderPattern(id, width, height);
  const start = performance.now();
  const result = layStones({ mask, width, height, stones, iterations, seed });
  return { result, seconds: (performance.now() - start) / 1000 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const id of Object.keys(PATTERNS)) {
    const { result, seconds } = lay(id);
    const fidelity = toneFidelity(result.stones, exactTone(id, result.width, result.height));
    const cover = coverage(result);
    const pct = (v) => `${(v * 100).toFixed(2)}%`;
    console.log(
      `${id}: ${result.stones.length} stones ${seconds.toFixed(2)}s | own tone ${pct(fidelity.mean)} (worst ${pct(fidelity.worst)})` +
        ` | covered ${pct(cover.covered)} overlap ${cover.overlap.toExponential(1)}` +
        (WAVES[id] ? ` | angle ${edgeAlignment(id, result).angle.toFixed(1)}° edge ${edgeAlignment(id, result).edge.toFixed(1)}°` : ''),
    );
  }
}
