// @vitest-environment node
import { describe, expect, it } from "vitest";
import { decode, diff, encode } from "./png.mjs";

// A w*h RGB image from a pixel function; compare.mjs and crop.mjs rely on this round trip being lossless.
function image(w, h, at = () => [10, 20, 30]) {
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(at(x, y), (y * w + x) * 3);
  return { w, h, rgb };
}
const load = ({ w, h, rgb }) => decode(encode(w, h, rgb));

describe("png", () => {
  it("round-trips pixels", () => {
    const img = image(5, 4, (x, y) => [x * 40, y * 60, (x * y) % 256]);
    const got = load(img);
    expect([got.w, got.h, got.bpp]).toEqual([5, 4, 3]);
    expect(got.px.equals(img.rgb)).toBe(true);
  });
});

describe("diff", () => {
  const base = image(6, 6);
  const change = (pts, by) => image(6, 6, (x, y) => pts.some(([px, py]) => px === x && py === y) ? [10 + by, 20, 30] : [10, 20, 30]);

  it("finds nothing in identical images", () => {
    expect(diff(load(base), load(base), 8)).toEqual({ n: 0, box: null });
  });

  it("counts a known change and its bounding box", () => {
    expect(diff(load(base), load(change([[1, 2], [4, 3]], 100)), 8)).toEqual({ n: 2, box: [1, 2, 4, 3] });
  });

  it("ignores a change within the tolerance", () => {
    expect(diff(load(base), load(change([[1, 2]], 8)), 8).n).toBe(0);
    expect(diff(load(base), load(change([[1, 2]], 9)), 8).n).toBe(1);
  });
});
