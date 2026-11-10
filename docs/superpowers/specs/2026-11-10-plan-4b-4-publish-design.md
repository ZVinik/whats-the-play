# Plan 4b-4: first release (select, publish, hosting) — short design

Approved by the user 2026-11-10. 4b part 2 from the [roadmap](../../roadmap.md).

## Intent

Get a first version of the site live at **whatstheplay.io** so the user can start collecting feedback. The site isn't advertised: the user points particular people to it, and they give feedback to the user directly, naming a puzzle by the ID in its URL (`#/p/HOB-009`).

## Decided (user, 2026-11-10)

- **The whole set, not a daily puzzle.** The site opens on the list of puzzles, as now. A daily puzzle is for later.
- **The 43 HOB puzzles we have, minus the 11 the user graded 1** (docs/grades/HOB.json): HOB-005, 008, 010, 028, 034, 035, 038, 039, 041, 042, 043. That leaves **32**. HOB-026 (the user disagrees with the expert) and every 2 stay. The 500-turn run's 190 pinned turns wait for a later release.
- **No feedback channel on the site.** No form, email link or issue link.
- **Deploy from the user's machine with Wrangler** (approach A below). The domain is already registered on Cloudflare.

## Approaches

The repo is private and the puzzle files are generated on the user's machine with Forge (gitignored), so Cloudflare can't build them itself.

- **A. Wrangler from the user's machine (chosen).** Publish the kept puzzles into the site, build, `wrangler pages deploy`. Each deploy is one command the user approves (CLAUDE.md: deploys need a go-ahead each time). Costs one pinned dev dependency and a one-time `wrangler login` (token in the user's profile, never the repo).
- **B. Drag the built folder into Cloudflare's dashboard.** No dependency, but a manual step that is easy to get wrong (a stale build).
- **C. Cloudflare builds from GitHub.** Commit the published puzzles (e.g. a `release` branch); every push deploys. Gives a history of what was live, but puts generated JSON in git, gives Cloudflare access to the private repo, and makes a push a deploy.

**Long term the user wants daily, automatic updates and expects C.** Switching A → C later is under an hour: the publish step, cut list, headers and noindex carry over; only the deploy command changes. Forge runs only on the user's machine (CLAUDE.md), so any daily job runs there whichever way it deploys. A cheaper route to "one a day", for that later release: publish a batch with a date per puzzle and have the site show today's, so a deploy is needed only per batch.

## What gets built

1. **Select and publish.** A committed list of hidden puzzle IDs, each with its reason (Claude's call: an explicit list, not a rule over the grades file, so what's hidden is readable in one place and the user can edit it). A `wtp publish` step writes exactly the kept puzzle files and an index of them to the folder the build ships, so a hidden or stale file can never be deployed. It fails if a puzzle file contains anything that looks like a 17Lands identifier (a 32-hex draft ID) (Claude's call: a cheap guard on CLAUDE.md's no-player-link rule).
2. **Headers for hosting.** The Content-Security-Policy moves from the build's meta tag to a Pages `_headers` file, same policy plus `frame-ancestors 'none'`; `vite preview` serves the same headers so local checks match the real site. Search engines are told not to index with `X-Robots-Tag: noindex` (Claude's proposal, user agreed). No `robots.txt` (user, 2026-11-10, after the plan review): a Disallow would stop crawlers from fetching the page and so from ever seeing the noindex. **Cloudflare Web Analytics on, Bot Fight Mode off** (user, 2026-11-10; the decision and its sources are in docs/compliance.md): the CSP allows the analytics beacon and nothing else new.
3. **Deploy.** Wrangler pinned as a dev dependency, an npm script for the deploy, and a README section: login once, publish, build, deploy. The user creates the Pages project and attaches whatstheplay.io (and www) in Cloudflare's dashboard, or Claude does it through Wrangler with the user's go-ahead.
4. **Check on the live site** (the gate). With the user's go-ahead for the first deploy: the list shows 32 puzzles; the Fan Content notice and the Scryfall and 17Lands credits show on the list and on a puzzle; the CSP and noindex headers are served; the analytics beacon loads with no CSP violation; card images and card backs load; the console is clean; a hidden puzzle's URL fails.

## Non-goals

A daily puzzle, the 500-turn run's puzzles, a feedback form, accounts, analytics beyond Cloudflare Web Analytics, bot protection, Git-integrated builds, a favicon or other UI polish.

## Left to the builder

Where the published folder lives and how the build picks it up; the hidden list's path and format (set-agnostic, no set code in source); Wrangler's version; whether the deploy script runs the build itself.
