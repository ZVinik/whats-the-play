// Minimal 8-bit PNG codec for the visual tools: Edge's screenshots are RGB or RGBA, non-interlaced, so zlib is all
// that's needed. compare, crop and pixels share this decoder; crop alone needs encode.
import { deflateSync, inflateSync } from "node:zlib";

export const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function decode(b, name = "PNG") {
  let p = 8, w, h, ct;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString("ascii", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9];
      if (d[8] !== 8 || d[12]) throw new Error(`${name}: unsupported PNG (need 8-bit, not interlaced)`);
    } else if (type === "IDAT") idat.push(d);
    p += 12 + len;
  }
  if (ct !== 6 && ct !== 2) throw new Error(`${name}: unsupported PNG colour type ${ct}`);
  const bpp = ct === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, up = y ? px[row - stride + x] : 0, c = x >= bpp && y ? px[row - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[row + x] = v & 255;
    }
  }
  return { w, h, bpp, px };
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const chunk = (type, d) => {
  const len = Buffer.alloc(4), sum = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), d]);
  len.writeUInt32BE(d.length); sum.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, sum]);
};

// rgb: w*h*3 bytes, filter 0 on every row.
export function encode(w, h, rgb) {
  const img = Buffer.alloc(h * (w * 3 + 1)), ihdr = Buffer.alloc(13);
  for (let y = 0; y < h; y++) rgb.copy(img, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(img)), chunk("IEND", Buffer.alloc(0))]);
}

// Pixels whose R, G or B differs by more than tol, with their bounding box. Images must be the same size.
export function diff(a, b, tol) {
  let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const i = (y * a.w + x) * a.bpp, j = (y * b.w + x) * b.bpp;
    if (Math.abs(a.px[i] - b.px[j]) > tol || Math.abs(a.px[i + 1] - b.px[j + 1]) > tol || Math.abs(a.px[i + 2] - b.px[j + 2]) > tol) {
      n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return { n, box: n ? [x0, y0, x1, y1] : null };
}
