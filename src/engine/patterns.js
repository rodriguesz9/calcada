// Every sample(u, v) returns 0 (light stone) or 1 (dark stone). u and v are in
// tile units: repeating patterns have period 1 on both axes. "estrela" is the
// exception: (0, 0) is its centre and radius 1 reaches the nearest canvas edge.

const frac = (t) => t - Math.floor(t);
const TAU = Math.PI * 2;

function wave(u, v, waves, amplitude) {
  return frac(v + amplitude * Math.sin(TAU * u * waves)) < 0.5 ? 1 : 0;
}

// Overlapping scales: rows half a tile apart, shifted on alternate rows.
// Lower rows lie on top, and each visible scale is outlined by a dark band.
function scales(u, v) {
  const R = 0.5;
  const RIM = 0.11;
  const first = Math.floor(v / 0.5) + 2;
  for (let row = first; row >= first - 4; row--) {
    const shift = (row & 1) * 0.5;
    const du = frac(u - shift + 0.5) - 0.5;
    const r = Math.hypot(du, v - row * 0.5);
    if (r <= R) return r > R - RIM ? 1 : 0;
  }
  return 0;
}

// Original pinwheel of slanted bars, mirrored from tile to tile.
function pinwheel(u, v) {
  const mirror = (Math.floor(u * 2) + Math.floor(v * 2)) & 1;
  let x = frac(u * 2) - 0.5;
  const y = frac(v * 2) - 0.5;
  if (mirror) x = -x;
  // Fold the four quadrants onto one by quarter turns.
  let a = x;
  let b = y;
  if (x < 0 && y >= 0) [a, b] = [y, -x];
  else if (x < 0) [a, b] = [-x, -y];
  else if (y < 0) [a, b] = [-y, x];
  return a > 0.08 && b < a * 0.9 && a + b * 0.35 < 0.47 && b > 0.02 ? 1 : 0;
}

// Eight-point compass rose inside a double ring.
function star(u, v) {
  const r = Math.hypot(u, v);
  if (r > 0.98) return 0;
  if (r > 0.88) return 1;
  const sector = Math.PI / 4;
  const theta = Math.atan2(v, u) + Math.PI / 2;
  const k = Math.round(theta / sector);
  const off = theta - k * sector;
  const tip = k & 1 ? 0.56 : 0.84;
  const waist = 0.26;
  // Straight edge from the tip to the valley halfway to the next point.
  const vx = waist * Math.cos(sector / 2);
  const vy = waist * Math.sin(sector / 2);
  const px = r * Math.cos(off);
  const py = r * Math.abs(Math.sin(off));
  const inside = (vx - tip) * py - vy * (px - tip) >= 0;
  if (!inside) return 0;
  return off >= 0 ? 1 : 0;
}

export const PATTERNS = {
  copacabana: { name: 'Copacabana', tile: 0.4, sample: (u, v) => wave(u, v, 1, 0.26) },
  rossio: { name: 'Rossio', tile: 0.4, sample: (u, v) => wave(u, v, 2, 0.2) },
  triangulos: { name: 'Triângulos', tile: 0.64, sample: pinwheel },
  escama: { name: 'Escama', tile: 0.42, sample: scales },
  estrela: { name: 'Estrela', tile: 1, centered: true, sample: star },
  xadrez: { name: 'Xadrez', tile: 0.36, sample: (u, v) => (Math.floor(u * 2) + Math.floor(v * 2)) & 1 },
};

/**
 * params.scale: pixels per tile (for "estrela", the radius in pixels).
 * params.offsetX / params.offsetY: shift in pixels.
 */
export function renderPattern(id, width, height, params = {}) {
  const pattern = PATTERNS[id];
  if (!pattern) throw new Error(`unknown pattern: ${id}`);
  const short = Math.min(width, height);
  const scale = params.scale ?? (pattern.centered ? short / 2 : short * pattern.tile);
  const ox = (params.offsetX ?? 0) + (pattern.centered ? width / 2 : 0);
  const oy = (params.offsetY ?? 0) + (pattern.centered ? height / 2 : 0);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      mask[y * width + x] = pattern.sample((x + 0.5 - ox) / scale, (y + 0.5 - oy) / scale, params);
    }
  }
  return mask;
}
