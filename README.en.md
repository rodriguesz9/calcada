# Calçada

Portuguese pavement in the browser, laid stone by stone. Pick a pattern, type a name or use an image.

[Leia em português](README.md) | **[Open the page](https://rodriguesz9.github.io/calcada/#l=en)**

![Stones being laid until they form the Copacabana waves and the word Calçada](docs/calcada.webp)

## What you can do

- Use six patterns: Copacabana, Rossio, Triangles, Scales, Star and Checkers.
- Write up to 24 characters or use an image. The image never leaves your computer.
  Long texts use smaller stones so they stay readable.
- Drag with a mouse or finger across the stones to swap their colour.
- Download a PNG (3840 x 2160 wallpaper, phone, square) or an SVG.
- Copy a link that rebuilds the same stones. Images and hand-swapped stones are not part of the link.

## How it works

A paver starts at the outline of the drawing and follows the curve inwards. The program does something similar:

1. **Drawing.** The pattern, text or image becomes a map of light and dark stone.
2. **Direction.** For every point it finds the distance to the nearest border and which way that border runs.
3. **Stones.** Sites are seeded in rows parallel to the borders, then relaxed for 20 rounds with a Voronoi
   diagram under a Manhattan metric rotated to the border direction. That is why stones come out nearly
   square and follow the curve.
4. **Cutting.** Each region becomes a polygon with 4 to 7 sides, inset for the joint and cut at the colour border.
   In the tests, on average at least 97% of each stone's area sits on its own colour.

It builds on Alejo Hausner's [*Simulating Decorative Mosaics*](https://doi.org/10.1145/383259.383327)
(SIGGRAPH 2001). The code is written from scratch with no libraries, and runs in a Web Worker so the page stays responsive.

## Run it locally

Browsers do not load modules straight from a file, so serve the folder:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. With Node 22 or newer, nothing to install:

```sh
npm test
npm run render -- copacabana waves.svg --stones 6000
```

## Licence

Code under [MIT](LICENSE). [Barlow](https://github.com/jpt/barlow) typeface under the [SIL OFL 1.1](assets/BARLOW-OFL.txt).
