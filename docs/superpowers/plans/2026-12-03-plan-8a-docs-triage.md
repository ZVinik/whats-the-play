# Plan 8a: docs and triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triage every open roadmap item with the user, then make every doc Claude reads for instructions shorter, contradiction-free and one-home-per-rule, culling rules that are redundant, unneeded or no longer fit.

**Architecture:** Triage first, since the lean roadmap is built from its result. Then the docs, one group per task: the roadmap and its archive, Forge's NOTES.md by topic, the always-read core, then the reference docs. A drop list records what was cut and why; a cross-doc pass gathers the few things the user must rule on into one short review.

**Tech Stack:** Markdown only. The site's `npm run check` (PowerShell, in `site/`) guards `docs/design-system.md`, which a test reads.

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8a)

## Global Constraints

- **No code changes**, except doc pointers inside code comments (two known: `site/src/components/Board.svelte` ~line 459 and `site/src/components/Reveal.svelte` ~line 27 still point at docs/workflow.md for layout rules that moved to docs/design-system.md).
- Plans and specs under `docs/superpowers/` are records: not edited.
- **Cull freely (user, 2026-12-03):** not every old rule is a good one. Drop what is redundant, unneeded or no longer fits the project, on your own judgment. Each drop gets one line in `drops.md`: the rule (≤ 15 words), its old file, and why. Moves, merges and rewordings need no entry.
- A user ruling that is kept keeps its attribution tag, e.g. "(user, 2026-11-10)", everywhere except docs/design-system.md, which a test forbids dates in.
- CLAUDE.md's "Hard rules: third-party terms" and the rules in "Security and safety" that come from them may be tightened, or made pointers to compliance.md, but not dropped without asking the user: an accidental drop could break a license or policy.
- One home per rule: CLAUDE.md (hard rules, and which doc to read for which task), docs/workflow.md (how Claude and the user work), docs/roadmap.md (status, next, open items), docs/pipeline-notes.md (card, data and ruling facts), docs/design-system.md (UI rules), forge-helper/README.md (protocol), forge-helper/NOTES.md (Forge internals), docs/compliance.md, docs/deploying.md, docs/puzzle-format.md.
- docs/design-system.md must keep the heading `### Layout rules` before `## Enforced by tests`, every bold rule name that CSS comments cite as `Layout rules: "…"`, and no `20YY-MM-DD` dates or "plan 5e" (`site/src/test/design.test.ts` ~lines 204–233).
- LF line endings (`file <path>` must not say CRLF). Commits use the noreply email (already set in this clone).
- Ledger folder: `.superpowers/sdd/2026-12-03-plan-8a-docs-triage/` (gitignored; local to this computer). Files: `progress.md`, `triage.md`, `drops.md`, `review.md`, plus the before-copies below.
- Implementers on Sonnet, except Task 1 (Opus: Magic judgment calls in triage). Reviews per workflow.md.

## Review Focus

1. **A user ruling lost by accident** (not chosen as a drop). Task 0's `rulings_check.py` flags any ruling tag that vanished without a line in `drops.md`, run at the end of every doc task.
2. **A rule that lived in two places, cut from both as "the other one has it".** Task 6 spot-checks merged rules against their home.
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
- Produces: `python rulings_check.py BEFORE_DIR REPO_ROOT DROPS` lists each ruling tag in the before-docs (`(user, YYYY-MM-DD)` and `user decision YYYY-MM-DD` forms, with its line's first words) whose tag is found neither in any current in-scope doc, nor docs/roadmap-archive.md, nor `drops.md`; exit 1 if any. Rewording a ruling never trips it; losing one without a drop line does.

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
- Modify: `drops.md`

**Interfaces:**
- Consumes: ruled `triage.md`.
- Produces: roadmap.md sections, in order: `## Live` (what whatstheplay.io serves: 32 of 43 HOB puzzles), `## Plans` (one row per plan: number, name, status, one-line result, plan link, PR), `## Next` (8b and 8c outlines from the spec; then FRA deploy: automatic grade first, then a sample shown to the user to choose which FRA puzzles go live, HOB staying live as the first archive set (user, 2026-12-03); then *what other players chose* and *daily puzzle, archive and saved progress*), `## Open items` (by pile: Do in 8b, Do in 8c, Next, Keep; each item with its tags), `## After phase 1` (kept, trimmed). roadmap-archive.md: the old plan table's full rows and every checked or dropped item, verbatim, under a line saying it is history, read only when needed.

- [ ] **Step 1:** Write both files. Merged items become one item. A dropped item goes to the archive with its reason.
- [ ] **Step 2:** Dropped items go to the archive with their reason (that is their drop line).
- [ ] **Step 3:** Run `rulings_check.py`. Expected: exit 0. Check `wc -c docs/roadmap.md` ≤ ~15 KB and `file` shows no CRLF.
- [ ] **Step 4:** Commit: `docs(roadmap): lean roadmap, history to roadmap-archive.md (plan 8a)`.

### Task 3: forge-helper/NOTES.md by topic

**Files:**
- Modify: `forge-helper/NOTES.md` (32 sections, most headed "Plan X Task N findings", ~lines 25–272)
- Modify: `drops.md`

**Interfaces:**
- Produces: NOTES.md opening with a topic index (one line per topic: what's in it). Topics come from the content (e.g. where things are, commands and timings, replay, triggers, mana payment, combat, export and reload, card scripts); the builder chooses them. Each finding keeps its origin as a short tag, e.g. "(plan 6 Task 12)". Findings that later findings overturned, or that no longer matter, are dropped (a line in `drops.md`).

- [ ] **Step 1:** Reorganize. Merge repeated findings; keep code locations (class, method, approximate line).
- [ ] **Step 2:** Run `rulings_check.py`, `file` for CRLF.
- [ ] **Step 4:** Commit: `docs(forge-helper): NOTES.md by topic (plan 8a)`.

### Task 4: The always-read core: CLAUDE.md and workflow.md

**Files:**
- Modify: `CLAUDE.md`, `docs/workflow.md`
- Modify: `site/src/components/Board.svelte` ~459, `site/src/components/Reveal.svelte` ~27 (comment pointers only, to docs/design-system.md "Layout rules")
- Modify: `drops.md`

**Interfaces:**
- Produces: CLAUDE.md gains a short "Which doc for which task" list (e.g. helper or Java work: forge-helper/NOTES.md index, then the topic; UI work: docs/design-system.md; card or ruling questions: docs/pipeline-notes.md; deploying: docs/deploying.md) and says the reference docs are read only for their task. workflow.md gains the rule "reference docs hold current rules, not history: how a rule came about belongs in the plan, the PR comment or docs/roadmap-archive.md" (user, 2026-12-03). workflow.md: "append findings headed Plan X Task N" becomes "add findings under the right NOTES.md topic, tagged with the plan and task". Rules stated in both files keep one home and a pointer.

- [ ] **Step 1:** Cut habits that are redundant or no longer earn their place; trim the rest to the rule plus a one-line why; the story goes (it lives in the plans and PR comments). Merge overlapping habits (the four on sample runs, targeted re-runs and refactor proofs are candidates). Resolve contradictions yourself where a later ruling or the current code settles them; put in `review.md` only those where you can't tell which side the user wants, with your proposal.
- [ ] **Step 2:** A `drops.md` line per dropped rule.
- [ ] **Step 3:** `rulings_check.py` exit 0; sizes against the targets; `file` for CRLF. Run `npm run check` from PowerShell in `site/` (comment edits). Expected: pass.
- [ ] **Step 4:** Commit: `docs: trim CLAUDE.md and workflow.md, add the doc map (plan 8a)`.

### Task 5: Reference docs

**Files:**
- Modify: `docs/design-system.md` (merge what still holds from `docs/UI_Plan/DESIGN.md` and `UI_IMPLEMENTATION_PLAN.md`; don't delete UI_Plan yet), `docs/pipeline-notes.md`, `forge-helper/README.md`, `docs/puzzle-format.md`, `docs/deploying.md`, `docs/compliance.md`, `README.md`, `site/README.md`, `site/scripts/visual/README.md`, `docs/mockups/README.md`, `docs/mockups/arena/README.md`
- Modify: `drops.md`, `review.md`

**Interfaces:**
- Produces: `review.md` gains a section "docs/UI_Plan: what was merged where, what would be deleted", and any contradictions found.

- [ ] **Step 1:** Each doc: cut what is redundant or obsolete; duplicates of another doc's rule become a pointer to its home; history trimmed; contradictions resolved, or to `review.md` only if you can't tell which side the user wants. forge-helper/README.md and puzzle-format.md are specifications: trim prose only, never a field, message or format rule. README.md is the public face: keep its sections, trim what duplicates docs/.
- [ ] **Step 2:** UI_Plan: compare against design-system.md and the current site (5d chose burgundy for the main button where DESIGN.md says gold). Merge only what still holds and isn't already there, with no dates.
- [ ] **Step 3:** `drops.md` lines. `rulings_check.py` exit 0; `file` for CRLF; `npm run check` from PowerShell in `site/`. Expected: pass, including design.test.ts.
- [ ] **Step 4:** Commit: `docs: trim the reference docs, fold UI_Plan into design-system (plan 8a)`.

### Task 6: Cross-doc check — STOP for the user afterwards

**Files:**
- Modify: `review.md`; create `sizes-after.txt`

- [ ] **Step 1:** Links: every relative markdown link and `path#anchor` in the in-scope docs resolves (a short script over the files; headings slugged as GitHub does). Fix broken ones.
- [ ] **Step 2:** Spot-check a sample of rules that were merged or turned into pointers: each is in its home.
- [ ] **Step 3:** `review.md` in final order, short: contradictions needing a ruling (with Claude's proposal), then the UI_Plan deletion list; sizes before/after per doc at the end. `drops.md` is not reviewed here; it goes in the PR comment.
- [ ] **Step 4:** STOP. Walk the user through `review.md`. Apply their rulings, delete `docs/UI_Plan/` if they approve its list, re-run Steps 1–2 and `rulings_check.py`.
- [ ] **Step 5:** Commit: `docs: apply the plan 8a review rulings`.

### Final

Final whole-branch review per workflow.md: a senior review of the docs for clarity and remaining contradictions, and a Limited-specialist pass that no Magic ruling still in force (pipeline-notes.md, the roadmap) was cut by accident or reworded into a different rule. Then the PR; its comment carries `drops.md` and the triage rulings. The roadmap's "merged" line is the PR's last commit once the user says it's ready; merging is asked separately.
