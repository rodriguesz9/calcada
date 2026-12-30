// Stones are drawn in mask units; callers scale the context.
export const PALETTES = {
  classic: { light: [232, 228, 218], dark: [46, 47, 51], joint: '#a89c84' },
  grey: { light: [234, 231, 223], dark: [112, 116, 120], joint: '#aea48f' },
  red: { light: [235, 229, 217], dark: [146, 66, 52], joint: '#b0a088' },
};

const hash = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

export function stoneColor(stone, palette) {
  const base = stone.tone ? palette.dark : palette.light;
  const spread = stone.tone ? 30 : 34;
  const d = (stone.shade - 0.5) * spread;
  // Quarry variation: some stones lean warm, others cool.
  const warm = (hash(stone.x + stone.y * 3.7) - 0.5) * 9;
  return [base[0] + d + warm, base[1] + d, base[2] + d - warm].map((c) => Math.max(0, Math.min(255, Math.round(c))));
}

const rgb = (c, k = 0) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v + k)))).join(' ')})`;

function trace(ctx, p) {
  // Slightly rounded corners: every corner is cut towards its neighbours.
  const n = p.length / 2;
  const r = 0.16;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], y = p[i * 2 + 1];
    const a = ((i + n - 1) % n) * 2, b = ((i + 1) % n) * 2;
    const x0 = x + (p[a] - x) * r, y0 = y + (p[a + 1] - y) * r;
    if (i) ctx.lineTo(x0, y0); else ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x, y, x + (p[b] - x) * r, y + (p[b + 1] - y) * r);
  }
  ctx.closePath();
}

export function drawStone(ctx, stone, palette, unit) {
  const color = stoneColor(stone, palette);
  const p = stone.points;
  trace(ctx, p);
  ctx.fillStyle = rgb(color);
  ctx.fill();

  // Bevel: light comes from the top left, so each edge is lit by its own normal.
  ctx.lineWidth = unit * 0.075;
  ctx.lineCap = 'round';
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = ((i + 1) % n) * 2;
    const ax = p[i * 2] * 0.92 + stone.x * 0.08, ay = p[i * 2 + 1] * 0.92 + stone.y * 0.08;
    const bx = p[j] * 0.92 + stone.x * 0.08, by = p[j + 1] * 0.92 + stone.y * 0.08;
    const nx = (ax + bx) / 2 - stone.x, ny = (ay + by) / 2 - stone.y;
    const lit = -(nx * 0.55 + ny * 0.83) / (Math.hypot(nx, ny) || 1);
    const k = lit * (stone.tone ? 24 : 17);
    if (Math.abs(k) < 5) continue;
    ctx.strokeStyle = rgb(color, k);
    ctx.beginPath();
    ctx.moveTo(ax + (bx - ax) * 0.14, ay + (by - ay) * 0.14);
    ctx.lineTo(bx + (ax - bx) * 0.14, by + (ay - by) * 0.14);
    ctx.stroke();
  }

  // Chisel marks.
  for (let i = 0; i < 3; i++) {
    const h = hash(stone.x * 1.3 + stone.y * 7.1 + i * 11.7);
    const a = h * Math.PI * 2, r = unit * 0.3 * hash(h * 91 + i);
    ctx.fillStyle = rgb(color, h > 0.5 ? 11 : -13);
    ctx.fillRect(stone.x + Math.cos(a) * r, stone.y + Math.sin(a) * r, unit * 0.09, unit * 0.07);
  }
}

export function drawAll(ctx, result, palette, unit, scale) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = palette.joint;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const stone of result.stones) drawStone(ctx, stone, palette, unit);
}
