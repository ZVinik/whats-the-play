# Plan 8a: docs and triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triage every open roadmap item with the user, then make every doc Claude reads for instructions shorter, contradiction-free and one-home-per-rule, with nothing lost silently.

**Architecture:** Triage first, since the lean roadmap is built from its result. Then the docs, one group per task: the roadmap and its archive, Forge's NOTES.md by topic, the always-read core, then the reference docs. A ledger records every move, rewording and drop; a cross-doc pass gathers everything the user must rule on into one review.

**Tech Stack:** Markdown only. The site's `npm run check` (PowerShell, in `site/`) guards `docs/design-system.md`, which a test reads.

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8a)

## Global Constraints

- **No code changes**, except doc pointers inside code comments (two known: `site/src/components/Board.svelte` ~line 459 and `site/src/components/Reveal.svelte` ~line 27 still point at docs/workflow.md for layout rules that moved to docs/design-system.md).
- Plans and specs under `docs/superpowers/` are records: not edited.
- Nothing is dropped silently: every reworded, merged or dropped rule, ruling or fact gets a ledger row; a section moved whole gets one row.
- User rulings keep their attribution tag, e.g. "(user, 2026-11-10)", everywhere except docs/design-system.md, which a test forbids dates in.
- CLAUDE.md's "Security and safety" and "Hard rules: third-party terms" keep every rule; wording may tighten and duplicates with compliance.md may become pointers, but removing a rule needs a user ruling.
- One home per rule: CLAUDE.md (hard rules, and which doc to read for which task), docs/workflow.md (how Claude and the user work), docs/roadmap.md (status, next, open items), docs/pipeline-notes.md (card, data and ruling facts), docs/design-system.md (UI rules), forge-helper/README.md (protocol), forge-helper/NOTES.md (Forge internals), docs/compliance.md, docs/deploying.md, docs/puzzle-format.md.
- docs/design-system.md must keep the heading `### Layout rules` before `## Enforced by tests`, every bold rule name that CSS comments cite as `Layout rules: "…"`, and no `20YY-MM-DD` dates or "plan 5e" (`site/src/test/design.test.ts` ~lines 204–233).
- LF line endings (`file <path>` must not say CRLF). Commits use the noreply email (already set in this clone).
- Ledger folder: `.superpowers/sdd/2026-12-03-plan-8a-docs-triage/` (gitignored; local to this computer). Files: `progress.md`, `triage.md`, `ledger.md`, `review.md`, plus the before-copies below.
- Implementers on Sonnet, except Task 1 (Opus: Magic judgment calls in triage). Reviews per workflow.md.

## Review Focus

1. **A user ruling dropped in trimming.** Expect every "(user, …)" line in the old docs to survive or have a ledger row: Task 0's `rulings-check` pins it, run at the end of every doc task.
2. **A rule that lived in two places, both trimmed as "the other one has it".** Expect each merged rule to exist in its named home: the ledger's "merged into X" rows are checked against X in Task 6.
3. **The design-system test broken by the UI_Plan merge** (a new dated line or renamed bold rule): `npm run check` in Task 5.
4. **A doc link left pointing at a moved section or deleted file** (UI_Plan, roadmap sections): Task 6's link check.
5. **An always-read doc that grew back:** sizes before/after reported per doc in Task 6; the core targets below.

Size targets (soft): roadmap.md ≤ 15 KB, workflow.md ≤ 8 KB, CLAUDE.md ≤ 6 KB. NOTES.md need not shrink much; it must become readable one topic at a time.

---

### Task 0: Before-copies and the rulings check

**Files:**
- Create: ledger folder above, with `before/` holding copies of every in-scope doc as of `main` (CLAUDE.md, README.md, docs/*.md, docs/UI_Plan/*, docs/mockups/README.md, docs/mockups/arena/README.md, forge-helper/README.md, forge-helper/NOTES.md, site/README.md, site/scripts/visual/README.md), `sizes-before.txt` (`wc -c` of each), `progress.md`.
- Create: `.superpowers/sdd/2026-12-03-plan-8a-docs-triage/rulings_check.py` (a check, not repo code)

**Interfaces:**
- Produces: `python rulings_check.py BEFORE_DIR REPO_ROOT LEDGER` prints each line of a before-doc matching `\(user[,;) ]` or `\buser decision\b` whose ruling text is found neither in any current in-scope doc nor quoted in `ledger.md`; exit 1 if any. Matching is on a normalized key: the ruling's attribution tag plus its first 8 words, case- and punctuation-insensitive.

- [ ] **Step 1:** Make the copies and sizes; run `rulings_check.py` against the unchanged repo. Expected: exit 0, nothing printed (proves the check finds every ruling where it already is).
- [ ] **Step 2:** Delete one ruling line from a scratch copy of workflow.md, point the check at it. Expected: that line printed, exit 1. Restore.
- [ ] **Step 3:** Add a plan 8 row to docs/roadmap.md's plan table ("8a executing", spec and plan links; workflow.md: update the roadmap when a plan starts). Commit: `docs(roadmap): plan 8 started`.

### Task 1: Triage table — STOP for the user afterwards

**Files:**
- Read: docs/roadmap.md "To do" (~line 50 to the end, 76 unchecked items) and "After phase 1"; open items in docs/pipeline-notes.md, docs/design-system.md and forge-helper/NOTES.md (lines saying open, not yet, TODO, later).
- Create: `triage.md` in the ledger folder.

**Interfaces:**
- Produces: `triage.md`, one table row per open item: `# | item (≤ 15 words) | source (file:line) | pile | tags | reason (≤ 20 words)`. Piles: **Do in 8b**, **Do in 8c**, **Next**, **Keep**, **Merge → #n**, **Drop**. Tags: `FRA deploy`, `others' choices`, `daily/archive`, or none. Below the table, the same rows grouped by pile, each pile in the order Claude would do them.

- [ ] **Step 1:** Build the table. One row is already ruled (user, 2026-12-03): **Do in 8b**, trim `site/src/test/design.test.ts` to the check that CSS `Layout rules:` comments name a rule in the guide (drop the hard-coded 5b rule names and the no-dates check). Rules: "Do in 8b/8c" only for tidy items with no behaviour change that fit the spec's 8b or 8c scope; any bug fix or grading change is Next or Keep. Already-done items are Drop with the commit or plan that did them. Magic judgment calls (is a grading quirk still wrong?) are marked `ask` in the reason instead of decided.
- [ ] **Step 2:** Check: row count equals the number of unchecked items found (print both); every item from roadmap "To do" appears once.
- [ ] **Step 3:** STOP. Present the table to the user, grouped by pile, `ask` rows first. Record their rulings in `triage.md` and `progress.md`. No commit.

### Task 2: Lean roadmap and its archive

**Files:**
- Modify: `docs/roadmap.md` (whole file)
- Create: `docs/roadmap-archive.md`
- Modify: `ledger.md`

**Interfaces:**
- Consumes: ruled `triage.md`.
- Produces: roadmap.md sections, in order: `## Live` (what whatstheplay.io serves: 32 of 43 HOB puzzles), `## Plans` (one row per plan: number, name, status, one-line result, plan link, PR), `## Next` (8b and 8c outlines from the spec; then FRA deploy: automatic grade first, then a sample shown to the user to choose which FRA puzzles go live, HOB staying live as the first archive set (user, 2026-12-03); then *what other players chose* and *daily puzzle, archive and saved progress*), `## Open items` (by pile: Do in 8b, Do in 8c, Next, Keep; each item with its tags), `## After phase 1` (kept, trimmed). roadmap-archive.md: the old plan table's full rows and every checked or dropped item, verbatim, under a line saying it is history, read only when needed.

- [ ] **Step 1:** Write both files. Merged items become one item. A dropped item goes to the archive with its reason.
- [ ] **Step 2:** Ledger rows: one per section moved whole to the archive; one per item merged, reworded beyond trimming, or dropped.
- [ ] **Step 3:** Run `rulings_check.py`. Expected: exit 0. Check `wc -c docs/roadmap.md` ≤ ~15 KB and `file` shows no CRLF.
- [ ] **Step 4:** Commit: `docs(roadmap): lean roadmap, history to roadmap-archive.md (plan 8a)`.

### Task 3: forge-helper/NOTES.md by topic

**Files:**
- Modify: `forge-helper/NOTES.md` (32 sections, most headed "Plan X Task N findings", ~lines 25–272)
- Modify: `ledger.md`

**Interfaces:**
- Produces: NOTES.md opening with a topic index (one line per topic: what's in it). Topics come from the content (e.g. where things are, commands and timings, replay, triggers, mana payment, combat, export and reload, card scripts); the builder chooses them. Each finding keeps its origin as a short tag, e.g. "(plan 6 Task 12)". Findings that later findings overturned are dropped, with a ledger row.

- [ ] **Step 1:** Reorganize. Merge repeated findings; keep code locations (class, method, approximate line).
- [ ] **Step 2:** Ledger: one row per old section saying which topic(s) took it; a row per finding dropped or overturned.
- [ ] **Step 3:** Check every old section's heading appears in the ledger (script or grep), run `rulings_check.py`, `file` for CRLF.
- [ ] **Step 4:** Commit: `docs(forge-helper): NOTES.md by topic (plan 8a)`.

### Task 4: The always-read core: CLAUDE.md and workflow.md

**Files:**
- Modify: `CLAUDE.md`, `docs/workflow.md`
- Modify: `site/src/components/Board.svelte` ~459, `site/src/components/Reveal.svelte` ~27 (comment pointers only, to docs/design-system.md "Layout rules")
- Modify: `ledger.md`

**Interfaces:**
- Produces: CLAUDE.md gains a short "Which doc for which task" list (e.g. helper or Java work: forge-helper/NOTES.md index, then the topic; UI work: docs/design-system.md; card or ruling questions: docs/pipeline-notes.md; deploying: docs/deploying.md) and says the reference docs are read only for their task. workflow.md gains the rule "reference docs hold current rules, not history: how a rule came about belongs in the plan, the PR comment or docs/roadmap-archive.md" (user, 2026-12-03). workflow.md: "append findings headed Plan X Task N" becomes "add findings under the right NOTES.md topic, tagged with the plan and task". Rules stated in both files keep one home and a pointer.

- [ ] **Step 1:** Trim each habit to the rule plus a one-line why; the story goes (it lives in the plans and PR comments). Merge overlapping habits (the four on sample runs, targeted re-runs and refactor proofs are candidates). List each contradiction found, between these two files or with any other doc, in `review.md` with Claude's proposed resolution; resolve in place only ones a later user ruling already settles.
- [ ] **Step 2:** Ledger rows for each reworded, merged or dropped rule.
- [ ] **Step 3:** `rulings_check.py` exit 0; sizes against the targets; `file` for CRLF. Run `npm run check` from PowerShell in `site/` (comment edits). Expected: pass.
- [ ] **Step 4:** Commit: `docs: trim CLAUDE.md and workflow.md, add the doc map (plan 8a)`.

### Task 5: Reference docs

**Files:**
- Modify: `docs/design-system.md` (merge what still holds from `docs/UI_Plan/DESIGN.md` and `UI_IMPLEMENTATION_PLAN.md`; don't delete UI_Plan yet), `docs/pipeline-notes.md`, `forge-helper/README.md`, `docs/puzzle-format.md`, `docs/deploying.md`, `docs/compliance.md`, `README.md`, `site/README.md`, `site/scripts/visual/README.md`, `docs/mockups/README.md`, `docs/mockups/arena/README.md`
- Modify: `ledger.md`, `review.md`

**Interfaces:**
- Produces: `review.md` gains a section "docs/UI_Plan: what was merged where, what would be deleted", and any contradictions found.

- [ ] **Step 1:** Each doc: contradictions to `review.md`; duplicates of another doc's rule become a pointer to its home; history trimmed. forge-helper/README.md and puzzle-format.md are specifications: trim prose only, never a field, message or format rule. README.md is the public face: keep its sections, trim what duplicates docs/.
- [ ] **Step 2:** UI_Plan: compare against design-system.md and the current site (5d chose burgundy for the main button where DESIGN.md says gold). Merge only what still holds and isn't already there, with no dates.
- [ ] **Step 3:** Ledger rows. `rulings_check.py` exit 0; `file` for CRLF; `npm run check` from PowerShell in `site/`. Expected: pass, including design.test.ts.
- [ ] **Step 4:** Commit: `docs: trim the reference docs, fold UI_Plan into design-system (plan 8a)`.

### Task 6: Cross-doc check — STOP for the user afterwards

**Files:**
- Modify: `review.md`; create `sizes-after.txt`

- [ ] **Step 1:** Links: every relative markdown link and `path#anchor` in the in-scope docs resolves (a short script over the files; headings slugged as GitHub does). Fix broken ones.
- [ ] **Step 2:** Every ledger row "merged into X" is checked against X: the rule is there. Every "moved to Y" section is in Y.
- [ ] **Step 3:** `review.md` is put in final order for the user, most important first: contradictions needing a ruling (with Claude's proposal), then the dropped and changed ledger rows, then the UI_Plan deletion list; sizes before/after per doc at the end.
- [ ] **Step 4:** STOP. Walk the user through `review.md`. Apply their rulings, delete `docs/UI_Plan/` if they approve its list, re-run Steps 1–2 and `rulings_check.py`.
- [ ] **Step 5:** Commit: `docs: apply the plan 8a review rulings`.

### Final

Final whole-branch review per workflow.md: a senior review of the docs for clarity and remaining contradictions, and a Limited-specialist pass that every Magic ruling in pipeline-notes.md and the roadmap survived intact. Then the PR; its comment lists the dropped ledger rows and the triage rulings. The roadmap's "merged" line is the PR's last commit once the user says it's ready; merging is asked separately.
