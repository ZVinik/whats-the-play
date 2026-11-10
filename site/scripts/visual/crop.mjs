// Stack the same crop from several screenshots, magnified, into one PNG to look at a diff box.
// Usage: node crop.mjs <out.png> <x0> <y0> <x1> <y1> <scale> <png>...
import { readFileSync, writeFileSync } from "node:fs";
import { decode, encode } from "./png.mjs";

const [out, ...rest] = process.argv.slice(2);
const [x0, y0, x1, y1, k] = rest.slice(0, 5).map(Number), files = rest.slice(5);
const W = (x1 - x0) * k, H = (y1 - y0) * k, gap = 6, TH = files.length * (H + gap);
const rgb = Buffer.alloc(TH * W * 3, 255); // white gaps between the crops
files.forEach((f, n) => {
  const p = decode(readFileSync(f), f);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ((y0 + Math.floor(y / k)) * p.w + x0 + Math.floor(x / k)) * p.bpp;
    p.px.copy(rgb, ((n * (H + gap) + y) * W + x) * 3, i, i + 3);
  }
});
writeFileSync(out, encode(W, TH, rgb));
