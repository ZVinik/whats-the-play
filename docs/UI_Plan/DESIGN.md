# What's the Play? UI/UX specification

## Scope and audit

Improve the existing desktop experience through small presentation changes. Preserve puzzle data, rules, legal actions, turn sequence, simulation, lock-in behavior, scoring, expert lines, decision matching, replay semantics, hash routes, and attributions.

I reviewed [the archive](https://whatstheplay.io/) and completed [HOB-001](https://whatstheplay.io/#/p/HOB-001) at 1348 × 936 CSS pixels. The homepage presented equally weighted archive entries with no visible daily selection, so I chose the first listed puzzle. I played Plains, attacked with Attercop, continued through the simulated block and damage, cast Large Bear in Main 2, and locked in. The result was **Matched 1 of 2**. I inspected shared and split replay, jumped to attackers in the graph, used Next to advance to blockers, and read the decision breakdown and end-state table. Component and sizing internals from the supplied spec should be checked against the current repo.

## Keep what works

- Keep the archive's one-turn explanation, dark battlefield, gold display type and prominent card art. The NYT daily-puzzle principle to borrow is a clear entry and completion moment.
- Preserve the opponent-above-player layout, physical tapped orientation, land stack counts, attachments, and combat divider. The contextual advance action and phase-grouped log made combat possible to follow.
- Keep the shared replay and synchronized You/Expert split. Selecting attackers took both boards to the relevant state. This is the clearest expression of the Lichess-inspired board-first review. Retain the graph, replay transport, simulation notices, grading reasons and end-state comparison.

## Live findings and priorities

| Priority | Observed friction | Recommended change |
| --- | --- | --- |
| P0 | At 1348 × 936 the sparse board filled almost the viewport and the hand was clipped by the board edge. Attercop measured about 83 × 116 px. The Large Bear image began near y=842 and its box extended to roughly y=976 before clipping. | Reserve real layout space for the hand and controls. Reduce surplus board height and size cards by mode. |
| P0 | The small active-phase pill sat by the life badge, far from the orange phase button. Green Lock in competed with the phase button. Lock in appeared in two places at the end step. | Put phase, instruction and next legal action together. Give each state one visually dominant action. |
| P0 | The score started around y=607, beneath the replay. Two Different entries described the same spell played in different phases. An ungraded attack and a Same end-of-turn entry made the denominator hard to infer. | Show the existing score at the top, explain what counts, and visibly connect the timing entries while retaining both grades. |
| P1 | The split boards were about 490 px each and the timeline about 285 px wide. Many replay permanents were around 48 px wide. Timeline labels were tiny and the legend sat outside the plot. | Allocate board space by actual card fit. Bring the legend into the graph and show the active beat and both actions in persistent text. |
| P1 | Five horizontal decision columns required scanning across nested panels. The end-state table was easier to scan and highlighted changes to life and creature deaths. The expert replay said “Your Large Bear attacks.” | Align decisions as rows, retain the end-state table and use perspective-neutral event copy. |
| P2 | The homepage presented only a grid of puzzle IDs. | Feature “Play today's puzzle” above the archive if the current data already identifies it. Leave date selection and scheduling to a separate product decision. |

## 1. Play surface

The supplied spec describes an existing 224 px card-width cap and a viewport-driven table minimum. Attercop was already well below the cap. Reserve space for the hand and controls before tuning card caps, pile widths and board whitespace together. Keep the existing content-aware row-fit logic and verify how `--w`, `--hand`, `--hand-row` and `--cols` interact before changing layout constants. The shell and surface dimensions are desktop trial values. Give real card fit priority when those values compete with legibility or access to controls. Keep positions stable during ordinary state changes and let the layout grow for crowded boards. If a region needs overflow, make its boundary and scrolling affordance clear and keep all targets reachable.

| Element | Initial CSS-pixel target |
| --- | --- |
| Outer shell | Centered, up to 1440 px, with 16–24 px gutters |
| Play surface | Up to roughly 1120 px including piles, plus a separate 240–272 px log and 12–16 px gap where space permits |
| Sparse desktop play area | Trial 600–660 px including hand and controls, excluding the site header. Grow with actual content. |
| Battlefield cards | Desktop trial 88–104 px, with 88–96 px at short laptop heights and 120–128 px as an upper cap. Dense soft floor 72–80 px. |
| Hand cards | 88–104 px, up to 108 px. Budget about 1.4 × card width in height plus space for outlines and fan rotation. |
| Replay permanents | Aim for 68–84 px in split mode. Trial a fallback below 64 px achievable width on either board. Share the scale across both lines. |
| Primary action | 44–48 px button height |

- Show full card faces for an ordinary five-card desktop hand. Use a mild fan or straight row that preserves titles and targets. For dense hands, use a labeled horizontal strip with visible overflow cues and keyboard focus that brings each card into view. Verify the existing preview path. Add a clear keyboard inspection affordance if needed, keeping inspection separate from casting or activating a card.
- Keep the opponent/player boundary, life totals, hand counts and land-play status readable. Place active phase and contextual instruction next to the main action. Keep full phase detail available. For attacker selection, show an outline or icon alongside the existing Attack and No attack choices. Preserve tappable, tapped, selected, targeted and unavailable states, with cues beyond color.
- Keep Undo reachable and group Reset, Skip and Speed as secondary controls. Retain the existing early lock-in path. At the end step, show one visually primary lock-in affordance using the existing handler and availability. Keep the puzzle ID, turn and scenario restriction readable. Group the header into puzzle identity, turn context, and utility controls. Let secondary controls wrap before reducing card sizes at smaller desktop widths.
- Keep “What happened” beside the board where desktop space permits and use an inline disclosure at smaller desktop widths. Retain event order, simulation attribution, pile counts and access to pile contents. Reduce texture contrast or heavy bevels after checking geometry and state cues.

## 2. Results and replay

### Score and transport

Show **Matched {matched} of {total}** once above the replay. Explain the existing graded unit and exclusions in plain language after checking the scoring contract, including its zero-graded case. Show “Same final position” separately if supported by existing data. Retain the simulation and other conditional notices. Keep the replay prominent and put a “Decisions” jump near the score if the breakdown is below the fold.

Group Restart, Previous, Play/Pause, Next and Speed near the active beat. Label the controls according to their existing behavior. Give each replay board a stable You or Expert heading and use neutral event copy such as “Large Bear attacks” for the expert.

### Turn timeline

Keep the shared path and blue/gold split. Add a “Turn timeline” heading and a nearby legend. Improve the contrast of phase labels. Show the active beat with a distinct row highlight and a semantic current-state indicator. A persistent readout should state the phase and both sides' actions, with the simulation notice on affected beats. Keep hover tooltips as secondary detail. Existing desktop beat hit regions measured roughly 200 × 34 px in this run. Preserve row-level targets and support the existing jump with mouse and keyboard.

Base split/stack decisions on achievable card width after allocating room for piles and graph. Trial a 220–252 px graph rail and move the timeline below the boards before squeezing both boards. Preserve the stacked fallback with clear headings. Preserve the shared board and one replay controller.

### Decision breakdown and end state

- Use aligned columns for phase/decision, You, Expert, and verdict/reason. Let long actions and reasons wrap. Retain every grading category, timing reference and explanation. Pair status color with text.
- Use “Timing difference” to explain the existing verdict for both Large Bear rows, with the counterpart phase named or linked. Preserve both source entries and their scoring treatment. Mark contextual rows outside the score only when existing metadata supports it. Replace blank markers with “No recorded action” only where that is accurate.
- Keep “Where the turn ended” as a semantic table with wrapping card names and readable differences. Preserve the expert held-up plays section and keep its empty state compact. Add “View in replay” only for decisions with an unambiguous existing beat mapping. Call the same jump handler used by the graph.

## 3. Visual system

### Palette

Map the palette to the existing shared CSS tokens. Use the same player blue and expert gold in the replay headings, paths and legend.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#101318` | Page background |
| `--panel` | `#191F27` | Primary panels |
| `--raised` | `#242D38` | Raised controls and selection surfaces |
| `--line` | `#35404D` | Subtle dividers |
| `--ink` | `#F1EEE7` | Primary text |
| `--muted` | `#ABB5C2` | Secondary text |
| `--gold` | `#D0AC68` | Puzzle identity and the current primary action |
| `--player` | `#8AB7DE` | Your replay line |
| `--expert` | `#D0AC68` | Expert replay line |
| `--ok` | `#58A77A` | Same / match |
| `--diff` | `#E08A55` (proposed; was `#D7A84B`) | Different / timing difference. Must read clearly apart from `--expert` and `--gold` (user, 2026-11-10): an amber Different next to the gold Expert line looked the same. Confirm on a screenshot against `--miss`. |
| `--miss` | `#CF7676` | Error or invalid action |

Use dark text on a filled gold primary button and verify contrast on the rendered surfaces. Keep ordinary differences amber and reserve red for errors. Pair outcome colors with labels or icons. Preserve the existing distinct `--atk` and `--tgt` states and visible keyboard focus.

### Typography, spacing and shape

| Element | CSS-pixel target |
| --- | --- |
| Page title | 22–26 px |
| Section heading | 16–20 px |
| Result score | 20–24 px |
| Body, controls and decision text | 14–16 px |
| Persistent metadata and graph labels | 12–13 px |
| Spacing scale | 4, 8, 12, 16, 24, 32 px |
| Corner radii | 8 px controls, 12 px panels, 14 px play surface |

Keep Grenze for the brand and occasional headings and use the existing sans-serif for controls, body text and graph labels. Keep the play surface charcoal with a subtle zone divider and at most one soft radial highlight. Use a clear primary fill and quiet secondary controls, with restrained gradients and shadows. Retain reduced-motion support.

The initial animation briefly displayed black card faces before art settled. If this is reproducible on a slow connection, give loading cards a stable frame with a readable name while preserving draw and replay timing.

## 4. Boundaries and release criteria

Use the existing App, Board, Card, Reveal and Comparison components and shared CSS. Verify names and layout constants against the repo. Reuse existing Svelte state, handlers, tokens and card primitives. Update CSS and any coupled split/stack calculations together. Verify `splitWidth`, `stacks`, `FLOOR` and `lane` in the current replay component when tuning geometry. Keep gameplay, puzzle data, scoring and expert modules outside the patch.

- At 1366 × 768 HOB-001 shows the ordinary hand, active phase and current action on load. At 1440 × 900 the same layout stays compact. Crowded states can scroll intentionally, with every card and control reachable and no horizontal page overflow.
- Results show the same score before scrolling. You/Expert labels and the selected beat remain clear, and the boards, graph and transport stay synchronized. Every existing grading reason and end-state detail remains available.
- Verify 1440 × 900, 1366 × 768, and 1024 × 768. Check keyboard navigation. Verify focus, 200% zoom reflow, reduced motion, wrapping and card inspection. Set breakpoints from real card fit.
