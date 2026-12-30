// Convex polygons as flat arrays [x0, y0, x1, y1, ...]. Every operation here
// returns a subset of its input, so stones that start apart stay apart.

/** Keeps the part where nx*x + ny*y <= limit. */
export function clip(poly, nx, ny, limit) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 2) {
    const ax = poly[i];
    const ay = poly[i + 1];
    const bx = poly[(i + 2) % n];
    const by = poly[(i + 3) % n];
    const da = nx * ax + ny * ay - limit;
    const db = nx * bx + ny * by - limit;
    if (da <= 0) out.push(ax, ay);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

export function area(poly) {
  let sum = 0;
  const n = poly.length;
  for (let i = 0; i < n; i += 2) sum += poly[i] * poly[(i + 3) % n] - poly[(i + 2) % n] * poly[i + 1];
  return sum / 2;
}

/** Moves each edge inwards by amounts(edgeIndex). Expects positive area winding. */
export function inset(poly, amounts) {
  let out = poly;
  const n = poly.length;
  for (let i = 0; i < n && out.length >= 6; i += 2) {
    const dx = poly[(i + 2) % n] - poly[i];
    const dy = poly[(i + 3) % n] - poly[i + 1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = dy / len;
    const ny = -dx / len;
    out = clip(out, nx, ny, nx * poly[i] + ny * poly[i + 1] - amounts(i / 2));
  }
  return out;
}

// Drops the vertex whose removal loses the least area.
function dropVertex(poly) {
  const n = poly.length;
  let best = 0;
  let bestArea = Infinity;
  for (let i = 0; i < n; i += 2) {
    const p = (i - 2 + n) % n;
    const q = (i + 2) % n;
    const lost = Math.abs(area([poly[p], poly[p + 1], poly[i], poly[i + 1], poly[q], poly[q + 1]]));
    if (lost < bestArea) {
      bestArea = lost;
      best = i;
    }
  }
  return poly.filter((_, k) => k !== best && k !== best + 1);
}

// Cuts the first corner of a triangle so it becomes a quadrilateral.
function chamfer(poly) {
  const [ax, ay, bx, by, cx, cy] = poly;
  return [ax + (bx - ax) * 0.2, ay + (by - ay) * 0.2, bx, by, cx, cy, ax + (cx - ax) * 0.2, ay + (cy - ay) * 0.2];
}

/** Brings a convex polygon to 4..7 vertices with no tiny edges, or null. */
export function tidy(poly, minEdge) {
  let out = poly;
  if (out.length < 6) return null;
  while (out.length > 6) {
    let short = out.length > 14;
    for (let i = 0; !short && out.length > 8 && i < out.length; i += 2) {
      const j = (i + 2) % out.length;
      short = Math.hypot(out[j] - out[i], out[j + 1] - out[i + 1]) < minEdge;
    }
    if (!short) break;
    out = dropVertex(out);
  }
  return out.length === 6 ? chamfer(out) : out;
}
