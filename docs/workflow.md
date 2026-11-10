# Working on What's the Play? with Claude

How the user and Claude work together. It lives in the repo, not in Claude's per-computer memory, so it is the same on the desktop and the laptop. When Claude learns a lasting preference or rule, it goes here (or in [pipeline-notes.md](pipeline-notes.md) for card and data facts), not in local memory.

## The user

- Software developer: comfortable with technical detail; wants pros and cons, and cost estimates.
- New to coding with orchestrators and agent workflows.
- Strong Magic: The Gathering Limited player. Can judge whether a board is interesting or obvious and catches rules subtleties, so ask them to review Magic judgment calls rather than deciding alone.
- Priority: more sets as 17Lands publishes replay data, Reality Fracture (FRA) first.

## How plans run

1. **Write each detailed plan just before it starts**, with superpowers:writing-plans, on its own branch in the main checkout (the venv's editable install points at main's `src`). Split oversized plans into sub-plans, with outlines in [roadmap.md](roadmap.md). Update the roadmap whenever a plan starts or lands.
2. **The user interrogates the plan**: expect hard questions about edge cases and other sets. Then **two independent reviewer subagents** check it before any code: a technical one and a **Limited specialist** for the Magic judgment calls. On 3a this caught payment ambiguity and missing counters; on 3b, that the expert's choices over sampled cards would be graded.
   - **Each task names its code locations**: the files and functions it changes or reads, with approximate line numbers (e.g. "`EnumeratingController.offerChoices`, ~line 400"), checked against the code when the plan is written. The controller re-checks them before dispatch, since earlier tasks shift lines. Implementers read those parts, not whole files (`EnumeratingController.java`, at 66 KB, was the most-read file; on 2026-10-29 it was split to 44 KB, see forge-helper/NOTES.md).
3. **Execute subagent-driven**: one implementer per task, a review after each. **Stop after each task's review** and at every measurement or audit gate.
   - **Bundle small related tasks**: two or more tasks that touch the same files go to one implementer and one review, so the startup (~30K tokens) and file reads are paid once. Never bundle across a stop point or gate.
   - **New chats**: at each stop point, Claude says whether to continue in this chat or start a new one, with a reason. The ledger (`.superpowers/sdd/<plan>/progress.md`) carries everything across, and implementers and reviewers start fresh either way, so a new chat only saves the controller re-reading a long conversation every turn. Recommend one after a measurement or audit gate, or once the chat has grown long; not for every task (user, 2026-10-30).
   - **Models**: implementers and per-task reviewers run on Sonnet (`model: "sonnet"` on the dispatch). Plan reviews, Limited-specialist reviews and the final whole-branch review stay on Opus. If a Sonnet implementer gets stuck or a review finds it misread the task, re-dispatch that task on Opus.
4. **When the user steps away, run autonomously**: record rulings in the ledger instead of stopping; stop only for destructive or outward-facing actions. Mid-plan amendments (tasks added from measurements) get the same two separate reviewers.
5. **Final whole-branch review in two parts**: a senior-engineer code review and a Limited-specialist review. Then a **joint review with the user** on real examples (`wtp show` of pinned turns) before push and PR.
6. **Ship by PR** ("perfect for tracking"). Post the rulings and deferred minors as a PR comment, so they outlive the ledger. **One PR per plan (user, 2026-11-10):** the roadmap's "merged" line goes into the plan's own PR as its last commit, written once the user says it's ready to merge; no follow-up PR just for the roadmap.

Every helper or Java task brief says: read [forge-helper/NOTES.md](../forge-helper/NOTES.md) before searching Forge source, and append findings (headed "Plan X Task N findings") before reporting.

**Why:** the user wants decisions visible, real-data checks, and nothing silently guessed.

## Habits

- **Layout rules** (battlefield card size, the board's maximum, layout holding still, the Reveal's split and join, the graph's place) are in [design-system.md](design-system.md#layout-rules).
- **UI work has a visual reference and a screenshot check (user, 2026-11-02).** A UI task's brief names its reference (`docs/mockups/`), and the implementer and controller look at screenshots of real puzzles (headless Edge) beside it before the user does. Why: 4a's board passed every test and review and was still an unstyled white page far from the mockup, because no task pointed at the mockup and nobody looked.
- **Screenshots and layout-stability runs only for large UI changes (user, 2026-11-09).** A small fix (a rule of a few lines, one component's behaviour) is checked by unit tests alone; headless screenshots and the stability scripts cost about an hour and many tokens, so they're for new views, layout changes and gates.
- **Design write-ups sized to the change (user, 2026-11-09).** A change of a few hours (a mid-plan amendment, a wording or layout rework) gets a short design note in the plan's amendment, not a separate design doc; full design docs are for new plans and features. Estimates are in implementer dispatches and hours, not days. Why: the Reveal rows rework (4b-3 Amendment 12) got a full doc and a "day" estimate for about two dispatches of work.
- **Reveal and wording checks use a real two-sided line, beat by beat (user, 2026-11-09).** The check for a Reveal, hover or table-wording change is a printed table, one row per beat (heading, facts, You lines, Expert lines), for real puzzles on a user line that differs from the expert's, checked against the stated rule in chat before the user opens the site. Never a lock-in with no plays (one side empty hides most bugs). Why: the Reveal's hover went through four rounds (Amendments 8, 12, 13, 15) and still read wrong, because no rule for what a beat says was written down and every check used an empty user side.
- Measure costs before choosing; give a recommendation, not a menu.
- Keep reviews token-efficient: narrow scope, small budget.
- **Large downloads:** before any download over a few MB (a 17Lands replay file is ~179 MB), name it and its size and get a yes. To inspect a file's shape, fetch a bounded slice (an HTTP Range of a few hundred KB).
- **Branches:** merged branches are kept on purpose since the 2026-10-26 data loss; don't offer to delete them. Never delete branches or data without an explicit go-ahead.
- **Ledgers are kept, not deleted (user, 2026-11-10).** A plan's `.superpowers/sdd/<plan>/` folder can hold screenshot baselines worth keeping (5a's: about 1.3 GB of before/after sets at four window sizes, the "before" for later UI plans). Don't delete a ledger as cleanup. If one ever needs removing, list its contents and sizes first and get an explicit go-ahead for exactly what goes. The screenshot tools themselves live in `site/scripts/visual/`.
- **Line endings:** the repo is LF. On Windows, Python's `Path.write_text` and text-mode `open` write CRLF; when a script edits files, use `write_bytes` or `newline="
"`, and check with `file` before committing.
- **Full sample runs only at gates (user, 2026-10-30).** Both 50-turn samples (`expert-lines`, simple and all, `--jobs 6`) measure yield, so they run only at a plan's measurement and audit steps and for the final numbers. Between tasks, re-run only the turns a change can touch (e.g. rows whose `detail` starts `later_turns` for a change to the later-turn check) and require identical rows except where the change says otherwise. Until `expert-lines` takes a list of turns (roadmap), a scratch wrapper that replaces `cli._sample_turns` with the chosen `{game_key: [turns]}` does it; it also sets `paths.expert_lines_dir` to a scratch folder, or it overwrites `data/expert-lines/HOB.jsonl`. Why: an all-candidates run took 45 minutes in plan 3c, and most changes touch a handful of turns.
- **Proving a refactor changes nothing:** run `expert-lines --set HOB --sample 50 --seed 1` with the old jar and the new one, and compare the rows ignoring `seconds`. Write both runs outside `data/`, so measurements are untouched: a small wrapper that sets `paths.helper_jar` and `paths.expert_lines_dir` before calling `cli.main` does it. Used for the controller split (2026-10-29): 50 of 50 identical, about 4 minutes per run with `--jobs 8`.
- **Worktrees:** see CLAUDE.md. On 2026-10-26 a forced removal of the plan-2 worktree emptied the main checkout's `data/` and `vendor/` through junctions. Before deleting any directory that may hold links, list its reparse points first.
