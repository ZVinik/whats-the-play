# Deploying What's the Play?

How to put a new version of the site live at **https://whatstheplay.io**, by hand, from your own computer. The site is static files on Cloudflare Pages (project `whatstheplay`); nothing runs on a server.

A deploy is public the moment it finishes. Each one is your decision (CLAUDE.md); an assistant asks before running step 4.

## Before your first deploy on a computer

Do this once per computer (desktop, laptop, ...).

1. **Tools:** Node 24 (`node --version`), the repo's Python venv with the pipeline installed, and the site's dependencies:
   ```
   npm --prefix site ci
   ```
2. **Puzzle files:** they are generated, not in git. If `site/public/puzzles/` is empty on this computer, generate them (see `site/README.md`, "Running the site", step 2). Publishing refuses with "no puzzle files" until you do.
3. **Log Wrangler in, with Pages access only:**
   ```
   npx --prefix site wrangler login --scopes account:read user:read pages:write
   npx --prefix site wrangler telemetry disable
   ```
   The browser asks you to approve three permissions (plus "offline access", which Wrangler adds so you stay logged in). Don't approve the default `wrangler login` without `--scopes`: it asks for about 30, including running code on your account. The login is stored in your user profile, never in the repo.
4. **Check it:**
   ```
   npx --prefix site wrangler whoami
   ```
   It should list `user (read)`, `account (read)`, `pages (write)` and `offline_access`. A warning that other scopes are "missing" is expected.

## Every deploy

Run these from the repo root, in this order.

1. **Choose what's hidden.** `docs/publish/hidden.json` lists the puzzles that must not go public, each with a reason:
   ```json
   { "HOB-005": "graded 1 by the user (docs/grades/HOB.json)" }
   ```
   Every other puzzle in `site/public/puzzles/` is published. Commit changes to this file, so every computer hides the same puzzles.
2. **Build the site:**
   ```
   npm --prefix site run build
   ```
   This writes `site/dist/`. It copies *every* puzzle into `site/dist/puzzles/`, hidden ones included; the next step removes them.
3. **Publish the kept puzzles:**
   ```
   python -m wtp publish
   ```
   Expect `published 32 of 43 puzzles (11 hidden) to ...site\dist\puzzles`. It rebuilds `site/dist/puzzles/` from scratch with only the kept puzzles and their index. It refuses, and changes nothing, if a hidden ID matches no puzzle (a typo), if a puzzle contains something shaped like a 17Lands draft ID, if there are no puzzle files, or if the output folder holds anything but puzzle files.
4. **Deploy:**
   ```
   npm --prefix site run deploy
   ```
   It first runs a check (`site/scripts/check-release.mjs`) that refuses the upload if `site/dist` holds a hidden puzzle, a file missing from the index, a source map, or anything besides `index.html`, `404.html`, `_headers`, `assets/` and `puzzles/`. Then it uploads. Expect `Deployment complete!` and an address like `https://fda1b050.whatstheplay.pages.dev`.

**Always deploy with `npm --prefix site run deploy`.** Running `wrangler pages deploy` yourself skips the check.

If you rebuild after publishing, the check refuses (the build put every puzzle back): run step 3 again, then step 4.

## Check it's live

Give it a minute, then:

```
curl -sI https://whatstheplay.io/ | grep -iE "^(HTTP|content-security|x-robots)"
curl -s https://whatstheplay.io/puzzles/index.json | grep -o '"id"' | wc -l
curl -s -o /dev/null -w '%{http_code}\n' https://whatstheplay.io/puzzles/HOB-005.json
```

- The first shows `200`, the Content-Security-Policy and `x-robots-tag: noindex`.
- The second prints the number of published puzzles.
- The third, for any hidden puzzle, prints `404`.

Then open https://whatstheplay.io in a browser: the list shows the puzzles and the credits at the bottom, and a puzzle draws its cards.

## Undo a bad deploy

In the Cloudflare dashboard: **Workers & Pages → whatstheplay → Deployments**, find the last good deployment, open its **⋯** menu and choose **Rollback to this deployment**. It takes effect within a minute. Then fix the problem locally and deploy again.

## When something looks wrong

| What you see | What it means |
|---|---|
| `wtp publish`: "hidden ids with no puzzle file" | A typo in `hidden.json`, or this computer is missing that puzzle file. |
| `wtp publish`: "no puzzle files" | `site/public/puzzles/` is empty on this computer: generate the puzzles first. |
| The deploy check lists hidden puzzles or unlisted files | You built after publishing. Run `python -m wtp publish`, then deploy. |
| `522` errors for a few minutes after a deploy | Cloudflare is still spreading the new version. They clear on their own, usually within minutes. |
| Many requests for `/.env`, `/wp-login.php` and similar in the dashboard | Automated scanners, which probe every new site. They get the 404 page; there is nothing for them to find. |
| `beacon.min.js` blocked (`ERR_BLOCKED_BY_CLIENT`) in your browser | Your ad or tracker blocker. Visitors who block it aren't counted in Web Analytics; the site works the same. |
| Wrangler talks about "Cloudflare Workers" or writes a `wrangler.jsonc` | See "Wrangler and Workers" below. Delete the generated `wrangler.jsonc`, undo its `.gitignore` edit, and don't deploy that way. |

## How Cloudflare is set up

Set up 2026-11-10, in the dashboard. You only need this if something breaks or you rebuild the account.

- **Hosting:** a classic Pages project `whatstheplay`, production branch `main`, with custom domains `whatstheplay.io` and `www.whatstheplay.io`.
- **Redirects** (all one 301 hop to `https://whatstheplay.io`, keeping the path):
  - `whatstheplay.pages.dev`: an account-level **Bulk Redirect** (Rules → Bulk Redirects), with "Include subdomains" off, so each deploy's own address stays reachable.
  - `www.whatstheplay.io`: a **Redirect Rule** on the domain that matches exactly the hostname `www.whatstheplay.io`. A wildcard that also matches the bare domain sends the site into a redirect loop.
  - `http://`: **Always Use HTTPS** (domain → SSL/TLS → Edge Certificates).
- **Web Analytics:** a site for the domain `whatstheplay.io` with automatic setup. Keep the Pages project's own Web Analytics toggle **off**: it registers the `pages.dev` name, and reports from whatstheplay.io then fail with 404.
- **Off on purpose** (docs/compliance.md): Bot Fight Mode, Rocket Loader, Zaraz.
- **Headers** (security policy, noindex, HSTS) are not dashboard settings: they ship with the site in `site/dist/_headers`, generated from `site/vite.config.ts`.

## Wrangler and Workers

Wrangler 4.160, when it sees it's being run by an AI agent and the Pages project doesn't exist yet, quietly turns "create a Pages project" into a deploy on Cloudflare Workers. On 2026-11-10 it generated a `wrangler.jsonc` that would have uploaded all of `site/` (source and every puzzle, hidden ones included); only the Pages-only login stopped it. The project was then created with `--force`, which opts out. Now that the project exists, Wrangler never redirects Pages commands, so normal deploys need no flag.

Moving the site to Workers is planned for the release that adds daily puzzles.
