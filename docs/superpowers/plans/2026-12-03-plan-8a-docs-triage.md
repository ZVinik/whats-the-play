# Plan 8a: docs and triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triage every open roadmap item with the user, then make every doc Claude reads for instructions shorter, contradiction-free and one-home-per-rule, culling rules that are redundant, unneeded or no longer fit.

**Architecture:** Triage first, since the lean roadmap is built from its result. Then the docs, one group per task: the roadmap and its archive, Forge's NOTES.md by topic, the always-read core, then the reference docs in two groups. A drop list records what was cut and why; a per-date count check catches rulings lost by accident; a cross-doc pass gathers the few things the user must rule on into one short review.

**Tech Stack:** Markdown only. The site's `npm run check` (PowerShell, in `site/`) guards `docs/design-system.md`, which a test reads.

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8a)

## Global Constraints

- **No code changes**, except doc pointers inside code comments (Task 4).
- Plans and specs under `docs/superpowers/` are records: not edited. Their links into moved roadmap sections may break; that is accepted.
- **Cull freely (user, 2026-12-03):** not every old rule is a good one. Drop what is redundant, unneeded or no longer fits the project, on your own judgment. Each drop is one line in `drops.md`: `rule (≤ 15 words) | old file | ruling tag, verbatim, if the line had one | why`. Moves, merges and rewordings need no entry.
- **A ruling still in force needs a living home**, not only the archive: pipeline-notes.md (Magic, card and data rulings), design-system.md (UI), workflow.md (process) or the roadmap's open items. docs/roadmap-archive.md is for history and for rulings that are superseded or done with nothing left to rule.
- A kept ruling keeps its attribution tag, e.g. "(user, 2026-11-10)", everywhere except docs/design-system.md, which a test forbids dates in. A ruling moved into design-system.md gets a `drops.md` line marked `moved to design-system.md` carrying its tag.
- **pipeline-notes.md's ruling sections** ("Card mechanics (user rules)", "User rulings on puzzle selection") and the 17Lands measurements: trim prose only; never cut or change a condition, exception, number or tiebreak. A whole ruling may still be dropped if it is truly obsolete, with a drop line. The HOB measurements are FRA's baseline, not stale history.
- CLAUDE.md's "Hard rules: third-party terms" and the rules in "Security and safety" that come from them may be tightened, or made pointers to compliance.md, but not dropped without asking the user: an accidental drop could break a license or policy.
- One home per rule: CLAUDE.md (hard rules, and which doc to read for which task), docs/workflow.md (how Claude and the user work), docs/roadmap.md (status, next, open items), docs/pipeline-notes.md (card, data and ruling facts), docs/design-system.md (UI rules), forge-helper/README.md (protocol), forge-helper/NOTES.md (Forge internals), docs/compliance.md, docs/deploying.md, docs/puzzle-format.md.
- docs/design-system.md must keep the heading `### Layout rules` before `## Enforced by tests`, every bold rule name (at a line start inside that section) that CSS comments cite as `Layout rules: "…"`, and no `20YY-MM-DD` dates or "plan 5e" (`site/src/test/design.test.ts` ~lines 204–233).
- LF line endings (`.gitattributes` sets `eol=lf`; `file <path>` must not say CRLF). Commits use the noreply email (already set in this clone).
- **Committing anything under `forge-helper/` runs the pre-commit hook's Maven tests** (needs the main checkout's `vendor/`, takes a few minutes). Expected; never use `--no-verify`.
- Ledger folder: `.superpowers/sdd/2026-12-03-plan-8a-docs-triage/` (gitignored; local to this computer). Files: `progress.md`, `triage.md`, `drops.md`, `review.md`, `before/`, `rulings_check.py`, `sizes-before.txt`, `sizes-after.txt`.
- **Stop points (spec):** only after Task 1 and Task 6. Other tasks continue after their review passes. There is no `wtp show` joint review: the final joint review is the user reading the PR.
- Implementers on Sonnet, except Task 1 (Opus: Magic judgment calls). Reviews per workflow.md.

## Review Focus

1. **A user ruling lost by accident.** `rulings_check.py` compares per-date counts before and after; run at the end of every doc task.
2. **A ruling in force buried in the archive** (e.g. the Library rule, user decision 2026-10-26, whose full form lives only in a roadmap item). Task 2 Step 2 moves each to its living home.
3. **A rule cut from both of its two homes** as "the other one has it": Task 6 Step 2 spot-checks.
4. **Forge facts lost from NOTES.md:** Task 3's identifier diff.
5. **The design-system test broken by the UI_Plan merge:** `npm run check` in Task 5a.

Size targets (soft): roadmap.md ≤ 15 KB, workflow.md ≤ 8 KB, CLAUDE.md ≤ 6 KB. NOTES.md need not shrink much; it must become readable one topic at a time.

---

### Task 0: Before-copies and the rulings check

**Files:**
- Create: in the ledger folder, `before/` holding copies of every in-scope doc as of the branch HEAD (CLAUDE.md, README.md, docs/*.md, docs/UI_Plan/*, docs/mockups/README.md, docs/mockups/arena/README.md, forge-helper/README.md, forge-helper/NOTES.md, site/README.md, site/scripts/visual/README.md), `sizes-before.txt` (`wc -c` of each), `progress.md`, `rulings_check.py` (a check, not repo code).
- Modify: `docs/roadmap.md` plan table (one row).

**Interfaces:**
- Produces: `python rulings_check.py BEFORE_DIR REPO_ROOT DROPS`. It finds ruling dates with `(?i)user[^\n.]{0,20}?(20\d\d-\d\d-\d\d)` (covers "(user, D)", "(user, D; yield)", "user D", "User decisions D:", "user-audited D", "(user's rule, D, reviewed)"). For each date it counts matches in the before-docs, and in the current in-scope docs + docs/roadmap-archive.md + `drops.md`. Prints every date whose current count is lower, with the before-lines carrying it; exit 1 if any.

- [ ] **Step 1:** Make the copies and sizes; run the check on the unchanged repo. Expected: exit 0.
- [ ] **Step 2:** In a scratch copy, delete one of the lines tagged 2026-11-11 (several roadmap rulings share that date); point the check at it. Expected: 2026-11-11 printed, exit 1.
- [ ] **Step 3:** Add a plan 8 row to the roadmap's plan table ("8a executing", spec and plan links). Commit: `docs(roadmap): plan 8 started`.

### Task 1: Triage table — STOP for the user afterwards

**Files:**
- Read: docs/roadmap.md from `## To do` (~line 50) to the end, including "After phase 1"; open items in docs/pipeline-notes.md, docs/design-system.md and forge-helper/NOTES.md (lines with TODO, "not yet", "open").
- Read only: FRA's card list from the pipeline's card data under `data/` (never modified).
- Create: `triage.md`.

**Interfaces:**
- Produces: `triage.md`, one row per open item: `# | item (≤ 15 words) | source (file:line) | pile | tags | reason (≤ 20 words)`. A ruling sitting in a sub-bullet of an item (e.g. "Measured in 3c (user decision 2026-10-30: stays here, not built)") gets its own row. Piles: **Do in 8b**, **Do in 8c**, **Next**, **Keep**, **Merge → #n**, **Drop**. Tags: `FRA deploy`, `others' choices`, `daily/archive`, or none. Below the table, the rows grouped by pile, each in the order Claude would do them.

- [ ] **Step 1:** Build the table. One row is already ruled (user, 2026-12-03): **Do in 8b**, trim `site/src/test/design.test.ts` to the check that CSS `Layout rules:` comments name a rule in the guide (drop the hard-coded 5b rule names and the no-dates check). Rules:
  - "Do in 8b/8c" only for tidy items with no behaviour change in the spec's 8b or 8c scope; any bug fix or grading change is Next or Keep.
  - An unchecked item that is really done is Drop, naming what did it, and its ruling's living home (Global Constraints). If that home lacks the ruling's full form, the row says so; Task 2 moves it.
  - **`ask`** (decided by the user, not Claude) for: is a grading quirk still wrong; is an item really done and where does its ruling live now; does FRA trigger it.
  - **"When a set brings one" items** (`exiled_with` readers, card-type graveyard readers with sampled mill, the Ring, random discard and other random effects, flash on the opponent's turn, unverified layouts such as transforming and modal double-faced cards): check each against FRA's card list. A hit gets `FRA deploy` and `ask`, never Keep.
  - **Not Keep without `ask`:** grading quirks a player would see once others' choices sit beside the expert's (lock-in early scored as misses; a random draw graded as a decision; one extra spell costing several rows; near-equal counter and Aura targets; the timing-difference link; `_uncompared` greying a whole decision): tag `others' choices`. Opponent AI choices that can make a false timing proof, and the difficulty-grade quirks (nonsense alternatives, contested attacks from nonsense branches, gang blocks, first strike, held plays' targets, how close the alternatives are): tag `FRA deploy` (the FRA sample is chosen by that grade) and `daily/archive`. "Lock in now" confirming first: tag `daily/archive`.
- [ ] **Step 2:** Print the roadmap's unchecked count (76 `- [ ]` lines), the sub-bullet rulings given their own rows, and the rows from other docs, separately; every roadmap item appears once.
- [ ] **Step 3:** STOP. Present the table, `ask` rows first, then by pile. Record the user's rulings in `triage.md` and `progress.md`. No commit.

### Task 2: Lean roadmap and its archive

**Files:**
- Modify: `docs/roadmap.md` (whole file); create `docs/roadmap-archive.md`
- Modify: `docs/pipeline-notes.md`, `docs/workflow.md` or `docs/design-system.md` only to receive rulings in force (Step 2)
- Modify: `drops.md`

**Interfaces:**
- Consumes: ruled `triage.md`.
- Produces: roadmap.md sections, in order: `## Live` (whatstheplay.io serves 32 of 43 HOB puzzles), `## Plans` (one row per plan: number, name, status, one-line result, plan link, PR), `## Next` (8b and 8c outlines from the spec; then FRA deploy: automatic grade first, then a sample shown to the user to choose which FRA puzzles go live, HOB staying live as the first archive set (user, 2026-12-03); then *what other players chose* and *daily puzzle, archive and saved progress*), `## Open items` (by pile: Do in 8b, Do in 8c, Next, Keep; each with its tags), `## After phase 1` (trimmed). roadmap-archive.md, opening with a line saying it is history read only when needed: the old plan table's full rows, the "Plan 3 outlines" section, and every checked or dropped item, verbatim, each dropped one with its reason.

- [ ] **Step 1:** Write both files. Merged items become one item.
- [ ] **Step 2:** For every item leaving for the archive, any ruling in it still in force (e.g. the Library rule, user decision 2026-10-26: library order fixed and identical on every line, the same sample across lines; the Placeholders note; "keep mill simulated otherwise", user, 2026-10-28; the game budget staying first-come per game, user, 2026-11-01) is written in full in its living home, keeping its tag.
- [ ] **Step 3:** `rulings_check.py` exit 0; `wc -c docs/roadmap.md` ≤ ~15 KB; `file` shows no CRLF.
- [ ] **Step 4:** Commit: `docs(roadmap): lean roadmap, history to roadmap-archive.md (plan 8a)`.

### Task 3: forge-helper/NOTES.md by topic

**Files:**
- Modify: `forge-helper/NOTES.md` (32 sections, most headed "Plan X Task N findings", ~lines 25–272); `drops.md`

**Interfaces:**
- Produces: NOTES.md opening with a topic index (one line per topic: what's in it). Topics come from the content (e.g. where things are, commands and timings, replay, triggers, mana payment, combat, export and reload, card scripts). Each finding keeps its origin as a short tag, e.g. "(plan 6 Task 12)". Findings overturned by later ones, or that no longer matter, are dropped with a drop line.

- [ ] **Step 1:** Reorganize. Merge repeated findings; keep code locations (class, method, approximate line).
- [ ] **Step 2:** Identifier diff: every backticked identifier and every `Class.method` name in `before/forge-helper/NOTES.md` appears in the new NOTES.md or in a drop line (a few lines of script). Fix or add drop lines until none is missing.
- [ ] **Step 3:** `rulings_check.py` exit 0; `file` for CRLF.
- [ ] **Step 4:** Commit (the Maven hook runs): `docs(forge-helper): NOTES.md by topic (plan 8a)`.

### Task 4: The always-read core: CLAUDE.md and workflow.md

**Files:**
- Modify: `CLAUDE.md`, `docs/workflow.md`, `drops.md`
- Modify (comments only): `site/src/components/Board.svelte` ~line 459, pointer to docs/design-system.md's rule "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum"; `site/src/components/Reveal.svelte` ~line 27, pointer to its rule "Cards stay as big as the play screen's". Use the `Layout rules: "…"` form only with the exact rule name (design.test.ts scans for it).

**Interfaces:**
- Produces: CLAUDE.md gains a short "Which doc for which task" list (helper or Java work: forge-helper/NOTES.md index, then the topic; UI work: docs/design-system.md; card or ruling questions: docs/pipeline-notes.md; deploying: docs/deploying.md; history: docs/roadmap-archive.md) and says reference docs are read only for their task. workflow.md gains "reference docs hold current rules, not history: how a rule came about belongs in the plan, the PR comment or docs/roadmap-archive.md" (user, 2026-12-03), and "append findings headed Plan X Task N" becomes "add findings under the right NOTES.md topic, tagged with the plan and task".

- [ ] **Step 1:** Cut habits that are redundant or no longer earn their place; trim the rest to the rule plus a one-line why. Merge overlapping habits (the ones on sample runs, targeted re-runs and refactor proofs are candidates). Rules in both files keep one home and a pointer. Resolve contradictions yourself where a later ruling or the current code settles them; put in `review.md` only those where you can't tell which side the user wants, with your proposal.
- [ ] **Step 2:** `drops.md` lines; `rulings_check.py` exit 0; sizes against the targets; `file` for CRLF; `npm run check` from PowerShell in `site/`. Expected: pass.
- [ ] **Step 3:** Commit: `docs: trim CLAUDE.md and workflow.md, add the doc map (plan 8a)`.

### Task 5a: UI reference docs

**Files:**
- Modify: `docs/design-system.md` (merge what still holds from `docs/UI_Plan/DESIGN.md` and `UI_IMPLEMENTATION_PLAN.md`; don't delete UI_Plan yet), `site/README.md`, `site/scripts/visual/README.md`, `docs/mockups/README.md`, `docs/mockups/arena/README.md`; `drops.md`, `review.md`

**Interfaces:**
- Produces: `review.md` section "docs/UI_Plan: what was merged where, what would be deleted".

- [ ] **Step 1:** Each doc: cut what is redundant or obsolete; duplicates become a pointer to the home; history trimmed; contradictions resolved, or to `review.md` if you can't tell which side the user wants.
- [ ] **Step 2:** UI_Plan: compare against design-system.md and the current site (5d chose burgundy for the main button where DESIGN.md says gold). Merge only what still holds and isn't already there, with no dates.
- [ ] **Step 3:** `drops.md` lines; `rulings_check.py` exit 0; `file` for CRLF; `npm run check` from PowerShell in `site/`. Expected: pass, including design.test.ts.
- [ ] **Step 4:** Commit: `docs: trim the UI docs, fold UI_Plan into design-system (plan 8a)`.

### Task 5b: Pipeline, protocol and public docs

**Files:**
- Modify: `docs/pipeline-notes.md`, `docs/puzzle-format.md`, `forge-helper/README.md`, `docs/compliance.md`, `docs/deploying.md`, `README.md`; `drops.md`, `review.md`

- [ ] **Step 1:** Each doc as in 5a Step 1, plus:
  - forge-helper/README.md and puzzle-format.md are specifications: trim prose only, never a field, message or format rule.
  - pipeline-notes.md follows the Global Constraint on its ruling sections. Do not cut, as clutter: the R7 guard list (flashback and other graveyard keywords refused, kills that must be attributable, the placed card stays hidden); the colour-choice tiebreaks (demand/(sources+1), the hybrid rule, WUBRG last); the HOB measurement numbers; zero rows in the trigger-tail table; the Bard's Company note (why a patch exists); "main 1 may really be beginning of combat"; the 0.8% empty-hand cost; the ~88% FRA order ceiling.
  - README.md is the public face: keep its sections, trim what duplicates docs/.
- [ ] **Step 2:** Save a side-by-side of pipeline-notes.md's two ruling sections, before and after, to `review.md`'s appendix (for the Final Limited pass).
- [ ] **Step 3:** `drops.md` lines; `rulings_check.py` exit 0; `file` for CRLF.
- [ ] **Step 4:** Commit (the Maven hook runs): `docs: trim the pipeline, protocol and public docs (plan 8a)`.

### Task 6: Cross-doc check — STOP for the user afterwards

**Files:**
- Modify: `review.md`; create `sizes-after.txt`

- [ ] **Step 1:** Links: every relative markdown link and `path#anchor` in the in-scope docs resolves (a short script; headings slugged as GitHub does). Fix broken ones. Links from docs/superpowers records are not checked.
- [ ] **Step 2:** Spot-check a sample of rules that were merged or turned into pointers: each is in its home. Check no `ask`-free ruling in force lives only in the archive.
- [ ] **Step 3:** `review.md` in final order, short: contradictions needing a ruling (with Claude's proposal), then the UI_Plan deletion list; sizes before/after per doc at the end. `drops.md` is not reviewed here; it goes in the PR comment.
- [ ] **Step 4:** STOP. Walk the user through `review.md`. Apply their rulings, delete `docs/UI_Plan/` if they approve its list, re-run Steps 1–2 and `rulings_check.py`.
- [ ] **Step 5:** Commit: `docs: apply the plan 8a review rulings`.

### Final

Final whole-branch review per workflow.md: a senior review of the docs for clarity and remaining contradictions, and a Limited-specialist pass over the side-by-side of pipeline-notes.md's ruling sections and the roadmap's ruled items, checking that no Magic ruling still in force was cut by accident or reworded into a different rule. Then the PR; its comment carries `drops.md` and the triage rulings. The roadmap's "merged" line is the PR's last commit once the user says it's ready; merging is asked separately.
