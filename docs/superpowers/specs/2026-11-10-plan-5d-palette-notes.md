# Plan 5d groundwork: the base palette

Input for plan 5d's plan, written while 5b's Gate B ran. Not a decision. The user chooses the palette at 5d's gate, on screenshots.

## Scope

5d changes the shared colour tokens (page, panels, text, verdicts, You and Expert, the primary action) and leaves the `/* Board */` and `/* Cards */` groups at their values (spec, 5d). That leaves about 45 shared colour tokens in `site/src/tokens.css`.

## The base palette: 5 hues and one grey ramp

Every shared colour token becomes a `var()` of one of these, or a `color-mix()` of one with the page colour. A swap is then an edit to the base lines alone.

| Base | Role | Tokens that point at it today, by value |
| --- | --- | --- |
| `--gold` | brand, Expert, the primary action, focus | `--gold`, `--gold-soft` (a tint), `--step-now`, `--step-now-deep`, `--step-done` (already a mix), `--action-*` (a gradient of it) |
| `--blue` | You, targets | `--tgt` (the Reveal's You lane uses it), `--card-playable-ring`, `--hint-ink` (tints) |
| `--green` | Same, the affirmative button | `--ok`, `--ok-ink` (tint), `--ok-fill` (mix), `--go`, `--go-hover` |
| `--different` | Different | `--diff`, `--diff-ink` (tint), `--diff-fill` (mix) |
| `--red` | Only you, Only the expert, errors | `--miss`, `--miss-ink`, `--miss-fill`, `--alert-ink`, `--atk`, `--attack-*` |
| `--grey-0` … `--grey-7` | page, panels, lines, text | below |

### The grey ramp

Today's greys, merged where two are near-duplicates:

| Step | Today | Merges |
| --- | --- | --- |
| `--grey-0` | `--bg` #08090b | `--tip-bg` #0d1117, `--table-head` #11151b (both near the page) |
| `--grey-1` | `--panel` #151920 | `--glass` (the panel, translucent) |
| `--grey-2` | `--raised` #1d222b | `--pill-bg` #222731, `--neutral-fill` #2a2f38 |
| `--grey-3` | `--raised-hover` #262c37 | `--line-faint` #242a33 |
| `--grey-4` | `--line` #2a303b | |
| `--grey-5` | `--line-strong` #39404d | |
| `--grey-6` | `--muted` #9aa3b2 | `--caption` #aeb6c4, `--graph-both` #8a93a3 |
| `--grey-7` | `--ink` #e8e8e8 | `--ink-soft` #c9d1db, `--pill-ink` #bcc3cf (both step 6½: keep one in-between step if a screenshot shows the loss) |

The merges are the open question for the user: four greys between `--muted` and `--ink` today (#9aa3b2, #aeb6c4, #bcc3cf, #c9d1db) become two or three.

## Different must leave the gold family

The spec proposes `#E08A55` (orange) for Different. Measured against the DESIGN.md palette's gold `#D0AC68`, it is no further from gold than today's amber: CIE76 ΔE 24 in both cases. It is also close to the error red (ΔE 28 to `#CF7676`). An orange Different sits between gold and red, the two colours it must not be confused with.

A hue outside the warm range does better (ΔE, on the DESIGN.md page `#101318`):

| Different | Contrast on page | vs gold | vs red | vs You blue | vs Same green |
| --- | --- | --- | --- | --- | --- |
| orange `#E08A55` | 7.0 | 24 | 28 | 74 | 68 |
| **violet `#B497E6`** | 7.5 | **79** | **53** | 34 | 81 |
| lilac `#C39BD3` | 7.9 | 66 | 41 | 30 | 72 |
| magenta `#D27FB4` | 6.6 | 65 | 30 | 47 | 80 |
| teal `#4FC1B4` | 8.5 | 58 | 73 | 37 | 21 (too near Same) |

Recommendation: violet `#B497E6`. It is far from gold and red and still reads apart from the You blue. Confirm on a screenshot beside the red and the blue, as the spec asks.

## Candidate palettes

WCAG contrast of each text and hue colour on the page / on a panel (4.5 is AA for body text). ΔE between Different and gold, Different and red, You and gold.

| Palette | ink | muted | gold | blue | green | Different | red | ΔE diff–gold | diff–red | blue–gold |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Current | 16.3/14.4 | 7.8/6.9 | 8.5/7.5 | 7.9/7.0 | 6.3/5.6 | 9.1/8.0 | 5.0/4.4 | 24 | 57 | 94 |
| A. DESIGN.md softer | 16.1/14.3 | 9.0/8.0 | 8.7/7.7 | 8.8/7.8 | 6.4/5.7 | 7.0/6.3 | 5.8/5.1 | 24 | 28 | 65 |
| B. Slate, cooler | 16.6/15.1 | 8.6/7.8 | 8.9/8.1 | 8.4/7.7 | 6.9/6.3 | 7.0/6.4 | 5.9/5.4 | 28 | 23 | 68 |
| C. Warm parchment | 16.0/14.8 | 8.2/7.6 | 8.9/8.2 | 8.7/8.0 | 6.6/6.1 | 6.5/6.0 | 5.6/5.2 | 29 | 23 | 67 |
| D. Ink, higher contrast | 17.4/15.6 | 9.8/8.8 | 9.5/8.6 | 10.2/9.1 | 7.7/7.0 | 7.8/7.0 | 6.7/6.1 | 28 | 27 | 67 |

The values (page, panel, raised, line, ink, muted, gold, blue, green, Different as orange, red):
- A: `#101318 #191F27 #242D38 #35404D #F1EEE7 #ABB5C2 #D0AC68 #8AB7DE #58A77A #E08A55 #CF7676` (DESIGN.md).
- B: `#0F1217 #171C24 #212833 #323B48 #EEF1F5 #A7B0BD #CFAE6E #7FB2E5 #5AAD83 #E3875A #D97373`.
- C: `#121110 #1C1A18 #272421 #3A3631 #F2ECE1 #B3AA9C #D4AD62 #8FB4D9 #62A77C #DE7F50 #D0716E` (warm greys; check beside card art, which is warm).
- D: `#0B0D11 #151A21 #202631 #313A47 #F4F2EE #B0B9C6 #D6B06A #93C0EA #5FB487 #EC8C58 #E07B7B`.

Every candidate passes AA for every text and hue colour on both the page and a panel; the current red on a panel (4.4) is the only miss today. In all four, Different should be violet rather than orange (see above). Each would be screenshotted on the style page and on a real puzzle, as the roadmap says.

Not yet done: candidates from a palette site such as colorhunt.co (user, 2026-11-10). These four are hand-built around DESIGN.md's values; 5d's plan adds the colorhunt ones and runs the same checks on them.
