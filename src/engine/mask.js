// RGBA pixels to a tone mask: dark pixels become 1. Transparency counts as white.
export function fromImageData(data, width, height, { threshold = 128, invert = false } = {}) {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    const alpha = data[p + 3] / 255;
    const luma = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    const dark = luma * alpha + 255 * (1 - alpha) < threshold;
    mask[i] = dark !== invert ? 1 : 0;
  }
  return mask;
}
