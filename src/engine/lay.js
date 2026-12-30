import { createRng } from './rng.js';
import { distanceField, directionField } from './field.js';
import { area, clip, inset, tidy } from './polygon.js';

// Spatial hash of points, used for spacing checks and neighbour lookup.
function createGrid(w, h, cell) {
  const cols = Math.ceil(w / cell) + 1;
  const rows = Math.ceil(h / cell) + 1;
  const buckets = Array.from({ length: cols * rows }, () => []);
  return {
    add(i, x, y) {
      buckets[Math.floor(y / cell) * cols + Math.floor(x / cell)].push(i);
    },
    each(x, y, radius, fn) {
      const x0 = Math.max(0, Math.floor((x - radius) / cell));
      const x1 = Math.min(cols - 1, Math.floor((x + radius) / cell));
      const y0 = Math.max(0, Math.floor((y - radius) / cell));
      const y1 = Math.min(rows - 1, Math.floor((y + radius) / cell));
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          for (const i of buckets[gy * cols + gx]) fn(i);
        }
      }
    },
  };
}

/*
 * Initial sites follow rows parallel to the colour borders (iso-lines of the
 * distance field), the way a paver works. The first row hugs the border.
 */
function seedSites(dist, w, h, count, spacing, rng) {
  const uniform = dist[0] >= w + h;
  const rowsOf = 24;
  const bins = Array.from({ length: rowsOf }, () => []);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = uniform ? y + 0.5 : dist[y * w + x];
      const offCentre = Math.abs(((d / spacing) % 1) - 0.5) * 2;
      // Border row first, then the best-centred pixels of every other row.
      const rank = d < spacing ? offCentre * 0.5 : 0.5 + offCentre * 0.5;
      bins[Math.min(rowsOf - 1, Math.floor(rank * rowsOf))].push(y * w + x);
    }
  }
  const grid = createGrid(w, h, spacing);
  const xs = [];
  const ys = [];
  for (const radius of [0.86, 0.74, 0.6, 0.45, 0.3, 0]) {
    const min = radius * spacing;
    for (const bin of bins) {
      // Incremental Fisher-Yates: random order without a second array.
      for (let k = 0; k < bin.length && xs.length < count; k++) {
        const j = k + Math.floor(rng() * (bin.length - k));
        const p = bin[j];
        bin[j] = bin[k];
        bin[k] = p;
        const x = (p % w) + 0.5;
        const y = Math.floor(p / w) + 0.5;
        let free = true;
        grid.each(x, y, min, (i) => {
          if (free && (xs[i] - x) ** 2 + (ys[i] - y) ** 2 < min * min) free = false;
        });
        if (!free) continue;
        grid.add(xs.length, x, y);
        xs.push(x);
        ys.push(y);
      }
      if (xs.length >= count) return { xs, ys };
    }
  }
  return { xs, ys };
}

/*
 * One Lloyd step of a Voronoi diagram under the rotated Manhattan metric.
 * A site only claims pixels of its own tone, so cells never cross a border.
 */
function relax(sites, mask, angles, w, h, spacing, buffers) {
  const { xs, ys, tones } = sites;
  const { best, owner } = buffers;
  best.fill(Infinity);
  owner.fill(-1);
  const reach = spacing * 1.15;
  for (let i = 0; i < xs.length; i++) {
    const sx = xs[i];
    const sy = ys[i];
    const tone = tones[i];
    const a = angles[Math.floor(sy) * w + Math.floor(sx)];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x1 = Math.min(w - 1, Math.floor(sx + reach));
    const y1 = Math.min(h - 1, Math.floor(sy + reach));
    for (let y = Math.max(0, Math.floor(sy - reach)); y <= y1; y++) {
      const dy = y + 0.5 - sy;
      for (let x = Math.max(0, Math.floor(sx - reach)); x <= x1; x++) {
        const p = y * w + x;
        if (mask[p] !== tone) continue;
        const dx = x + 0.5 - sx;
        const d = Math.abs(dx * c + dy * s) + Math.abs(dy * c - dx * s);
        if (d < best[p]) {
          best[p] = d;
          owner[p] = i;
        }
      }
    }
  }
  const sumX = new Float64Array(xs.length);
  const sumY = new Float64Array(xs.length);
  const size = new Int32Array(xs.length);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const i = owner[p];
      if (i < 0) continue;
      sumX[i] += x + 0.5;
      sumY[i] += y + 0.5;
      size[i]++;
    }
  }
  for (let i = 0; i < xs.length; i++) {
    if (!size[i]) continue;
    const nx = sumX[i] / size[i];
    const ny = sumY[i] / size[i];
    // A crescent-shaped cell can have its centroid on the other tone.
    if (mask[Math.floor(ny) * w + Math.floor(nx)] !== tones[i]) continue;
    xs[i] = nx;
    ys[i] = ny;
  }
}

// Cuts the polygon back until no pixel centre of the other tone lies inside it.
function keepInTone(poly, sx, sy, tone, mask, w, h, margin) {
  for (let round = 0; round < 12 && poly.length >= 6; round++) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < poly.length; i += 2) {
      minX = Math.min(minX, poly[i]);
      maxX = Math.max(maxX, poly[i]);
      minY = Math.min(minY, poly[i + 1]);
      maxY = Math.max(maxY, poly[i + 1]);
    }
    let near = Infinity;
    let px = 0;
    let py = 0;
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(h - 1, Math.floor(maxY)); y++) {
      for (let x = Math.max(0, Math.floor(minX)); x <= Math.min(w - 1, Math.floor(maxX)); x++) {
        if (mask[y * w + x] === tone) continue;
        const cx = x + 0.5;
        const cy = y + 0.5;
        const d = (cx - sx) ** 2 + (cy - sy) ** 2;
        if (d >= near || !contains(poly, cx, cy)) continue;
        near = d;
        px = cx;
        py = cy;
      }
    }
    if (near === Infinity) break;
    const len = Math.sqrt(near);
    const nx = (px - sx) / len;
    const ny = (py - sy) / len;
    poly = clip(poly, nx, ny, nx * px + ny * py - margin);
  }
  return poly;
}

function contains(poly, x, y) {
  const n = poly.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    if ((poly[j] - poly[i]) * (y - poly[i + 1]) - (poly[j + 1] - poly[i + 1]) * (x - poly[i]) < 0) return false;
  }
  return true;
}

// Outward normal of the colour border as seen from a stone, from nearby pixels.
function borderAngle(sx, sy, tone, mask, w, h, radius) {
  let vx = 0;
  let vy = 0;
  for (let y = Math.max(0, Math.floor(sy - radius)); y <= Math.min(h - 1, Math.floor(sy + radius)); y++) {
    for (let x = Math.max(0, Math.floor(sx - radius)); x <= Math.min(w - 1, Math.floor(sx + radius)); x++) {
      if (mask[y * w + x] === tone) continue;
      const dx = x + 0.5 - sx;
      const dy = y + 0.5 - sy;
      const d2 = dx * dx + dy * dy;
      if (d2 > radius * radius) continue;
      vx += dx / (d2 * d2);
      vy += dy / (d2 * d2);
    }
  }
  return vx || vy ? Math.atan2(vy, vx) : null;
}

const quarter = (a) => a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2);

// Stone shapes: a tilted square, trimmed by same-tone neighbours and by the border.
function cutStones(sites, mask, angles, w, h, spacing, joint, jitter, rng) {
  const { xs, ys, tones } = sites;
  const grid = createGrid(w, h, spacing);
  for (let i = 0; i < xs.length; i++) grid.add(i, xs[i], ys[i]);
  const half = spacing * 0.72;
  const angle = xs.map((x, i) => {
    const normal = borderAngle(x, ys[i], tones[i], mask, w, h, spacing * 1.1);
    return normal === null ? angles[Math.floor(ys[i]) * w + Math.floor(x)] : quarter(normal);
  });
  const stones = [];
  for (let i = 0; i < xs.length; i++) {
    const sx = xs[i];
    const sy = ys[i];
    const tone = tones[i];
    const c = Math.cos(angle[i]) * half;
    const s = Math.sin(angle[i]) * half;
    let poly = [sx - c + s, sy - s - c, sx + c + s, sy + s - c, sx + c - s, sy + s + c, sx - c - s, sy - s + c];
    poly = clip(poly, -1, 0, 0);
    poly = clip(poly, 1, 0, w);
    poly = clip(poly, 0, -1, 0);
    poly = clip(poly, 0, 1, h);
    const near = [];
    grid.each(sx, sy, spacing * 2.2, (j) => {
      if (j !== i && tones[j] === tone) near.push(j);
    });
    for (const j of near) {
      const dx = xs[j] - sx;
      const dy = ys[j] - sy;
      if (dx * dx + dy * dy < 1e-9) {
        if (j < i) poly = [];
        continue;
      }
      /*
       * Cut along the pair's shared axis, not along the point bisector: that
       * gives squarish stones instead of honeycomb. Both stones compute the
       * same line and keep opposite sides, so they cannot overlap.
       */
      const lo = Math.min(i, j);
      const hi = Math.max(i, j);
      const turn = quarter(angle[hi] - angle[lo]);
      const wobble = (((Math.imul(lo + 1, 73856093) ^ Math.imul(hi + 1, 19349663)) >>> 8) % 1000) / 1000 - 0.5;
      const theta = angle[lo] + turn / 2 + wobble * jitter * 0.3;
      const axis = Math.round((Math.atan2(dy, dx) - theta) / (Math.PI / 2)) * (Math.PI / 2) + theta;
      const nx = Math.cos(axis);
      const ny = Math.sin(axis);
      poly = clip(poly, nx, ny, (nx * (sx + xs[j]) + ny * (sy + ys[j])) / 2);
    }
    // Stop at the colour border; the inset below leaves half a joint there.
    poly = keepInTone(poly, sx, sy, tone, mask, w, h, 0.5);
    if (poly.length < 6) continue;
    poly = inset(poly, () => (joint / 2) * (1 + jitter * (rng() * 1.2 - 0.6)));
    poly = tidy(poly, spacing * 0.2);
    if (!poly || area(poly) < spacing * spacing * 0.08) continue;
    let x = 0;
    let y = 0;
    for (let k = 0; k < poly.length; k += 2) {
      x += poly[k];
      y += poly[k + 1];
    }
    stones.push({ x: (x * 2) / poly.length, y: (y * 2) / poly.length, angle: angle[i], tone, shade: rng(), order: 0, points: poly });
  }
  return stones;
}

// Laying order: horizontal bands, alternating direction, with a little wobble.
function assignOrder(stones, spacing, rng) {
  const band = spacing * 5;
  const keyed = stones.map((stone) => {
    const row = Math.floor((stone.y + (rng() - 0.5) * spacing * 2) / band);
    const along = stone.x + (rng() - 0.5) * spacing * 4;
    return { stone, row, along: row & 1 ? -along : along };
  });
  keyed.sort((a, b) => a.row - b.row || a.along - b.along);
  keyed.forEach(({ stone }, i) => {
    stone.order = keyed.length > 1 ? i / (keyed.length - 1) : 0;
  });
  return keyed.map((k) => k.stone);
}

/**
 * Lays stones over a tone mask.
 * stones: target count. iterations: relaxation steps. jitter: 0..1 irregularity.
 * joint: gap between stones in pixels (default: 5.5% of the stone size).
 * onProgress: called with a fraction from 0 to 1.
 * The returned stones are sorted by their laying order.
 */
export function layStones({
  mask,
  width,
  height,
  stones = 4000,
  iterations = 20,
  seed = 1,
  jitter = 0.5,
  joint,
  onProgress,
}) {
  if (!mask || mask.length !== width * height) throw new Error('mask length must equal width * height');
  const count = Math.max(1, Math.min(Math.floor(stones), width * height));
  const spacing = Math.sqrt((width * height) / count);
  const gap = joint ?? Math.max(0.5, spacing * 0.055);
  const rng = createRng(seed);

  const dist = distanceField(mask, width, height);
  const angles = directionField(dist, width, height);
  onProgress?.(0.1);

  const { xs, ys } = seedSites(dist, width, height, count, spacing, rng);
  const tones = xs.map((x, i) => mask[Math.floor(ys[i]) * width + Math.floor(x)]);
  const sites = { xs, ys, tones };
  onProgress?.(0.2);

  const buffers = { best: new Float32Array(width * height), owner: new Int32Array(width * height) };
  for (let it = 0; it < iterations; it++) {
    relax(sites, mask, angles, width, height, spacing, buffers);
    onProgress?.(0.2 + (0.65 * (it + 1)) / iterations);
  }

  const cut = cutStones(sites, mask, angles, width, height, spacing, gap, jitter, rng);
  const ordered = assignOrder(cut, spacing, rng);
  onProgress?.(1);
  return { width, height, stones: ordered };
}
