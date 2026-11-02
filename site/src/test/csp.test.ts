// @vitest-environment node
import { build } from "vite";
import { expect, it } from "vitest";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cards.scryfall.io; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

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
});
