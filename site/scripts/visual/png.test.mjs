// @vitest-environment node
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SIGNATURE, chunk, decode, diff, encode } from "./png.mjs";

// Non-square on purpose: a width/height swap in the decoder or the diff walks the wrong stride.
const W = 7, H = 5;

// A w*h RGB image from a pixel function; compare.mjs and crop.mjs rely on this round trip being lossless.
function image(w, h, at = () => [10, 20, 30]) {
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(at(x, y), (y * w + x) * 3);
  return { w, h, rgb };
}
const load = ({ w, h, rgb }) => decode(encode(w, h, rgb));

// A PNG as Edge writes it: every row gets its own filter type (0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth), so the
// decoder's reconstruction of each is pinned. bpp 3 is colour type 2 (RGB), bpp 4 is colour type 6 (RGBA).
function filtered(w, h, bpp, px, filters) {
  const stride = w * bpp, raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const f = filters[y % filters.length];
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const at = (xx, yy) => (xx < 0 || yy < 0 ? 0 : px[yy * stride + xx]);
      const a = at(x - bpp, y), up = at(x, y - 1), c = at(x - bpp, y - 1);
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      raw[y * (stride + 1) + 1 + x] = (px[y * stride + x] - pred) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = bpp === 4 ? 6 : 2;
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("png", () => {
  it("round-trips pixels", () => {
    const img = image(W, H, (x, y) => [x * 30, y * 50, (x * y * 7) % 256]);
    const got = load(img);
    expect([got.w, got.h, got.bpp]).toEqual([W, H, 3]);
    expect(got.px.equals(img.rgb)).toBe(true);
  });

  for (const [bpp, name] of [[3, "RGB"], [4, "RGBA"]]) {
    it(`decodes ${name} rows filtered None, Sub, Up, Average and Paeth`, () => {
      const px = Buffer.alloc(W * H * bpp);
      for (let i = 0; i < px.length; i++) px[i] = (i * 37 + (i % W) * 11 + 5) & 255;
      const got = decode(filtered(W, H, bpp, px, [0, 1, 2, 3, 4]));
      expect([got.w, got.h, got.bpp]).toEqual([W, H, bpp]);
      expect(got.px.equals(px)).toBe(true);
    });
  }

  it("names the file in a decode error", () => {
    const bad = filtered(2, 2, 3, Buffer.alloc(12), [0]);
    bad[8 + 8 + 9] = 3; // IHDR colour type -> palette
    expect(() => decode(bad, "a.png")).toThrow(/a\.png: unsupported PNG colour type 3/);
  });
});

describe("diff", () => {
  const base = image(W, H);
  const change = (pts, ch, by) => image(W, H, (x, y) => {
    const p = [10, 20, 30];
    if (pts.some(([px, py]) => px === x && py === y)) p[ch] += by;
    return p;
  });

  it("finds nothing in identical images", () => {
    expect(diff(load(base), load(base), 8)).toEqual({ n: 0, box: null });
  });

  it("counts a known change and its bounding box", () => {
    expect(diff(load(base), load(change([[1, 2], [6, 4]], 0, 100)), 8)).toEqual({ n: 2, box: [1, 2, 6, 4] });
  });

  it("sees a change in G alone and in B alone", () => {
    expect(diff(load(base), load(change([[5, 3]], 1, 100)), 8)).toEqual({ n: 1, box: [5, 3, 5, 3] });
    expect(diff(load(base), load(change([[5, 3]], 2, 100)), 8)).toEqual({ n: 1, box: [5, 3, 5, 3] });
  });

  it("ignores a change within the tolerance", () => {
    expect(diff(load(base), load(change([[1, 2]], 0, 8)), 8).n).toBe(0);
    expect(diff(load(base), load(change([[1, 2]], 0, 9)), 8).n).toBe(1);
  });
});
