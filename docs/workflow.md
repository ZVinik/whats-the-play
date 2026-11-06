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
6. **Ship by PR** ("perfect for tracking"). Post the rulings and deferred minors as a PR comment, so they survive the ledger's deletion.

Every helper or Java task brief says: read [forge-helper/NOTES.md](../forge-helper/NOTES.md) before searching Forge source, and append findings (headed "Plan X Task N findings") before reporting.

**Why:** the user wants decisions visible, real-data checks, and nothing silently guessed.

## Habits

- **Battlefield cards as big as possible, without surprise resizes (user, 2026-11-06).** The goal: cards in play are as large as the window allows, and don't change size on every play. The table, your hand and the piles keep one size whatever is in play; battlefield cards resize only when they truly must, never because of a small change (an Equipment attaching, a land tapping), on any screen size. "Sudden" means a play changing the cards' size; resizing the window may make them bigger or smaller, and should, to use the room. A full land row squeezes (its piles overlap, as in Arena) instead of shrinking the cards; creatures, Equipment and other permanents are never overlapped, so they and the window set the size, from the widest board anywhere in the puzzle. Room the cards don't need is waste: judge a layout change by whether it makes cards bigger without bringing resizes back. Check new board UI at several window sizes (e.g. 2000×1064, 1600×1000, 1280×720, 1000×900), not one. Why: in HOB-040 casting Goblin Plate Mail shrank every card and casting Ravening Warg grew them back; later, a board that held still had cards far smaller than the window allowed. **The board as it stood at the end of plan 4b-2 is the baseline (user, 2026-11-06):** the user is happy with its look and card sizing. New views (the Reveal, anything later) keep cards that big where they can, and any view that must shrink them is measured and shown to the user before it lands.
- **UI work has a visual reference and a screenshot check (user, 2026-11-02).** A UI task's brief names its reference (`docs/mockups/`), and the implementer and controller look at screenshots of real puzzles (headless Edge) beside it before the user does. Why: 4a's board passed every test and review and was still an unstyled white page far from the mockup, because no task pointed at the mockup and nobody looked.
- Measure costs before choosing; give a recommendation, not a menu.
- Keep reviews token-efficient: narrow scope, small budget.
- **Large downloads:** before any download over a few MB (a 17Lands replay file is ~179 MB), name it and its size and get a yes. To inspect a file's shape, fetch a bounded slice (an HTTP Range of a few hundred KB).
- **Branches:** merged branches are kept on purpose since the 2026-10-26 data loss; don't offer to delete them. Never delete branches or data without an explicit go-ahead.
- **Line endings:** the repo is LF. On Windows, Python's `Path.write_text` and text-mode `open` write CRLF; when a script edits files, use `write_bytes` or `newline="
"`, and check with `file` before committing.
- **Full sample runs only at gates (user, 2026-10-30).** Both 50-turn samples (`expert-lines`, simple and all, `--jobs 6`) measure yield, so they run only at a plan's measurement and audit steps and for the final numbers. Between tasks, re-run only the turns a change can touch (e.g. rows whose `detail` starts `later_turns` for a change to the later-turn check) and require identical rows except where the change says otherwise. Until `expert-lines` takes a list of turns (roadmap), a scratch wrapper that replaces `cli._sample_turns` with the chosen `{game_key: [turns]}` does it; it also sets `paths.expert_lines_dir` to a scratch folder, or it overwrites `data/expert-lines/HOB.jsonl`. Why: an all-candidates run took 45 minutes in plan 3c, and most changes touch a handful of turns.
- **Proving a refactor changes nothing:** run `expert-lines --set HOB --sample 50 --seed 1` with the old jar and the new one, and compare the rows ignoring `seconds`. Write both runs outside `data/`, so measurements are untouched: a small wrapper that sets `paths.helper_jar` and `paths.expert_lines_dir` before calling `cli.main` does it. Used for the controller split (2026-10-29): 50 of 50 identical, about 4 minutes per run with `--jobs 8`.
- **Worktrees:** see CLAUDE.md. On 2026-10-26 a forced removal of the plan-2 worktree emptied the main checkout's `data/` and `vendor/` through junctions. Before deleting any directory that may hold links, list its reparse points first.
