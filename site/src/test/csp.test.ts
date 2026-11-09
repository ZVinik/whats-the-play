// @vitest-environment node
import { build } from "vite";
import { expect, it } from "vitest";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cards.scryfall.io https://backs.scryfall.io; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

it("build adds the CSP", async () => {
  // Built in memory (write: false): no temp directory, and public/ (the generated puzzles) is not copied.
  const out = await build({ logLevel: "silent", mode: "production", build: { write: false, copyPublicDir: false } });
  const bundle = (Array.isArray(out) ? out[0] : out) as { output: { fileName: string; source?: string | Uint8Array }[] };
  // Vite writes the attribute HTML-escaped; the browser reads it back as the exact policy.
  const html = String(bundle.output.find((o) => o.fileName === "index.html")?.source).replaceAll("&#39;", "'");
  expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
  const scripts = html.match(/<script[^>]*>/g) ?? [];
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((s) => /\ssrc=/.test(s))).toBe(true);
  expect(html).not.toMatch(/<style/);
  // The display font is a bundled file: font-src falls back to default-src 'self', which a data: URL would break.
  const css = bundle.output.filter((o) => o.fileName.endsWith(".css")).map((o) => String(o.source)).join("");
  const faces = css.match(/@font-face\{[^}]*\}/g) ?? [];
  expect(faces.length).toBeGreaterThan(0);
  for (const face of faces) expect(face).toMatch(/url\("?\/assets\/[\w.-]+\.woff2"?\)/);
  expect(faces.join("")).not.toContain("data:");
  // The board's cards are sized to its width, so its height grows with its width: without a reserved scrollbar strip,
  // windows between the two heights loop (the scrollbar appears, the cards shrink, the page fits, it goes; a real puzzle at
  // a 921 px viewport). Pinned here because this is the shipped CSS (vitest blanks CSS imports); a headless sweep of
  // window sizes is what proved it.
  expect(css).toMatch(/html\{[^}]*scrollbar-gutter:stable/);
});
