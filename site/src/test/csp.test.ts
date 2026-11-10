// @vitest-environment node
import { build } from "vite";
import { expect, it } from "vitest";
import page404 from "../../public/404.html?raw";

const CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' https://cards.scryfall.io https://backs.scryfall.io; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; form-action 'none'";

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

it("build emits _headers", async () => {
  const out = await build({ logLevel: "silent", mode: "production", build: { write: false, copyPublicDir: false } });
  const bundle = (Array.isArray(out) ? out[0] : out) as { output: { fileName: string; source?: string | Uint8Array }[] };
  const headers = bundle.output.find((o) => o.fileName === "_headers");
  expect(String(headers?.source)).toBe(
    `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'none'
  X-Robots-Tag: noindex
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
`,
  );
});

it("the build ships 404.html with the notice", () => {
  expect(page404).toContain(
    "What's the Play? is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.",
  );
  expect(page404).toContain('href="/"');
  expect(page404).not.toContain("<script");
  expect(page404).not.toContain("style");
});
