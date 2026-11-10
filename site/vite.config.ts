import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vitest/config";

// The CSP is a build-only meta tag: Vite's dev server injects inline scripts, which this policy forbids.
// img-src allows only Scryfall's hosts, which CLAUDE.md's rule for card images depends on: card faces from
// cards.scryfall.io and the one card back (interact.ts CARD_BACK) from backs.scryfall.io.
// script-src and connect-src name Cloudflare's Web Analytics beacon, the only third-party script (compliance.md).
const CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' https://cards.scryfall.io https://backs.scryfall.io; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; form-action 'none'";

// One record feeds both dist/_headers (what Cloudflare Pages serves) and `vite preview`, so they cannot drift.
// frame-ancestors is header-only (browsers ignore it in a meta tag), hence not in CSP. HSTS has no preload so it can be undone.
const HEADERS: Record<string, string> = {
  "Content-Security-Policy": `${CSP}; frame-ancestors 'none'`,
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};

const csp: Plugin = {
  name: "csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
  ],
  generateBundle() {
    const lines = Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}\n`);
    this.emitFile({ type: "asset", fileName: "_headers", source: "/*\n" + lines.join("") });
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), csp],
  // Inlined data: assets would be blocked by img-src.
  build: { assetsInlineLimit: 0 },
  preview: { headers: HEADERS },
  // css: only plain .css files are processed, so ?raw imports of them return real text (by default Vitest blanks them, which hid
  // app.css from the source scans); the CSS of .svelte components (a ?svelte&type=style virtual module) is not injected into jsdom.
  test: { environment: "jsdom", css: { include: [/^[^?]*\.css(\?raw)?$/] } },
  // Svelte 5's mount() needs the browser build under Vitest; on Vite 6+ setting conditions replaces the defaults,
  // so it is set for tests only.
  ...(mode === "test" ? { resolve: { conditions: ["browser"] } } : {}),
}));
