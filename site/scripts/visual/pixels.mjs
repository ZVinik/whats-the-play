// List the pixels that differ between two screenshots inside a box: x,y and both colours.
// Usage: node pixels.mjs <a.png> <b.png> <x0> <y0> <x1> <y1> [tol]
import { readFileSync } from "node:fs";
import { decode } from "./png.mjs";

const [fa, fb, ...r] = process.argv.slice(2);
const [x0, y0, x1, y1, tol = 8] = r.map(Number);
const a = decode(readFileSync(fa), fa), b = decode(readFileSync(fb), fb);
const hex = (p, i) => "#" + [0, 1, 2].map(k => p.px[i + k].toString(16).padStart(2, "0")).join("");
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
  const i = (y * a.w + x) * a.bpp, j = (y * b.w + x) * b.bpp;
  if ([0, 1, 2].some(k => Math.abs(a.px[i + k] - b.px[j + k]) > tol)) console.log(x, y, hex(a, i), hex(b, j));
}
