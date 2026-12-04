# Plan 8: cleanup, triage and prep (design)

Approved approach: B, three sub-plans, each its own branch and PR, in order 8a → 8b → 8c (user, 2026-12-03).

## Why

The project has run through a dozen plans and it shows in the cost of every session. The roadmap (77 KB) is read at every start and is mostly the history of finished plans; `forge-helper/NOTES.md` (73 KB) is read for every helper task and is a log appended task by task; a few source and test files are large enough that implementers spend most of a dispatch reading them. The user wants:

- **Fewer tokens** spent reading instruction docs and huge files.
- **Docs that agree with each other**: simpler, no contradictions, one home per rule.
- **Prep for the next work**: FRA puzzles on the site, then two roadmap features, *what other players chose* (shown in the results) and *a daily puzzle with an archive and saved progress*, Wordle-style. Both are site work and both will need a small server later.
- **General hygiene** a healthy project does now and then.
- **A triage of the ~80 open roadmap items.**

## Goals

1. Every doc Claude reads for instructions is simplified, de-duplicated and contradiction-free, with a short always-read core and reference docs read only when the task needs them.
2. The roadmap says what is live, what is next and what is open, briefly; history moves to an archive.
3. Every open item is triaged and the user has ruled on each pile.
4. The largest site files (and their tests) are split along the seams the coming features need.
5. The largest pipeline file is split and its known tangles undone.

## Non-goals

- **No behaviour change anywhere.** Not in the site, not in the pipeline, not in the helper. Puzzles, grades, wording and layout come out identical. Bug fixes and grading changes found during triage go to the roadmap's next pile, not into this plan (Claude's call; see Left to the builder).
- Not adding FRA to the site, not choosing FRA puzzles, not deploying.
- Not building any server piece, homepage, daily puzzle, archive or saved progress. 8b only leaves seams for them.
- No Java changes. `EnumeratingController.java` was already split on 2026-10-29.
- No new dependencies.

## Anti-goals (a failure even if it technically works)

- A rule lost by accident in the doc cleanup. Dropping is encouraged (user, 2026-12-03: not every old rule is a good one; cut what is redundant, unneeded or no longer fits the project), but each drop is a choice with a one-line reason, never a slip.
- Splits that move code around without making the next task cheaper: many tiny files an agent must open together cost as much as one big file.
- A refactor whose "nothing changed" was asserted rather than shown.

## Constraints

- CLAUDE.md and docs/workflow.md stay in force throughout (plan per sub-plan with superpowers:writing-plans, two plan reviewers, subagent-driven execution, PR per sub-plan, merging asked for separately).
- Repo is LF; commits use the GitHub noreply email.
- Site tests run from PowerShell (`npm run check` in `site/`).
- Ledgers under `.superpowers/sdd/` are kept, including 5a's screenshot baselines.

## Sub-plan 8a: docs and triage

No code changes. Order inside 8a: triage first (the lean roadmap depends on what survives), then the docs.

### Triage

Every unchecked item in roadmap.md's "To do" lists (and any open item found in other docs) gets one pile:

| Pile | Meaning |
|---|---|
| **Do in 8b/8c** | A tidy item with no behaviour change that fits a split already planned (e.g. `history.py`'s private imports, `rebuild_game`'s loop, TypedDicts, the `Funnel` wrapper, the duplicated `_REMINDER`, the unpinned `setuptools`, splitting `Board.svelte`) |
| **Next** | Wanted soon; behaviour changes and bug fixes land here |
| **Keep** | Still true, not soon |
| **Merge** | Duplicates or overlaps another item; merged into it |
| **Drop** | Obsolete, already done, or no longer wanted, with a one-line reason |

Each surviving item is also tagged if it matters to one of the coming features: **FRA deploy**, **others' choices**, **daily/archive**. (Example: "locking in early is scored as misses" matters to others' choices, since the breakdown would show those rows.)

Claude proposes the piles in one table; the user rules on it in one review. Magic judgment calls in it (is a grading quirk still wrong?) are the user's.

### Docs

Scope: every doc Claude reads for instructions. Today:

| Doc | Size | Read |
|---|---|---|
| docs/roadmap.md | 77 KB | every session |
| forge-helper/NOTES.md | 73 KB | every helper or Java task |
| forge-helper/README.md | 41 KB | helper protocol work |
| docs/design-system.md | 25 KB | UI work |
| docs/pipeline-notes.md | 18 KB | card and data questions |
| docs/UI_Plan/ (DESIGN.md, UI_IMPLEMENTATION_PLAN.md) | 15 KB | likely stale: plan 5 built from it, and it still says gold for the primary action where 5d chose burgundy |
| docs/workflow.md | 11 KB | every session |
| docs/puzzle-format.md | 11 KB | puzzle format work |
| README.md | 10 KB | public face of the repo |
| docs/deploying.md, docs/compliance.md, CLAUDE.md, the smaller READMEs | ~25 KB | various |

Plans and specs under docs/superpowers/ are records, not instructions: left as they are.

Each doc gets:

1. **Contradictions** found and resolved: rules a later ruling replaced without removing the old text. Each resolution the user hasn't already made goes to them.
2. **One home per rule.** Duplicates merged, the other place points to the home. Homes: CLAUDE.md (hard rules), workflow.md (how Claude and the user work), roadmap.md (status and open items), pipeline-notes.md (card, data and ruling facts), design-system.md (UI rules), forge-helper/README.md (protocol), forge-helper/NOTES.md (Forge internals), compliance.md, deploying.md, puzzle-format.md.
3. **Trimmed and culled:** rules that are redundant, unneeded or no longer fit the project are dropped, on Claude's judgment. A kept rule keeps a one-line why; the story goes (it lives in the plan, the PR comment or the archive). Exception: the third-party-terms hard rules in CLAUDE.md may be tightened but not dropped without asking the user.
4. **Always-read vs on-demand:** the always-read core is CLAUDE.md, workflow.md and the lean roadmap. Everything else is reference, and CLAUDE.md says which doc to read for which kind of task.

Specific changes:

- **roadmap.md** keeps: what is live, the plan table with one line per finished plan (result, link to plan, PR), what is next (8b, 8c, then FRA deploy, then the two features), and the triaged open items. Finished plans' long result write-ups move to **docs/roadmap-archive.md**, verbatim, read only when needed.
- **FRA deploy recorded as the next item after plan 8**: automatic grade first, then a sample shown to the user to decide which FRA puzzles go live; HOB stays live as the first archive set (user, 2026-12-03).
- **forge-helper/NOTES.md** reorganized by topic (with a short index at the top) instead of by plan and task, so a task reads one section. workflow.md's "append findings headed Plan X Task N" becomes "add findings under the right topic".
- **docs/UI_Plan/**: whatever still holds is merged into design-system.md; the rest is deleted, with the user's go-ahead on the list.

**Drop list:** one line per dropped rule, ruling or fact, with a one-line reason, kept in the ledger folder. Moves, merges and rewordings need no entry. The PR comment carries the list for the user to skim afterwards; they don't approve each. Sizes before and after are reported per doc.

**The user's stop points in 8a, two in all:** (1) the triage table; (2) after the docs are rewritten, one short review of the contradictions where Claude can't tell which side the user wants, and the list of docs/UI_Plan content to delete.

## Sub-plan 8b: site split

Goal: cheaper site tasks, and seams for a homepage/archive page list and for a results screen that will later show other players' choices.

- **Board.svelte (83 KB)** split into components along its real parts (zones, stack, hand, and whatever else reading it shows), each with its own tests split out of **Board.test.ts (104 KB)**.
- **reveal.ts (37 KB) and compare.ts (31 KB)** and their tests (68 KB, 57 KB) split or tidied where a clear seam exists; the results screen's data (what a decision row is, per decision) is the seam "others' choices" will hang off.
- **design.test.ts reads docs/design-system.md** (~lines 204–233): keep only the check that every CSS `Layout rules: "…"` comment names a rule in the guide; remove the hard-coded plan 5b rule names and the no-dates check (user, 2026-12-03). "Reference docs hold current rules, not history" becomes a written rule in workflow.md (8a).
- **Page seams:** `route.ts` and `App` already pick between the list and a puzzle. Make sure adding a page (homepage, archive) is adding a route and a component, not rewiring App. Only the seam; no new page.
- Tests: a test may move to the new component it now exercises and mount that component directly, with the same assertions; `Board`'s own tests keep covering how the parts are wired together. No assertion is weakened or deleted, and the test count is the same or higher.
- Proof of no change: `npm run check` passes, and one screenshot gate (a large UI change by workflow.md's rule): a fresh "before" set captured from main with `site/scripts/visual/` at the usual sizes and states, the same set after, compared pixel for pixel. Any differing pixel is explained or fixed. The 5a baselines are not the reference, since plans 5b–5e changed the look on purpose.

## Sub-plan 8c: pipeline split

- **history.py (64 KB)**: split by part; `_is_land`, `_front`, `_identities`, `_name` made public; `rebuild_game`'s ~120-line loop rewritten as a per-turn function that stops with a private exception carrying the `Rebuilt` (roadmap, plan 3b's final review).
- **matching.py (46 KB) and cli.py (39 KB)**: split only where the gain is real. `cli` stops importing `history._play_text`.
- **TypedDicts** for the top-level position and view (players, zones, a card), adopted where touched.
- Triaged "do in 8c" items.
- Proof of no change: the pipeline test suite, plus workflow.md's refactor check: `expert-lines --set HOB --sample 50 --seed 1` with the old code and the new, rows identical ignoring `seconds`, both runs written outside `data/`. Since `expert-lines` doesn't exercise everything (puzzle building, `wtp show`), the HOB puzzle files are also rebuilt with the old code and the new, into scratch folders, and must be byte-identical. How to run the old code beside the new (the venv's editable install follows main's `src`) is the builder's to settle.

## Cost (rough)

- 8a: about 3–5 dispatches, mostly reading; the user's time is the triage ruling and the dropped-rows review.
- 8b: about 5–7 tasks plus one screenshot gate (about an hour of checks).
- 8c: about 4–6 tasks plus two HOB runs of about 4 minutes each.

## Left to the builder

- Exact split boundaries in 8b and 8c, read from the code when each plan is written.
- Wording and layout of the trimmed docs, the archive and the NOTES.md topics.
- The order of tasks within each sub-plan, and bundling per workflow.md.
- Only 8a's detailed plan is written now; 8b and 8c are outlines in the roadmap until each starts (workflow.md).
- **Claude's calls, for the user to check:** behaviour fixes found in triage go to Next, not into plan 8; the archive file is `docs/roadmap-archive.md`; plans and specs are left untouched; 8c stays in this pass, last; the drop list and the two stop points in 8a; 8b's tests may move to the component they exercise; 8b's gate is pixel-compared against a fresh "before" from main; 8c also diffs rebuilt HOB puzzle files.
