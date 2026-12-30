import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PATTERNS, createRng, distanceField, directionField, fromImageData, layStones, renderPattern, toSVG,
} from '../src/engine/index.js';
import { coverage, edgeAlignment, exactTone, lay, pointsOf, polygonArea, toneFidelity } from '../scripts/metrics.mjs';

const layouts = new Map(Object.keys(PATTERNS).map((id) => [id, null]));
const layout = (id) => {
  if (!layouts.get(id)) layouts.set(id, lay(id));
  return layouts.get(id);
};
const percent = (v) => `${(v * 100).toFixed(2)}%`;

function assertStones(result) {
  for (const stone of result.stones) {
    const pts = pointsOf(stone.points);
    assert.ok(pts.length >= 4 && pts.length <= 7, `${pts.length} vertices`);
    const turns = pts.map(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length];
      const [cx, cy] = pts[(i + 2) % pts.length];
      return (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    });
    assert.ok(turns.every((t) => t > -1e-6) || turns.every((t) => t < 1e-6), 'not convex');
    assert.ok(Math.abs(polygonArea(pts)) > 0);
    for (const [x, y] of pts) {
      assert.ok(x >= -1e-6 && x <= result.width + 1e-6 && y >= -1e-6 && y <= result.height + 1e-6, 'outside canvas');
    }
    assert.ok(stone.shade >= 0 && stone.shade <= 1 && stone.order >= 0 && stone.order <= 1);
    assert.ok(stone.tone === 0 || stone.tone === 1);
    assert.ok(Number.isFinite(stone.x) && Number.isFinite(stone.y) && Number.isFinite(stone.angle));
  }
}

for (const id of Object.keys(PATTERNS)) {
  test(`criterion 1: stones keep their colour (${id})`, (t) => {
    const { result } = layout(id);
    const { mean, worst } = toneFidelity(result.stones, exactTone(id, result.width, result.height));
    t.diagnostic(`mean ${percent(mean)}, worst stone ${percent(worst)}`);
    assert.ok(mean >= 0.97);
    assert.ok(worst >= 0.9);
  });

  test(`criterion 2: coverage and overlap (${id})`, (t) => {
    const { result } = layout(id);
    const { covered, overlap } = coverage(result);
    t.diagnostic(`covered ${percent(covered)}, overlap ${percent(overlap)}`);
    assert.ok(covered >= 0.78 && covered <= 0.94);
    assert.ok(overlap < 0.01);
  });

  test(`stone shape contract (${id})`, () => {
    const { result } = layout(id);
    assert.ok(Math.abs(result.stones.length - 6000) <= 60, `${result.stones.length} stones`);
    assertStones(result);
    for (let i = 1; i < result.stones.length; i++) assert.ok(result.stones[i].order > result.stones[i - 1].order);
  });
}

test('criterion 3: 6000 stones, 1200x750, 20 iterations in under 6 s', (t) => {
  const { seconds } = lay('copacabana', { seed: 3 });
  t.diagnostic(`${seconds.toFixed(2)} s`);
  assert.ok(seconds < 6);
});

for (const id of ['copacabana', 'rossio']) {
  test(`criterion 4: stones follow the curve (${id})`, (t) => {
    const { angle, edge, stones } = edgeAlignment(id, layout(id).result);
    t.diagnostic(`angle ${angle.toFixed(1)} deg, facing edge ${edge.toFixed(1)} deg over ${stones} stones`);
    assert.ok(stones > 500);
    assert.ok(angle < 15);
    assert.ok(edge < 15);
  });
}

test('criterion 6: the render script writes a valid SVG', () => {
  const dir = mkdtempSync(join(tmpdir(), 'calcada-'));
  try {
    const out = join(dir, 'out.svg');
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/render.mjs', import.meta.url)), 'copacabana', out]);
    const svg = readFileSync(out, 'utf8');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1200" height="750" viewBox="0 0 1200 750">/);
    assert.ok(svg.trimEnd().endsWith('</svg>'));
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    const paths = [...svg.matchAll(/<path fill="#[0-9a-f]{6}" d="((?:M[-\d. ]+(?:L[-\d. ]+){3,6}Z)+)"\/>/g)];
    assert.equal(paths.length, svg.split('<path').length - 1);
    assert.ok(paths.reduce((n, p) => n + p[1].split('Z').length - 1, 0) > 5900);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('same seed and data give identical stones, another seed does not', () => {
  const run = (seed) => lay('escama', { width: 400, height: 300, stones: 800, seed }).result;
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(7), run(8));
  const a = createRng(5);
  const b = createRng(5);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('repeating patterns have no seam', () => {
  for (const [id, pattern] of Object.entries(PATTERNS)) {
    if (id === 'estrela') continue;
    for (let i = 0; i < 2000; i++) {
      const u = ((i * 0.6180339) % 1) + 0.000123;
      const v = ((i * 0.4142135) % 1) + 0.000321;
      const tone = pattern.sample(u, v);
      assert.equal(pattern.sample(u + 1, v), tone, `${id} along u`);
      assert.equal(pattern.sample(u, v + 1), tone, `${id} along v`);
      assert.equal(pattern.sample(u - 3, v - 2), tone, `${id} negative`);
    }
  }
});

test('patterns keep their proportions on a tall phone canvas', () => {
  for (const id of Object.keys(PATTERNS)) {
    const tall = renderPattern(id, 600, 1300, {});
    const tone = exactTone(id, 600, 1300);
    for (let y = 3; y < 1300; y += 97) {
      for (let x = 3; x < 600; x += 41) assert.equal(tall[y * 600 + x], tone(x + 0.5, y + 0.5), id);
    }
    const share = tall.reduce((a, b) => a + b, 0) / tall.length;
    assert.ok(share > 0.03 && share < 0.97, `${id} ${share}`);
  }
  const { result } = lay('copacabana', { width: 600, height: 1300, stones: 4000 });
  assertStones(result);
  assert.ok(coverage(result).covered >= 0.78);
});

test('distance field matches brute force and direction follows a diagonal', () => {
  const w = 40;
  const h = 30;
  const rng = createRng(9);
  const mask = Uint8Array.from({ length: w * h }, () => (rng() < 0.04 ? 1 : 0));
  const dist = distanceField(mask, w, h);
  for (let i = 0; i < mask.length; i++) {
    let best = Infinity;
    for (let j = 0; j < mask.length; j++) {
      if (mask[j] !== mask[i]) best = Math.min(best, Math.hypot((j % w) - (i % w), Math.floor(j / w) - Math.floor(i / w)));
    }
    assert.ok(Math.abs(dist[i] - (best - 0.5)) < 1e-4);
  }
  const size = 120;
  const slope = Math.tan((30 * Math.PI) / 180);
  const half = Uint8Array.from({ length: size * size }, (_, i) =>
    Math.floor(i / size) - 60 > slope * ((i % size) - 60) ? 1 : 0,
  );
  const angle = directionField(distanceField(half, size, size), size, size)[60 * size + 60];
  const error = angle - Math.PI / 6;
  assert.ok(Math.abs(error - Math.round(error / (Math.PI / 2)) * (Math.PI / 2)) < 0.09, `${angle}`);
});

test('image data becomes a mask, with transparency read as white', () => {
  const data = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 100, 100, 100, 255]);
  assert.deepEqual([...fromImageData(data, 4, 1)], [1, 0, 0, 1]);
  assert.deepEqual([...fromImageData(data, 4, 1, { invert: true })], [0, 1, 1, 0]);
  assert.deepEqual([...fromImageData(data, 4, 1, { threshold: 50 })], [1, 0, 0, 0]);
});

test('edge cases: single colour, thin strokes, one stone, progress', () => {
  const blank = new Uint8Array(300 * 200);
  const progress = [];
  const plain = layStones({ mask: blank, width: 300, height: 200, stones: 500, onProgress: (p) => progress.push(p) });
  assertStones(plain);
  assert.ok(coverage(plain).covered >= 0.78);
  assert.equal(progress.at(-1), 1);
  assert.deepEqual(progress, [...progress].sort((a, b) => a - b));

  // Lines much thinner than a stone must not produce broken polygons.
  const thin = Uint8Array.from(blank, (_, i) => (i % 300) % 40 < 3 ? 1 : 0);
  assertStones(layStones({ mask: thin, width: 300, height: 200, stones: 500 }));
  assertStones(layStones({ mask: blank, width: 300, height: 200, stones: 1 }));
  assert.throws(() => layStones({ mask: blank, width: 10, height: 10 }), /mask length/);
});

test('toSVG accepts hex and rgb() palettes, scales, and escapes text', () => {
  const { result } = lay('xadrez', { width: 200, height: 200, stones: 200 });
  const svg = toSVG(result, { light: 'rgb(232,228,218)', dark: '#222', joint: '#a89c84' }, { scale: 2 });
  assert.match(svg, /width="400" height="400" viewBox="0 0 200 200"/);
  assert.doesNotMatch(svg, /rgb\(/);
  assert.ok(new Set(svg.match(/fill="#[0-9a-f]{6}"/g)).size > 6, 'shade should vary the colours');
  assert.doesNotMatch(toSVG(result, { joint: '"><script>' }), /<script>/);
});
