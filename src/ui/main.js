import { PATTERNS, renderPattern, fromImageData, toSVG } from '../engine/index.js';
import { PALETTES, drawStone, drawAll } from './draw.js';
import { STRINGS } from './i18n.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), slab = $('slab'), status = $('status');
const settled = $('settled').getContext('2d');
const falling = $('falling').getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const FORMATS = { wide: [3840, 2160], phone: [1440, 3120], square: [2400, 2400] };
const LONG_SIDE = 1300; // mask resolution, in engine pixels
const LAY_MS = 3400, DROP_MS = 260;

const state = { pattern: 'copacabana', text: '', size: 15, palette: 'classic', format: 'screen', seed: 7, lang: null };
let image = null, invert = false;
let result = null, stoneSize = state.size, scale = 1, worker = null, frame = 0, statusTimer = 0;

/* ---------- state in the address, so a pavement can be shared ---------- */

function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (Object.hasOwn(PATTERNS, q.get('p') ?? '')) state.pattern = q.get('p');
  if (q.has('t')) state.text = q.get('t').slice(0, 24);
  if (Object.hasOwn(PALETTES, q.get('c') ?? '')) state.palette = q.get('c');
  if (q.get('f') === 'screen' || Object.hasOwn(FORMATS, q.get('f') ?? '')) state.format = q.get('f');
  const size = Number(q.get('s')), seed = Number(q.get('n'));
  if (size >= 10 && size <= 26) state.size = Math.round(size);
  if (Number.isInteger(seed) && seed > 0) state.seed = seed;
  state.lang = STRINGS[q.get('l')] ? q.get('l') : navigator.language?.startsWith('pt') ? 'pt' : 'en';
}

function writeHash() {
  const q = new URLSearchParams({ p: state.pattern, s: state.size, c: state.palette, f: state.format, n: state.seed, l: state.lang });
  if (state.text.trim() && !image) q.set('t', state.text.trim());
  history.replaceState(null, '', '#' + q);
}

/* ---------- mask: what is dark and what is light ---------- */

function maskSize() {
  const [w, h] = FORMATS[state.format] ?? [stage.clientWidth, stage.clientHeight];
  const k = LONG_SIDE / Math.max(w, h);
  return [Math.max(64, Math.round(w * k)), Math.max(64, Math.round(h * k))];
}

function cover(ctx, img, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
}

// Every way to put `pieces` on `count` lines, keeping their order.
function arrangements(pieces, count) {
  if (count === 1) return [[pieces.join('').trim()]];
  const all = [];
  for (let i = 1; i <= pieces.length - count + 1; i++) {
    const first = pieces.slice(0, i).join('').trim();
    for (const rest of arrangements(pieces.slice(i), count - 1)) all.push([first, ...rest]);
  }
  return all;
}

const LINE_HEIGHT = [0.42, 0.27, 0.2, 0.155]; // largest letters for 1 to 4 lines, as a share of the height
const LETTER = 4.5; // letters need about this many stones of height to be read
const MIN_STONE = 8;

// Picks the line breaks that allow the largest letters.
function fitText(ctx, text, w, h) {
  const measured = new Map();
  const width = (line) => {
    if (!measured.has(line)) measured.set(line, ctx.measureText(line).width / 100);
    return measured.get(line);
  };
  ctx.font = font(100);
  const best = (pieces) => {
    let found = { px: 0, lines: [] };
    for (let n = 1; n <= Math.min(4, pieces.length); n++) for (const lines of arrangements(pieces, n)) {
      const px = Math.min(h * LINE_HEIGHT[n - 1], (w * 0.86) / Math.max(...lines.map(width)));
      if (px > found.px) found = { px, lines };
    }
    return found;
  };
  const words = text.split(/\s+/).map((word) => ' ' + word);
  const whole = best(words);
  if (whole.px >= LETTER * MIN_STONE) return whole;
  // One very long word on a narrow screen: break it rather than shrink it away.
  const broken = best(words.flatMap((word) => word.match(/\s?\S{1,8}/gu)));
  return broken.px > whole.px ? broken : whole;
}

const font = (px) => `800 ${px}px "Barlow SC", sans-serif`;

// Returns the mask and the stone size to lay it with: long texts need smaller stones.
function buildMask(w, h) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (image) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    cover(ctx, image, w, h);
    return { mask: fromImageData(ctx.getImageData(0, 0, w, h).data, w, h, { threshold: 128, invert }), unit: state.size };
  }
  const pattern = renderPattern(state.pattern, w, h, {});
  const text = state.text.trim();
  if (!text) return { mask: pattern, unit: state.size };

  // Text sits in a light field, with the pattern running above and below it.
  const { px, lines } = fitText(ctx, text, w, h);
  const unit = Math.min(state.size, Math.max(MIN_STONE, px / LETTER));
  ctx.font = font(px);
  const lead = px * 0.98;
  const field = Math.min(h * 0.86, lead * lines.length + px * 0.62);
  const top = Math.round((h - field) / 2), bottom = Math.round(top + field);
  const line = Math.max(6, unit * 0.75);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, top, w, line);
  ctx.fillRect(0, bottom - line, w, line);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * lead + px * 0.35));
  const mask = fromImageData(ctx.getImageData(0, 0, w, h).data, w, h, { threshold: 128 });
  mask.set(pattern.subarray(0, top * w), 0);
  mask.set(pattern.subarray(bottom * w), bottom * w);
  return { mask, unit };
}

/* ---------- laying ---------- */

function say(text, ms = 0) {
  clearTimeout(statusTimer);
  status.textContent = text;
  if (ms) statusTimer = setTimeout(() => { status.textContent = ''; }, ms);
}

function fitSlab(w, h) {
  const k = Math.min(stage.clientWidth / w, stage.clientHeight / h);
  const cssW = w * k, cssH = h * k, dpr = Math.min(devicePixelRatio || 1, 2);
  slab.style.width = cssW + 'px';
  slab.style.height = cssH + 'px';
  for (const ctx of [settled, falling]) {
    ctx.canvas.width = Math.round(cssW * dpr);
    ctx.canvas.height = Math.round(cssH * dpr);
  }
  scale = settled.canvas.width / w;
}

function lay({ animate = true } = {}) {
  writeHash();
  worker?.terminate();
  const t = STRINGS[state.lang];
  const [width, height] = maskSize();
  const { mask, unit } = buildMask(width, height);
  const mine = worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  say(t.sorting + '…');
  worker.onmessage = ({ data }) => {
    if (mine !== worker) return;
    if (data.type === 'progress') return say(`${t.sorting}… ${Math.min(99, Math.round(data.value * 100))}%`);
    worker.terminate();
    worker = null;
    if (data.type === 'error') return say(t.failed, 5000);
    result = data.result;
    stoneSize = unit;
    fitSlab(result.width, result.height);
    describe();
    say(`${result.stones.length.toLocaleString(t.locale)} ${t.done}`, LAY_MS + 800);
    if (animate && !reduced.matches) play(); else redraw();
  };
  worker.onerror = () => say(t.failed, 5000);
  worker.postMessage({
    mask, width, height, seed: state.seed,
    stones: Math.round((width * height) / unit ** 2), iterations: 20,
  });
}

function redraw() {
  cancelAnimationFrame(frame);
  frame = 0;
  if (!result) return;
  clearFalling();
  drawAll(settled, result, PALETTES[state.palette], stoneSize, scale);
}

function clearFalling() {
  falling.setTransform(1, 0, 0, 1, 0, 0);
  falling.clearRect(0, 0, falling.canvas.width, falling.canvas.height);
}

function play() {
  cancelAnimationFrame(frame);
  const palette = PALETTES[state.palette];
  const queue = [...result.stones].sort((a, b) => a.order - b.order);
  settled.setTransform(1, 0, 0, 1, 0, 0);
  settled.fillStyle = palette.joint;
  settled.fillRect(0, 0, settled.canvas.width, settled.canvas.height);
  settled.setTransform(scale, 0, 0, scale, 0, 0);
  let next = 0, start = 0;
  const step = (now) => {
    start ||= now;
    const t = now - start;
    while (next < queue.length && queue[next].order * LAY_MS + DROP_MS <= t) drawStone(settled, queue[next++], palette, stoneSize);
    clearFalling();
    for (let i = next; i < queue.length && queue[i].order * LAY_MS < t; i++) {
      const s = queue[i];
      const p = (t - s.order * LAY_MS) / DROP_MS;
      const k = 1 + 0.7 * (1 - p) ** 3;
      falling.setTransform(scale * k, 0, 0, scale * k, scale * s.x * (1 - k), scale * s.y * (1 - k));
      falling.globalAlpha = Math.min(1, p * 2.5);
      drawStone(falling, s, palette, stoneSize);
    }
    falling.globalAlpha = 1;
    frame = next < queue.length ? requestAnimationFrame(step) : 0;
  };
  frame = requestAnimationFrame(step);
}

/* ---------- swapping stones by hand ---------- */

function inside(p, x, y) {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
}

let brush = null, lastPoint = null;
function swapAt(event) {
  const box = falling.canvas.getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * result.width;
  const y = ((event.clientY - box.top) / box.height) * result.height;
  const from = lastPoint ?? [x, y];
  const steps = Math.max(1, Math.ceil(Math.hypot(x - from[0], y - from[1]) / (stoneSize / 2)));
  // The brush is a little wider than a point, so it does not slip through the joints.
  const r = stoneSize * 0.3;
  for (let i = 1; i <= steps; i++) {
    const px = from[0] + ((x - from[0]) * i) / steps, py = from[1] + ((y - from[1]) * i) / steps;
    const near = result.stones.filter((s) => Math.abs(s.x - px) < stoneSize * 2 && Math.abs(s.y - py) < stoneSize * 2);
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const stone = near.find((s) => inside(s.points, px + dx, py + dy));
      if (!stone) continue;
      brush ??= stone.tone ? 0 : 1;
      if (stone.tone === brush) continue;
      stone.tone = brush;
      drawStone(settled, stone, PALETTES[state.palette], stoneSize);
    }
  }
  lastPoint = [x, y];
}
falling.canvas.addEventListener('pointerdown', (e) => {
  if (!result || e.button) return;
  if (frame) redraw();
  brush = lastPoint = null;
  falling.canvas.setPointerCapture(e.pointerId);
  swapAt(e);
});
falling.canvas.addEventListener('pointermove', (e) => { if (lastPoint) swapAt(e); });
for (const type of ['pointerup', 'pointercancel']) falling.canvas.addEventListener(type, () => { lastPoint = null; });

/* ---------- export ---------- */

function save(blob, extension) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `calcada-${image ? STRINGS[state.lang].imageFile : state.pattern}.${extension}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function savePNG() {
  if (!result) return;
  const t = STRINGS[state.lang];
  say(t.saving + '…');
  await new Promise((r) => setTimeout(r, 30));
  const [w, h] = FORMATS[state.format] ?? [result.width * (3840 / LONG_SIDE), result.height * (3840 / LONG_SIDE)].map(Math.round);
  const canvas = new OffscreenCanvas(w, h);
  drawAll(canvas.getContext('2d'), result, PALETTES[state.palette], stoneSize, Math.max(w / result.width, h / result.height));
  save(await canvas.convertToBlob({ type: 'image/png' }), 'png');
  say('');
}

function saveSVG() {
  if (!result) return;
  const p = PALETTES[state.palette];
  const css = (c) => `rgb(${c.join(',')})`;
  save(new Blob([toSVG(result, { light: css(p.light), dark: css(p.dark), joint: p.joint }, { scale: 1 })], { type: 'image/svg+xml' }), 'svg');
}

/* ---------- panel ---------- */

const patternName = (id) => STRINGS[state.lang].patterns[id] ?? PATTERNS[id].name;

function describe() {
  const t = STRINGS[state.lang];
  falling.canvas.setAttribute('aria-label', image ? t.imageLabel : `${t.label} ${patternName(state.pattern)}${state.text.trim() ? ': ' + state.text.trim() : ''}`);
}

function fillSelect(select, options, value) {
  select.replaceChildren(...Object.entries(options).map(([id, name]) => new Option(name, id, false, id === value)));
}

function renderPanel() {
  const t = STRINGS[state.lang];
  document.documentElement.lang = t.locale;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
  for (const el of document.querySelectorAll('[data-ph]')) el.placeholder = t[el.dataset.ph];
  for (const el of document.querySelectorAll('[data-name]')) el.textContent = patternName(el.dataset.name);
  fillSelect($('palette'), t.palettes, state.palette);
  fillSelect($('format'), t.formats, state.format);
  $('lang').textContent = t.other;
  $('lang').lang = state.lang === 'pt' ? 'en' : 'pt-BR';
  $('text').value = state.text;
  $('size').value = state.size;
  $('invert').hidden = $('drop-image').hidden = !image;
  $('pick').hidden = $('text').hidden = !!image;
  $('invert').setAttribute('aria-pressed', invert);
  describe();
}

function buildPatterns() {
  $('patterns').replaceChildren(...Object.keys(PATTERNS).map((id) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'pattern', value: id, checked: id === state.pattern });
    const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 100 });
    const name = document.createElement('span');
    name.dataset.name = id;
    const ctx = canvas.getContext('2d');
    // Rendered large, shown small: gives smooth edges and the real proportions.
    const big = renderPattern(id, 960, 600, {});
    const data = ctx.createImageData(160, 100);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 160; x++) {
      let dark = 0;
      for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) dark += big[(y * 6 + j) * 960 + x * 6 + i];
      const k = dark / 36, o = (y * 160 + x) * 4;
      for (let c = 0; c < 3; c++) data.data[o + c] = 236 - k * 190;
      data.data[o + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    label.append(input, canvas, name);
    return label;
  }));
}

let pending = 0;
const later = (ms) => { clearTimeout(pending); pending = setTimeout(lay, ms); };

$('plate').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(pending); lay(); });
$('patterns').addEventListener('change', (e) => { state.pattern = e.target.value; image = null; renderPanel(); lay(); });
$('text').addEventListener('input', (e) => { state.text = e.target.value; if (image) { image = null; renderPanel(); } later(500); });
$('size').addEventListener('input', (e) => { state.size = Number(e.target.value); later(250); });
$('palette').addEventListener('change', (e) => { state.palette = e.target.value; writeHash(); redraw(); });
$('format').addEventListener('change', (e) => { state.format = e.target.value; lay(); });
$('lay').addEventListener('click', () => { state.seed = 1 + Math.floor(Math.random() * 99999); lay(); });
$('png').addEventListener('click', savePNG);
$('svg').addEventListener('click', saveSVG);
$('lang').addEventListener('click', () => { state.lang = state.lang === 'pt' ? 'en' : 'pt'; writeHash(); renderPanel(); });
$('link').addEventListener('click', async () => {
  const t = STRINGS[state.lang];
  try { await navigator.clipboard.writeText(location.href); say(t.copied, 2000); } catch { say(t.copyFailed, 4000); }
});
$('pick').addEventListener('click', () => $('image').click());
$('invert').addEventListener('click', () => { invert = !invert; renderPanel(); lay(); });
$('drop-image').addEventListener('click', () => { image = null; invert = false; renderPanel(); lay(); });

async function useImage(file) {
  if (!file) return;
  try { image = await createImageBitmap(file); } catch { return say(STRINGS[state.lang].badImage, 5000); }
  renderPanel();
  lay();
}
$('image').addEventListener('change', (e) => { useImage(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); useImage(e.dataTransfer.files[0]); });

let laidFor = [0, 0], resizing = 0;
addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    const size = [stage.clientWidth, stage.clientHeight];
    // Mobile browsers resize when the address bar hides; that is not worth a new pavement.
    if (size[0] === laidFor[0] && Math.abs(size[1] - laidFor[1]) < 120) return;
    laidFor = size;
    if (state.format === 'screen') lay({ animate: false });
    else if (result) { fitSlab(result.width, result.height); redraw(); }
  }, 250);
});

readHash();
buildPatterns();
renderPanel();
laidFor = [stage.clientWidth, stage.clientHeight];
document.fonts.load('800 40px "Barlow SC"', 'ç').finally(() => lay());
