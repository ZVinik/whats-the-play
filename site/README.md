# What's the Play? site

Svelte 5 + Vite + TypeScript. `npm run dev` to work on it, `npm run check` (svelte-check, then vitest) and `npm run build` before committing; `npm run preview` serves the build.

## Running the site

From the repo root:

1. `npm --prefix site ci` installs the pinned dependencies.
2. `python -m wtp puzzles --set HOB --from data/expert-lines/<run>/HOB-all.jsonl --held-up` writes the puzzle files to `site/public/puzzles/`. `--held-up` starts Forge to price the plays held up at each end.
3. `npm --prefix site run dev` serves the site with live reload. Or run `npm --prefix site run build`, then `npm --prefix site run preview` (http://localhost:4173), to serve the build under the same Content-Security-Policy the real site ships.

## Releasing

One-time (done at the gate with the user): `npx --prefix site wrangler login`, the Cloudflare Pages project `whatstheplay`, and the custom domain.

Each release, from the repo root:

1. `npm --prefix site run build`
2. `python -m wtp publish` replaces `site/dist/puzzles/` with the kept puzzles and an index.
3. `npm --prefix site run deploy`; its `predeploy` guard (`scripts/check-release.mjs`) refuses a dist that holds a hidden puzzle, an unlisted file, source maps or stray files. It also refuses a build made after publishing, which copies every puzzle back in.

Deploy only through `npm run deploy`: a bare `wrangler pages deploy` skips the guard. `site/public/puzzles/` still holds every puzzle for local play; the hidden list is `docs/publish/hidden.json`.

## Font

The display face (headings, life totals, the phase button) is **Grenze Bold** by Omnibus-Type, under the SIL Open Font License 1.1. `src/assets/fonts/Grenze-Bold.woff2` is the upstream web font, unmodified (no subsetting or conversion), with its licence beside it in `src/assets/fonts/OFL.txt`.

- Source: https://github.com/Omnibus-Type/Grenze, `fonts/webfonts/Grenze-Bold.woff2` and `OFL.txt`
- Pinned commit: `2af38b2f951f5d2d601825c896c2be9b8b282092`

Body text uses the system sans stack.
