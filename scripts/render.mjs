// Usage: node scripts/render.mjs <pattern> <out.svg> [--stones N] [--width N] [--height N] [--seed N] [--iterations N]
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PATTERNS, renderPattern, layStones, toSVG } from '../src/engine/index.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    stones: { type: 'string', default: '6000' },
    width: { type: 'string', default: '1200' },
    height: { type: 'string', default: '750' },
    seed: { type: 'string', default: '1' },
    iterations: { type: 'string', default: '20' },
  },
});
const [id, out] = positionals;
if (!PATTERNS[id] || !out) {
  console.error(`usage: node scripts/render.mjs <${Object.keys(PATTERNS).join('|')}> <out.svg>`);
  process.exit(1);
}
const opts = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)]));
if (Object.values(opts).some((n) => !Number.isInteger(n) || n < 0) || !opts.width || !opts.height) {
  console.error('options must be positive integers');
  process.exit(1);
}

const start = performance.now();
const mask = renderPattern(id, opts.width, opts.height);
const result = layStones({ ...opts, mask });
writeFileSync(out, toSVG(result));
console.log(`${out}: ${result.stones.length} stones in ${((performance.now() - start) / 1000).toFixed(2)}s`);
