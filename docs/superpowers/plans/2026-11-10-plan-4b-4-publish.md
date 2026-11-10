# Plan 4b-4: First Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the 32 kept HOB puzzles live at whatstheplay.io, unindexed, deployed from the user's machine with Wrangler.

**Architecture:** `wtp puzzles` keeps writing every puzzle to `site/public/puzzles/` (dev and local play see all 43). A release is three commands: `npm run build` (copies all 43 into `site/dist/puzzles/`), `wtp publish` (replaces `site/dist/puzzles/` with only the kept puzzles and their index), `npm run deploy` (a `predeploy` guard refuses a `dist` that still holds a hidden puzzle, then `wrangler pages deploy`). Hosting headers (CSP, noindex) are emitted into `dist/_headers` by the existing `csp` Vite plugin from the one CSP constant, so the meta tag, the header and `vite preview` can't drift.

**Tech Stack:** Python 3.12 (pipeline, pytest), Svelte 5 + Vite 8 + Vitest 5 (site), Wrangler 4.160.0 (new, dev only), Cloudflare Pages.

**Spec:** [docs/superpowers/specs/2026-11-10-plan-4b-4-publish-design.md](../specs/2026-11-10-plan-4b-4-publish-design.md)

## Global Constraints

- Published: the 43 HOB puzzles minus HOB-005, 008, 010, 028, 034, 035, 038, 039, 041, 042, 043 (32). HOB-026 and every 2 stay.
- No set code in source (CLAUDE.md): the hidden IDs live only in the data file `docs/publish/hidden.json`; tests use `TST`.
- Tests never read `data/` or the real `site/public/puzzles/`.
- Files are written LF (`_write_lf`, or `write_bytes` for copies).
- Published puzzle files contain no 17Lands identifier; `wtp publish` refuses any file containing 32 consecutive hex digits, either case (a draft ID's shape). Checked 2026-11-10: none of the 43 contains one.
- Dependencies pinned exactly; Wrangler is the only new one, a devDependency, `4.160.0` (checked on npm 2026-11-10). No `@types/node`: site tests that need Node APIs are plain `.mjs` (svelte-check doesn't type-check them), and the 404 page is read with Vite's `?raw`.
- No feedback link. **Cloudflare Web Analytics on, Bot Fight Mode off** (user, 2026-11-10; docs/compliance.md, CLAUDE.md). The CSP becomes, exactly: `default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' https://cards.scryfall.io https://backs.scryfall.io; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; form-action 'none'`. No other third-party script, and no other script Cloudflare injects (Bot Fight Mode's JavaScript detections are served from `/cdn-cgi/challenge-platform/`, which `script-src 'self'` would let through). No `robots.txt` (user, 2026-11-10): noindex is the header alone. Wrangler's telemetry off.
- Every public page shows the Fan Content notice verbatim (CLAUDE.md), including the 404 page.
- Deploying, creating the Pages project and attaching the domain each need the user's explicit go-ahead (CLAUDE.md). Implementers never run `wrangler` against the account.

## Review Focus

- **A build run after publish ships all 43.** `vite build` re-copies `public/puzzles/`; the `predeploy` guard must fail on a hidden ID's file in `dist/puzzles/` (Task 2 test `refuses a hidden puzzle`).
- **Stale files in the output.** A puzzle hidden since the last publish must not survive in `dist/puzzles/`; publish recreates `dist/puzzles/` from scratch (Task 1 test `test_publish_drops_stale_files`).
- **A typo in the hidden list** (`HOB-05`) would silently publish the puzzle meant to be hidden; publish fails when a hidden ID matches no puzzle file (Task 1 test `test_publish_refuses_an_unknown_hidden_id`).
- **A missing puzzle on Pages returns the app with status 200** (Pages treats a site without `404.html` as a single-page app), so a hidden puzzle's URL shows a JSON parse error instead of "not found". A static `404.html` makes it a real 404 (Task 2 test `the build ships 404.html with the notice`; Gate check).
- **A stray file in `public/` ships.** Vite copies all of `public/`; the guard allows only a fixed list of top-level entries and no `*.map` anywhere (Task 2 test `refuses a stray file`).
- **frame-ancestors is ignored in a meta tag**; it must be in the `_headers` CSP (Task 2 test `build emits _headers`).

---

### Task 1: The hidden list and `wtp publish`

**Files:**
- Create: `docs/publish/hidden.json`
- Modify: `pipeline/src/wtp/cli.py`: new `_publish` after `_puzzles` (~line 544–599); its subparser beside `puzzles` in `main` (~line 710–725). Reuse `_write_lf` (~line 512). The index-writing lines at the end of `_puzzles` (~593–598) move into a helper both use.
- Test: `pipeline/tests/test_cli.py`, beside `test_grade_writes_grade_and_index` (~line 1101); reuse its fixture style (`build_puzzle(synthetic_row(), synthetic_graph(), synthetic_oracle(), name)`).

**Interfaces:**
- Produces: `python -m wtp publish --puzzles DIR --hidden FILE --out DIR` (exit 0 on success, 1 on refusal with a one-line reason on stderr, nothing written on refusal). `--puzzles` defaults to `site/public/puzzles`, `--out` to `site/dist/puzzles`, `--hidden` to `docs/publish/hidden.json` (all via `paths.repo_root()`).
- Produces: `docs/publish/hidden.json`, an object `{puzzle_id: reason}`. Task 2's guard reads its keys.
- Produces: `_write_index(folder: Path, ids: list[str]) -> None`: writes `folder/index.json` as `[{"id": i, "grade": <file's grade or None>}]` for `sorted(ids)`, read back from each `folder/{i}.json`. `_puzzles` calls it with the IDs it globbed, and `_grade` (~line 634, which writes the same index from its in-memory grades) calls it too, after writing the files, so there is one index writer.

- [ ] **Step 1: Write the hidden list.** Eleven entries, each reason `"graded 1 by the user (docs/grades/HOB.json)"`, for the IDs in Global Constraints. Write it LF.

- [ ] **Step 2: Write the failing tests** in `test_cli.py`. A helper writes `TST-001`, `TST-002`, `TST-003` puzzle files (each with an `int` `grade` set on the dict) and an `index.json` listing all three into `tmp_path / "src"`.

```python
def test_publish_writes_only_kept_puzzles(tmp_path, capsys):
    src, out, hidden = publish_fixture(tmp_path, hide={"TST-002": "graded 1"})
    assert main(["publish", "--puzzles", str(src), "--hidden", str(hidden), "--out", str(out)]) == 0
    assert sorted(p.name for p in out.iterdir()) == ["TST-001.json", "TST-003.json", "index.json"]
    assert (out / "TST-001.json").read_bytes() == (src / "TST-001.json").read_bytes()
    index = json.loads((out / "index.json").read_text())
    assert [e["id"] for e in index] == ["TST-001", "TST-003"] and all("grade" in e for e in index)
    assert "2 of 3" in capsys.readouterr().out
    assert all(b"\r" not in p.read_bytes() for p in out.iterdir())

def test_publish_drops_stale_files(tmp_path):
    # out already holds TST-002.json and an old index.json: both replaced, TST-002 gone

def test_publish_refuses_an_unknown_hidden_id(tmp_path):
    # hide={"TST-02": ...} -> exit 1, out not created

def test_publish_refuses_a_17lands_id(tmp_path):
    # TST-003.json gets "note": "0047785e08644353a335cc204db5a344" -> exit 1, stderr names TST-003, out not created
    # the uppercase form is refused too

def test_publish_accepts_scryfall_uuids(tmp_path):
    # a kept file holding only hyphenated UUIDs ("a1b2c3d4-e5f6-...") publishes, exit 0
```

- [ ] **Step 3: Run them to verify they fail.** Run: `.venv/Scripts/python -m pytest pipeline/tests/test_cli.py -k publish -v`. Expected: FAIL (`invalid choice: 'publish'`).

- [ ] **Step 4: Implement `_publish(args) -> int` and `_write_index`.** Order: read hidden keys; list `--puzzles/*.json` except `index.json`; refuse unknown hidden IDs; read each kept file's bytes and refuse `re.search(rb"[0-9a-fA-F]{32}", ...)`; only then recreate the out folder from scratch (`shutil.rmtree` if it exists, then `mkdir(parents=True)`: it is gitignored build output holding only files publish and Vite wrote), copy kept bytes, `_write_index`. Print `published {kept} of {total} puzzles ({hidden} hidden) to {out}`. Refuse with a `print(..., file=sys.stderr)` and `return 1`.

- [ ] **Step 5: Run the tests.** Run: `.venv/Scripts/python -m pytest pipeline/tests/test_cli.py -v`. Expected: all pass, including the existing `test_puzzles_*` and `test_grade_*`.

- [ ] **Step 6: Commit** (the pre-commit hook runs ruff, pyright and pytest).

```bash
git add docs/publish/hidden.json pipeline/src/wtp/cli.py pipeline/tests/test_cli.py
git commit -m "feat(pipeline): wtp publish writes only the kept puzzles"
```

---

### Task 2: Hosting files, the deploy guard and Wrangler

**Files:**
- Modify: `site/vite.config.ts` (the `CSP` constant and `csp` plugin, lines 7–16; add `preview.headers`).
- Create: `site/public/404.html`, `site/scripts/check-release.mjs`, `site/scripts/check-release.test.mjs` (Vitest's default include matches `.mjs`).
- Modify: `site/package.json` (devDependency, `predeploy` / `deploy` scripts), `site/package-lock.json` (via `npm install`).
- Modify: `site/README.md` (new "Releasing" section after "Running the site").
- Test: `site/src/test/csp.test.ts` (extend), `site/scripts/check-release.test.mjs` (new).

**Interfaces:**
- Consumes: `docs/publish/hidden.json` (Task 1), keys only.
- Produces: `dist/_headers`, exactly:

```
/*
  Content-Security-Policy: <CSP>; frame-ancestors 'none'
  X-Robots-Tag: noindex
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
```

  where `<CSP>` is the constant, changed to the policy in Global Constraints (the existing test's `CSP` literal changes with it). The meta tag stays (local `vite preview` and a misconfigured host still get the policy); `preview.headers` serves the same headers. HSTS has no `preload`, so it can be undone.
- Produces: `export function releaseProblems(dist, hiddenFile)` returning a list of problem strings, in `check-release.mjs` (empty = fine). Run as a script (`import.meta.main`), it resolves `dist` and `docs/publish/hidden.json` from `import.meta.url` (not the cwd) and exits 1 printing the problems. Problems: `_headers` missing; `puzzles/index.json` missing; a hidden ID's file present in `puzzles/`; a `*.json` in `puzzles/` (other than the index) not listed in the index, or the reverse; a non-`.json` file in `puzzles/`; a top-level entry other than `index.html`, `404.html`, `_headers`, `assets/`, `puzzles/`; any `*.map` anywhere.
- Produces: npm scripts `"predeploy": "node scripts/check-release.mjs"` and `"deploy": "wrangler pages deploy dist --project-name whatstheplay --branch main --commit-dirty=true"`. Telemetry is turned off per user at the gate (`wrangler telemetry disable`), not in the script.

- [ ] **Step 1: Write the failing tests.**
  - In `csp.test.ts`, update the `CSP` literal to the Global Constraints policy (the meta-tag assertion then fails until the constant changes).
  - In `csp.test.ts`, in the existing in-memory build: `it("build emits _headers")` asserts the output has an asset `_headers` whose source equals the block above with the test's `CSP` literal; `it("the build ships 404.html with the notice")` imports `../../public/404.html?raw` (it is a static public file, so `copyPublicDir: false` keeps it out of the in-memory build) and asserts it contains the Fan Content notice verbatim (copy the sentence from `Credits.svelte`), a link to `/`, and no `<script` or `style`.
  - In `check-release.test.mjs` (`// @vitest-environment node`), each case builds a temp `dist` with `fs.mkdtempSync(path.join(os.tmpdir(), "wtp-"))` and a temp hidden file: `accepts a published dist` → `[]`; `refuses a hidden puzzle` (dist holds `TST-002.json`, hidden lists `TST-002`) → one problem naming `TST-002`; `refuses an unlisted file`; `refuses a missing index`; `refuses a missing _headers`; `refuses a stray file` (a top-level `notes.txt`, and separately `assets/index.js.map`).

- [ ] **Step 2: Run them to verify they fail.** Run: `npm --prefix site run check`. Expected: the new cases FAIL.

- [ ] **Step 3: Implement.** In the `csp` plugin add a `generateBundle` that `this.emitFile({ type: "asset", fileName: "_headers", source })`, with the headers built from one `HEADERS` record that `preview.headers` also uses (the CSP header value adds `frame-ancestors 'none'`). Write `404.html` (plain HTML, title "Not found", one line and a link back to `/`, the Fan Content notice; no scripts, no inline styles, no stylesheet needed), and `check-release.mjs` (node `fs` and `path` only).

- [ ] **Step 4: Add Wrangler.** Run: `npm --prefix site install --save-dev --save-exact wrangler@4.160.0`. Check `package.json` shows `"wrangler": "4.160.0"` and add the two scripts. Run `npm --prefix site audit` and report its output (a finding in a dev-only package is reported, not fixed, unless it reaches the build output). Do not run `wrangler` against the account.

- [ ] **Step 5: Write the README's "Releasing" section.** One-time: `npx --prefix site wrangler login`; the Pages project `whatstheplay` and the custom domain (done once at the gate, with the user). Each release, from the repo root: `npm --prefix site run build`, then `python -m wtp publish`, then `npm --prefix site run deploy` (the guard refuses a dist built after publishing). Deploy only through `npm run deploy`: a bare `wrangler pages deploy` skips the guard. Note that `site/public/puzzles/` still holds every puzzle for local play, and that the hidden list is `docs/publish/hidden.json`.

- [ ] **Step 6: Verify.** Run: `npm --prefix site run check` (all pass) and `npm --prefix site run build`, then check `site/dist/_headers` and `site/dist/404.html` exist. Then `.venv/Scripts/python -m wtp publish` and `node site/scripts/check-release.mjs` from `site/`: exit 0, `dist/puzzles` holds 32 puzzles and the index. Then `npm --prefix site run build` again and the guard: exit 1 naming the hidden IDs.

- [ ] **Step 7: Commit.**

```bash
git add site/vite.config.ts site/public/404.html site/scripts/check-release.mjs site/scripts/check-release.test.mjs site/package.json site/package-lock.json site/README.md site/src/test/csp.test.ts
git commit -m "feat(site): hosting headers, 404 page and a guarded Wrangler deploy"
```

---

### Task 3: Gate: the first deploy and the live check (controller and user)

Not an implementer task: every step touches the user's Cloudflare account and needs the user's go-ahead.

- [ ] **Step 1 (user):** `npx --prefix site wrangler login` (opens a browser), then `npx --prefix site wrangler telemetry disable`.
- [ ] **Step 2 (go-ahead):** `npx --prefix site wrangler pages project create whatstheplay --production-branch main`.
- [ ] **Step 3 (go-ahead):** build, `wtp publish`, `npm --prefix site run deploy`. Before deploying, list `site/dist` and check nothing stray is there. Note the `*.pages.dev` URL (it may carry a suffix if `whatstheplay` is taken).
- [ ] **Step 4 (user, dashboard):** Pages → whatstheplay → Custom domains → add `whatstheplay.io` (and `www.whatstheplay.io` if wanted). Turn on Web Analytics for the Pages project (automatic setup). Confirm off: Bot Fight Mode / JavaScript detections, Rocket Loader, Email Obfuscation, Zaraz. Turn on Always Use HTTPS.
- [ ] **Step 5: Live check** on `https://whatstheplay.io` (and the `pages.dev` URL until DNS is ready):
  - `curl -sI` the root: the CSP with `frame-ancestors 'none'`, `X-Robots-Tag: noindex`, `nosniff`, `no-referrer`, HSTS. `curl -sI http://whatstheplay.io` is a 301 to https. `curl -s` the root: no `/cdn-cgi/challenge-platform/` in the HTML; the only third-party script is `static.cloudflareinsights.com/beacon.min.js`.
  - `/puzzles/index.json` lists 32 IDs, none hidden; `/puzzles/HOB-005.json` is 404.
  - Headless Edge: the list shows 32 puzzles and the three credit lines; HOB-009 loads with card images and the card back drawn, plays to Lock in, and the console has no errors or CSP violations; the analytics beacon loads and its report request succeeds (if automatic setup injects something the CSP blocks, such as an inline script, switch to the manual snippet, an external `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon=…>` in `site/index.html`, its token being public, and redeploy with the user's go-ahead); a page view shows in the dashboard within a few minutes; `#/p/HOB-005` shows "Couldn't load".
- [ ] **Step 6:** Run `/security-review` over the branch before the PR.
- [ ] **Step 7:** Report the results to the user; on a pass, update the roadmap row and go on to the final review (workflow step 5).
