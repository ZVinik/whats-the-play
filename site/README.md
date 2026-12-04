# What's the Play? site

Svelte 5 + Vite + TypeScript. `npm run dev` to work on it, `npm run check` (svelte-check, then vitest) and `npm run build` before committing; `npm run preview` serves the build.

The design system (tokens, pieces, the dev-only `/style.html`) is in [docs/design-system.md](../docs/design-system.md).

## Running the site

From the repo root:

1. `npm --prefix site ci` installs the pinned dependencies.
2. `python -m wtp puzzles --set HOB --from data/expert-lines/<run>/HOB-all.jsonl --held-up` writes the puzzle files to `site/public/puzzles/`. `--held-up` starts Forge to price the plays held up at each end.
3. `npm --prefix site run dev` serves the site with live reload. Or run `npm --prefix site run build`, then `npm --prefix site run preview` (http://localhost:4173), to serve the build under the same Content-Security-Policy the real site ships.

## Releasing

The step-by-step runbook (first-time setup on a computer, each deploy, checks, rollback, troubleshooting, how Cloudflare is set up) is [docs/deploying.md](../docs/deploying.md). In short, from the repo root: `npm --prefix site run build`, then `python -m wtp publish`, then `npm --prefix site run deploy`, which runs the release check (`scripts/check-release.mjs`) before uploading. Deploy only through `npm run deploy`: a bare `wrangler pages deploy` skips the check. `site/public/puzzles/` still holds every puzzle for local play; the hidden list is `docs/publish/hidden.json`.

## Font

The display face (headings, life totals, the phase button) is **Grenze Bold** by Omnibus-Type, under the SIL Open Font License 1.1. `src/assets/fonts/Grenze-Bold.woff2` is the upstream web font, unmodified (no subsetting or conversion), with its licence beside it in `src/assets/fonts/OFL.txt`.

- Source: https://github.com/Omnibus-Type/Grenze, `fonts/webfonts/Grenze-Bold.woff2` and `OFL.txt`
- Pinned commit: `2af38b2f951f5d2d601825c896c2be9b8b282092`

Body text uses the system sans stack.

## Browser floor

Board's `.side --w` uses CSS `round()`, which needs Chrome and Edge 125+, Firefox 118+, Safari 15.4+. `--w` is an unregistered custom property, so an older browser keeps the declaration and Card's `var(--w, 6rem)` substitutes an invalid value: the card's width and `--h` become invalid and battlefield cards lose their size.
