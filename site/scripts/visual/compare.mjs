// Pixel diff of two screenshot folders (as written by baseline.mjs).
// Usage: node compare.mjs <baseline dir> <after dir> [tolerance per channel, default 8]
// Prints, per image that differs: how many pixels differ by more than the tolerance and their bounding box.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { decode, diff } from "./png.mjs";

const [A, B, tolArg = "8"] = process.argv.slice(2), tol = +tolArg;
const load = f => decode(readFileSync(f), f);
let same = 0;
for (const size of readdirSync(A)) {
  if (!existsSync(join(B, size))) { console.log(`${size}: missing in ${B}`); continue; }
  for (const name of readdirSync(join(A, size)).filter(n => n.endsWith(".png"))) {
    const fb = join(B, size, name);
    if (!existsSync(fb)) { console.log(`${size}/${name}: missing`); continue; }
    const a = load(join(A, size, name)), b = load(fb);
    if (a.w !== b.w || a.h !== b.h) { console.log(`${size}/${name}: size ${a.w}x${a.h} -> ${b.w}x${b.h}`); continue; }
    const { n, box } = diff(a, b, tol);
    if (n) console.log(`${size}/${name}: ${n} px differ, box ${box[0]},${box[1]} .. ${box[2]},${box[3]}`); else same++;
  }
}
console.log(`${same} identical within tolerance ${tol}`);
