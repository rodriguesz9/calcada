const DEFAULT = { light: '#e9e4d8', dark: '#2f2d2b', joint: '#a89f8f' };
const SHADES = 7;

// Lightens or darkens a hex or rgb() colour. Other CSS colours are left untouched.
function tint(color, amount) {
  let rgb;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  const fn = /^rgb\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*\)$/i.exec(color);
  if (hex) {
    const full = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  } else if (fn) rgb = fn.slice(1).map(Number);
  else return color;
  const channel = (v) => Math.max(0, Math.min(255, Math.round(v + amount)));
  return `#${rgb.map((v) => channel(v).toString(16).padStart(2, '0')).join('')}`;
}

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** palette: { light, dark, joint }. Each stone's shade varies its colour slightly. */
export function toSVG(result, palette = {}, { scale = 1 } = {}) {
  const colors = { ...DEFAULT, ...palette };
  const { width, height, stones } = result;
  // One path per colour keeps the file small.
  const paths = new Map();
  for (const stone of stones) {
    const level = Math.min(SHADES - 1, Math.floor(stone.shade * SHADES)) - (SHADES - 1) / 2;
    const fill = tint(stone.tone ? colors.dark : colors.light, level * 5);
    let d = '';
    for (let i = 0; i < stone.points.length; i += 2) {
      d += `${i ? 'L' : 'M'}${+stone.points[i].toFixed(2)} ${+stone.points[i + 1].toFixed(2)}`;
    }
    paths.set(fill, (paths.get(fill) ?? '') + d + 'Z');
  }
  const body = [...paths].map(([fill, d]) => `<path fill="${escape(fill)}" d="${d}"/>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${+(width * scale).toFixed(2)}" height="${+(height * scale).toFixed(2)}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="${escape(colors.joint)}"/>
${body}
</svg>
`;
}
