# Working on What's the Play? with Claude

How the user and Claude work together. It lives in the repo, not in Claude's per-computer memory, so it is the same on every computer. A lasting preference or rule goes here (card and data facts go in [pipeline-notes.md](pipeline-notes.md)). Reference docs hold current rules, not history: how a rule came about belongs in the plan, the PR comment or [roadmap-archive.md](roadmap-archive.md) (user, 2026-12-03).

## The user

- Software developer: comfortable with technical detail; wants pros and cons, cost estimates, and a recommendation rather than a menu. Measure costs before choosing.
- New to coding with orchestrators and agent workflows.
- Strong Magic: The Gathering Limited player. Can judge whether a board is interesting or obvious and catches rules subtleties, so ask them to review Magic judgment calls rather than deciding alone.

## How plans run

1. **Write each detailed plan just before it starts**, with superpowers:writing-plans, on its own branch: in the main checkout, or in a worktree with its own venv (see Parallel lanes). Split oversized plans into sub-plans, with outlines in [roadmap.md](roadmap.md). Update the roadmap whenever a plan starts or lands.
   - **Each plan states its weight (user, 2026-12-05).** *Heavy* is steps 2 to 5 as written. *Light* is for work an automatic check proves: refactors with identical-output comparisons, tidy-ups, small site fixes covered by unit tests. A light plan gets the technical plan review only, one implementer per bundle of tasks with no per-task review, the controller reading the gate's output itself, stops only at gates, and one final senior-engineer review. Any task that touches grading, rules handling, puzzle selection or Magic wording is heavy, inside a light plan too, and keeps its review and the Limited specialist. The user still interrogates every plan and approves every merge. Why: review effort belongs where a test can't judge; on mechanically checked work it was most of the cost and most of the waiting.
2. **The user interrogates the plan**: expect hard questions about edge cases and other sets. Then **two independent reviewer subagents** check it before any code: a technical one and a **Limited specialist** for the Magic judgment calls.
   - **Each task names its code locations**: the files and functions it changes or reads, with approximate line numbers, checked against the code when the plan is written. The controller re-checks them before dispatch, since earlier tasks shift lines. Implementers read those parts, not whole files.
   - **Location searches go to a cheap subagent (trial from plan 8c, user, 2026-12-05):** while writing a plan, an Explore agent on Haiku or Sonnet finds the locations and returns file, function and line range only; Opus then reads just those ranges to confirm them. Why: the bulk reading stays out of the long, expensive controller session, and nothing goes into the plan unverified.
3. **Execute subagent-driven**: one implementer per task, a review after each. **Stop after each task's review** and at every measurement or audit gate.
   - **Bundle small related tasks**: two or more tasks that touch the same files go to one implementer and one review, so the startup (~30K tokens) and file reads are paid once. Never bundle across a stop point or gate.
   - **New chats**: at each stop point, Claude says whether to continue in this chat or start a new one, with a reason. The ledger (`.superpowers/sdd/<plan>/progress.md`) carries everything across. Recommend a new chat after a measurement or audit gate, or once the chat has grown long; not for every task (user, 2026-10-30).
   - **Every brief caps its report (user, 2026-12-05):** it ends with the shape and size of the answer, e.g. "under 300 words: verdict, each issue as file:line plus one line, no file contents". Why: a report stays in the controller's context and is re-sent on every later turn.
   - **Log tokens per dispatch (trial for plan 8c, user, 2026-12-05):** the ledger records each dispatch's `subagent_tokens` (role, model, task). At the plan's end, total them by role (plan review, implementer, task review, final review) so the next cost change is chosen from numbers.
   - **Models**: implementers and per-task reviewers run on Sonnet (`model: "sonnet"` on the dispatch). Plan reviews, Limited-specialist reviews and the final whole-branch review stay on Opus. If a Sonnet implementer gets stuck or a review finds it misread the task, re-dispatch that task on Opus.
4. **When the user steps away, run autonomously**: record rulings in the ledger instead of stopping; stop only for destructive or outward-facing actions. Mid-plan amendments (tasks added from measurements) get the same two separate reviewers.
5. **Final whole-branch review in two parts**: a senior-engineer code review and a Limited-specialist review. Then a joint review with the user on real examples before push and PR (`wtp show` of pinned turns; for UI plans, the user's look at the site).
6. **Ship by PR.** Post the rulings and deferred minors as a PR comment, so they outlive the ledger. **One PR per plan (user, 2026-11-10):** the roadmap's "merged" line goes into the plan's own PR as its last commit, written once the user says it's ready to merge; no follow-up PR just for the roadmap. **Merging is asked for separately, every time (user, 2026-11-11):** Claude opens the PR, then asks "Merge PR #N now?" and waits for a yes to that question before running `gh pr merge`. A message that mentions merging alongside other steps ("merge and open PR") is not that yes. Why: on plan 5c Claude merged PR #22 on such a message, and the user hadn't meant it as the go-ahead.

**Parallel lanes (user, 2026-12-05).** Site work and pipeline work share no files or test runners, so a site plan and a pipeline plan can run at once, each in its own chat. The second lane goes in a worktree (`git worktree add ../Magic_Trainer-<name> -b <branch> main`) with its own setup: `python -m venv .venv` and `pip install -e "pipeline[dev]"` (the pre-commit hook needs a `.venv` in the checkout it runs in, and this one points at the worktree's own `src`); `npm --prefix site ci` for site work; for the dev server or screenshots, a **copy** of the main checkout's `site/public/puzzles/` (never a link, per CLAUDE.md). Remove a worktree only with `python -m wtp remove-worktree`. Lanes multiply token spend, so at most one runs heavy at a time.

Every helper or Java task brief says: read [forge-helper/NOTES.md](../forge-helper/NOTES.md) (the index first) before searching Forge source, and add findings under the right NOTES.md topic, tagged with the plan and task, before reporting.

**Why:** the user wants decisions visible, real-data checks, and nothing silently guessed.

## Habits

**Safety**

- **Large downloads:** before any download over a few MB (a 17Lands replay file is ~179 MB), name it and its size and get a yes. To inspect a file's shape, fetch a bounded slice (an HTTP Range of a few hundred KB).
- **Branches:** merged branches are kept on purpose since the 2026-10-26 data loss; don't offer to delete them. Never delete branches or data without an explicit go-ahead.
- **Ledgers are kept, not deleted (user, 2026-11-10).** A plan's `.superpowers/sdd/<plan>/` folder can hold screenshot baselines worth keeping (5a's: about 1.3 GB, the "before" for later UI plans). Don't delete a ledger as cleanup. If one ever needs removing, list its contents and sizes first and get an explicit go-ahead for exactly what goes. The screenshot tools live in `site/scripts/visual/`.
- **Permission prompts back up the go-ahead rules (user, 2026-12-05).** `.claude/settings.json` makes Claude Code ask before merging a PR, force-pushing, deleting a branch, changing the repo's settings or deploying, and refuses `wrangler pages deploy` outright (it skips the release check). Why: CLAUDE.md is advice the model usually follows; the PR #22 merge showed "usually" isn't enough. The rules match command text, so a differently spelled command can slip past: the CLAUDE.md rules still apply in full.
- **Directories that may hold links:** list the reparse points before deleting any (worktrees: see CLAUDE.md).

**UI work**

- **A UI task has a visual reference and a screenshot check (user, 2026-11-02).** The brief names its reference (`docs/mockups/`), and the implementer and controller look at screenshots of real puzzles (headless Edge) beside it before the user does. Why: 4a's board passed every test and was still an unstyled white page.
- **Screenshots and layout-stability runs only for large UI changes (user, 2026-11-09):** new views, layout changes and gates. A small fix is checked by unit tests alone; a screenshot pass costs about an hour.
- **Between gates, site checks are targeted (user, 2026-11-10).** A fix re-runs `reveal.mjs`, `stability.mjs` or `fit.mjs` only on the puzzles and window sizes where its failure showed, plus one passing control. All 43 puzzles at every size run once per gate. If a full run then fails where the targeted one passed, the targeted set was chosen badly; say so.
- **Reveal and wording checks use a real two-sided line, beat by beat (user, 2026-11-09).** Print a table, one row per beat (heading, facts, You lines, Expert lines), for real puzzles where the user's line differs from the expert's, and check it against the stated rule in chat before the user opens the site. Never a lock-in with no plays: one empty side hides most bugs.

**Pipeline runs**

- **Find the foreseeable blockers before a long run (user, 2026-11-29).** Before any run of an hour or more, list what it will meet that the pipeline can't yet do (the set's mechanics and the board states they create, and why the last run's turns stopped). Fix or knowingly defer each, and say what the run should show.
- **Full sample runs only at gates (user, 2026-10-30).** The 50-turn samples (`expert-lines`, `--jobs 6`) measure yield, so they run only at a plan's measurement and audit steps and for the final numbers. Between tasks, re-run only the turns a change can touch and require identical rows except where the change says otherwise. To prove a refactor changes nothing, run `expert-lines --set HOB --sample 50 --seed 1` with the old and new jar and compare rows ignoring `seconds`. Write such runs outside `data/`, or they overwrite the set's measurements: use `--out FILE` (with `--turns` or `--sample`); a wrapper that sets `paths.helper_jar` is needed only to swap the jar.
- **A gate's fixes are measured by targeted re-runs, not a second full gate (user, 2026-11-30).** After the full run, each fix re-runs only the rows it can change, splices them into the set's rows (keep the pre-splice copy in the ledger folder), and rebuilds only the changed puzzles. State beforehand which rows should change and how. The HOB 50-turn main-vs-branch check still runs once before the PR.

**Tooling**

- **Design notes sized to the change (user, 2026-11-09):** a few hours of work gets a note in the plan's amendment, not a design doc; estimate in dispatches and hours, not days.
- **Plugins and MCP servers change between sessions, never mid-session (user, 2026-12-05).** Every loaded plugin's skill list and every connector's tools ride along on each request, subagents included, and toggling one mid-session invalidates the prompt cache. The project turns off the ones it doesn't use (Cloudflare, Claude Security) in `.claude/settings.json`; turn one on for the session that needs it.
- **Site tests run from PowerShell (2026-11-30).** In Git Bash, `npx vitest run` fails with "Vitest failed to find the runner"; from PowerShell in `site/`, `npm run check` passes. The pipeline's Python and Maven run fine from Bash.
- **Line endings:** the repo is LF. On Windows, Python's `Path.write_text` and text-mode `open` write CRLF; use `write_bytes` or `newline="\n"`, and check with `file` before committing.
- **Commit email (user, 2026-11-30):** the repo is public, so commits use the GitHub noreply address, never a personal one. Once per clone: `git config user.email "19499620+ZVinik@users.noreply.github.com"`.
