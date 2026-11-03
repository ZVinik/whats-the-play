import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vitest/config";

// The CSP is a build-only meta tag: Vite's dev server injects inline scripts, which this policy forbids.
// img-src allows only Scryfall's hosts, which CLAUDE.md's rule for card images depends on: card faces from
// cards.scryfall.io and the one card back (interact.ts CARD_BACK) from backs.scryfall.io.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cards.scryfall.io https://backs.scryfall.io; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

const csp: Plugin = {
  name: "csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
  ],
};

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), csp],
  // Inlined data: assets would be blocked by img-src.
  build: { assetsInlineLimit: 0 },
  test: { environment: "jsdom" },
  // Svelte 5's mount() needs the browser build under Vitest; on Vite 6+ setting conditions replaces the defaults,
  // so it is set for tests only.
  ...(mode === "test" ? { resolve: { conditions: ["browser"] } } : {}),
}));
