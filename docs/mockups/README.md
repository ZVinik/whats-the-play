# Mockups

`board-v5.html` is the board mockup the spec validated (2026-10-23, from `.superpowers/brainstorm/`); `board-v5.png` is its screenshot at 1600×1000. It is the visual reference for the site. It builds its DOM with `innerHTML` and hand-scripted rules: take its layout and CSS, never its code (CLAUDE.md).

`reveal-graph.html` is the Reveal's branch graph, approved by the user on 2026-11-06 (plan 4b-3, Amendment 3): GitHub-style lanes as a scroll bar, notes only as tooltips. Its stops are illustrative.

`reveal-rows.html` is the Reveal's decision table and the graph dot's hover, approved by the user on 2026-11-09 (plan 4b-3, Amendment 12): one column per thing that happened, a double-height "Both" chip where the lines agree, a small You | Expert hover box. Its Main 2 column is illustrative.

`play-actions.html` is the play screen's action cluster (plan 5b, Task 5), for the user to approve before Task 6 builds it: six states (main phase, attackers, targets, upkeep trigger, mid-run, end step) with the current step named in the rail's `.go` box, the instruction on the centre line, one primary action, and one Lock in. Open it bare for all six stacked, or with `#1` to `#6` for one state at the window size. Its script only stamps the six frames from one template (`innerHTML`: never copy it); the card faces are placeholders.

`attack-targets.html` is the attack target picker and its answer and Reveal wording (plan 6 Task 15), for the user to approve before the site brief: a chip under each attacker ("→ Opponent / → Jace (3)") shown only when an option at the attack step has a target, defaulting to the opponent; then a table of the answer line and Reveal note per case. Static markup, placeholder faces.
