const FAR = 1e12;

// Exact 1D squared distance transform (lower envelope of parabolas).
function transform1d(f, n, out, hull, breaks) {
  let k = 0;
  hull[0] = 0;
  breaks[0] = -Infinity;
  breaks[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = hull[k];
      s = (f[q] + q * q - (f[p] + p * p)) / (2 * (q - p));
      if (s > breaks[k]) break;
      k--;
    }
    hull[++k] = q;
    breaks[k] = s;
    breaks[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (breaks[k + 1] < q) k++;
    const d = q - hull[k];
    out[q] = d * d + f[hull[k]];
  }
}

// Squared distance from every pixel to the nearest pixel with the given tone.
function squaredDistanceTo(mask, w, h, tone) {
  const grid = new Float64Array(w * h);
  for (let i = 0; i < grid.length; i++) grid[i] = mask[i] === tone ? 0 : FAR;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const out = new Float64Array(n);
  const hull = new Int32Array(n);
  const breaks = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    transform1d(f, h, out, hull, breaks);
    for (let y = 0; y < h; y++) grid[y * w + x] = out[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    transform1d(f, w, out, hull, breaks);
    for (let x = 0; x < w; x++) grid[y * w + x] = out[x];
  }
  return grid;
}

/** Distance in pixels to the colour border. A single-colour mask gives w + h everywhere. */
export function distanceField(mask, w, h) {
  const toDark = squaredDistanceTo(mask, w, h, 1);
  const toLight = squaredDistanceTo(mask, w, h, 0);
  const dist = new Float32Array(w * h);
  for (let i = 0; i < dist.length; i++) {
    const d2 = mask[i] ? toLight[i] : toDark[i];
    dist[i] = d2 >= FAR / 2 ? w + h : Math.sqrt(d2) - 0.5;
  }
  return dist;
}

// Separable box blur with clamped edges.
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const pass = (from, to, lines, len, lineStep, step) => {
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[base + Math.min(len - 1, Math.max(0, i)) * step];
      for (let i = 0; i < len; i++) {
        to[base + i * step] = sum / (2 * r + 1);
        sum += from[base + Math.min(len - 1, i + r + 1) * step] - from[base + Math.max(0, i - r) * step];
      }
    }
  };
  pass(src, tmp, h, w, w, 1);
  pass(tmp, dst, w, h, 1, w);
  return dst;
}

/**
 * Stone orientation per pixel, in radians within (-PI/4, PI/4]. A square stone
 * looks the same every quarter turn, so angles are averaged as 4*theta vectors.
 * Pixels near a border dominate, and their direction spreads inwards.
 */
export function directionField(dist, w, h) {
  const cos = new Float32Array(w * h);
  const sin = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = (dist[x < w - 1 ? i + 1 : i] - dist[x > 0 ? i - 1 : i]) / 2;
      const gy = (dist[y < h - 1 ? i + w : i] - dist[y > 0 ? i - w : i]) / 2;
      const m2 = gx * gx + gy * gy;
      if (m2 < 1e-6) continue;
      const c2 = (gx * gx - gy * gy) / m2;
      const s2 = (2 * gx * gy) / m2;
      const weight = m2 * Math.exp(-dist[i] / 14);
      cos[i] = (c2 * c2 - s2 * s2) * weight;
      sin[i] = 2 * c2 * s2 * weight;
    }
  }
  const spread = (src) => {
    const near = boxBlur(boxBlur(src, w, h, 3), w, h, 3);
    const mid = boxBlur(boxBlur(src, w, h, 24), w, h, 24);
    const wide = boxBlur(boxBlur(src, w, h, 96), w, h, 96);
    for (let i = 0; i < near.length; i++) near[i] += 0.02 * mid[i] + 0.0005 * wide[i];
    return near;
  };
  const c = spread(cos);
  const s = spread(sin);
  const angle = new Float32Array(w * h);
  for (let i = 0; i < angle.length; i++) angle[i] = Math.atan2(s[i], c[i]) / 4;
  return angle;
}
