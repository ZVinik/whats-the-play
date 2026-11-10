# What's the Play? site

Svelte 5 + Vite + TypeScript. `npm run dev` to work on it, `npm run check` (svelte-check, then vitest) and `npm run build` before committing; `npm run preview` serves the build.

## Running the site

From the repo root:

1. `npm --prefix site ci` installs the pinned dependencies.
2. `python -m wtp puzzles --set HOB --from data/expert-lines/<run>/HOB-all.jsonl --held-up` writes the puzzle files to `site/public/puzzles/`. `--held-up` starts Forge to price the plays held up at each end.
3. `npm --prefix site run dev` serves the site with live reload. Or run `npm --prefix site run build`, then `npm --prefix site run preview` (http://localhost:4173), to serve the build under the same Content-Security-Policy the real site ships.

## Releasing

One-time (done 2026-11-10): `npx --prefix site wrangler login --scopes account:read user:read pages:write` (Pages only; Wrangler adds `offline_access` itself), `npx --prefix site wrangler telemetry disable`, the Cloudflare Pages project `whatstheplay`, and the custom domain. The Cloudflare side, set in the dashboard:

- **Hosting is classic Pages.** Wrangler 4.160, when it detects an AI agent and the project doesn't exist yet, silently turns `pages project create` into a Workers deploy with a generated `wrangler.jsonc` (it pointed at all of `site/`, hidden puzzles included). The project was created with `--force` to opt out; now that it exists, Pages commands are never redirected. Moving to Workers is planned with the daily-update release.
- **Web Analytics is a site for the domain `whatstheplay.io`** (automatic setup, injected only for browsers, reports to `/cdn-cgi/rum` on the site). The Pages project's own Web Analytics toggle stays off: it registers the `pages.dev` hostname, and the beacon's reports from the custom domain then 404.
- **Redirects:** a Bulk Redirect sends `whatstheplay.pages.dev` (not its per-deploy subdomains) to `https://whatstheplay.io`, and a Redirect Rule on the zone sends exactly `www.whatstheplay.io` there (a wildcard that also matches the bare domain loops). Always Use HTTPS is on; Bot Fight Mode, Rocket Loader and Zaraz are off (docs/compliance.md).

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
