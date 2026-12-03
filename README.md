# What's the Play?

**Turn puzzles from real games, for Magic: The Gathering Limited players.** Each puzzle is a real board from a strong player's game at the start of their turn. You play the turn out under the full rules of Magic. Then the site replays what the expert actually did on the same board and lays out, decision by decision, where your line and theirs split.

**Play it: [whatstheplay.io](https://whatstheplay.io)** (free, no account; desktop browsers)

![A puzzle in play: the board, your hand, and the turn so far](docs/screenshots/play.png)

## Why

Limited players improve by asking "what was the best play here?". Real answers are hard to come by: a stream shows one player's turns, and a puzzle book shows hand-built positions. [17Lands](https://www.17lands.com/) publishes replay data from hundreds of thousands of Arena drafts. This project turns that data into practice puzzles, taken from real games and checked by a rules engine.

Training comes first and the game second. The goal is for players to see *what* the expert did differently, never to grade luck. Every play the site allows is one the real rules allow.

## How a puzzle works

1. **Play your turn.** You see the board, your hand, and both graveyards and exiles. The opponent is provably tapped out, so their only decisions are blocks and their own triggers, and the site plays those as they really happened. Mana, targets, timing, keywords and card text all follow the real rules, because every legal action comes from a precomputed graph built by the [Forge](https://github.com/Card-Forge/forge) rules engine.
2. **Lock in.** The Reveal replays your line and the expert's beat by beat on two boards. A timeline shows where they branch, a table compares each decision, and a summary shows where the turn ended for each of you (life totals, creatures lost, cards left in hand, mana left up).
3. **Nothing simulated is passed off as real.** When the game record doesn't settle something (a +1/+1 counter's target, a card drawn from an unknown library), the puzzle either rejects the turn or labels that decision as not graded.

![The Reveal: your turn beside the expert's, the branch timeline, and the decision table](docs/screenshots/reveal.png)

## The pipeline

Everything runs offline on the developer's machine. The site is static files on Cloudflare Pages, with no server, database or accounts, so running costs stay near zero however many people play.

```mermaid
flowchart LR
  A["17Lands replay data<br/>(per-turn summaries, CC BY 4.0)"] --> C
  B["Scryfall bulk card data"] --> C
  C["1. Candidate finder<br/>turns where the opponent<br/>is provably tapped out"] --> D
  D["2. History rebuild<br/>replay the game from turn 1<br/>in Forge to recover the board"] --> E
  E["3. Turn graph<br/>every legal line for the turn,<br/>built by Forge"] --> F
  F["4. Pin the expert's line<br/>the one path consistent<br/>with the record"] --> G
  G["5. Puzzle files<br/>(JSON, no player identifiers)"] --> H["Static site<br/>Svelte + TypeScript"]
```

**The hard part is that 17Lands replay data isn't a game log.** It is one row per game, with about 2,400 columns of per-turn summaries: cards drawn, lands played, spells cast, attackers, blockers, damage, and the player's hand at end of turn. It doesn't record the order of actions, the targets of most spells, or what's in the libraries. So the pipeline:

- **Finds candidate turns** where the opponent provably can't respond, so their only choices are blocks and their own triggers (`candidates.py`, `filters.py`). In *The Hobbit* (HOB), 323,114 games yield 24,229 candidate turns.
- **Rebuilds each game's history** by replaying every earlier turn, on both sides, in Forge. This recovers tokens, counters, Auras and Equipment, Saga chapters, graveyards and exile. Up to 8 consistent histories are carried, and the turn is dropped if they disagree at the puzzle turn (`history.py`).
- **Builds the whole turn's decision graph** in a Java helper that drives Forge over JSON lines on stdin/stdout (`forge-helper/`). Each node is a game state and each edge is a legal choice: cast, target, attack, block, order triggers, and so on.
- **Pins the expert's line**: it walks the graph and keeps only the paths that match everything the record says happened. A turn becomes a puzzle only when exactly one line survives, or when the leftover differences are clearly marked as not graded (`lines.py`, `matching.py`). **Never guessing silently** is the core rule, and every rejection is logged with its reason, so each change to the pipeline is measured by how many more turns it pins.
- **Writes puzzle files** that hold the starting position, the graph and the expert's line (`puzzle.py`, format in [docs/puzzle-format.md](docs/puzzle-format.md)). They use our own IDs (`HOB-001`), and the publish step refuses any file containing something shaped like a 17Lands draft ID.

The pipeline is set-agnostic: no set code appears in the source. Adding a set means pointing it at that set's replay file and card data, then running a Forge coverage check. The first set, HOB, has 32 puzzles live. The second, *Reality Fracture* (FRA), has 20,133 candidate turns. On a seeded 500-turn sample, support for its new mechanics raised the turns pinned from 4 to 147.

## Repository layout

| Path | What it is | Stack |
|---|---|---|
| [`pipeline/`](pipeline/) | The offline pipeline and its `python -m wtp` CLI (`fetch`, `candidates`, `history`, `expert-lines`, `puzzles`, `grade`, `publish`) | Python 3.12, standard library only at runtime; pytest, ruff, pyright |
| [`forge-helper/`](forge-helper/) | A JSON-lines server inside the Forge rules engine: loads positions, enumerates legal actions, builds turn graphs, replays histories | Java 21, Maven, Forge 2.0.15 built from source at a pinned release |
| [`site/`](site/) | The website: board, play controls, Reveal | Svelte 5, TypeScript, Vite; Vitest |
| [`tools/graph-explorer/`](tools/graph-explorer/) | A developer tool for browsing a turn graph by hand | Plain JS |
| [`docs/`](docs/) | Design spec, roadmap, plans, compliance notes, design system | Markdown |

**Tests:** about 800 Python, 420 Java and 830 site tests. They use small synthetic card sets (fake set code `TST`), never the downloaded data, and a pre-commit hook runs lint, formatting, type checks and tests.

## Security and data handling

- **Downloaded data is untrusted input.** 17Lands files, Scryfall data and card text are parsed as data: never executed, evaluated, or put into shell commands.
- **The site renders puzzle content as text only**: no `innerHTML` or similar with data. A strict Content-Security-Policy allows scripts only from the site itself (plus Cloudflare's cookieless analytics beacon) and images only from Scryfall's card-image hosts. Tests check both the policy and the absence of HTML injection points.
- **No player can be identified.** Puzzle files carry no 17Lands draft IDs, match numbers or anything else that links a puzzle to a player. The publish step and a release check both enforce this before any upload.
- **Deploys are gated.** A release check refuses to upload if the build holds a hidden puzzle, a source map, or any unexpected file. Deploy credentials are scoped to Cloudflare Pages only and never live in the repo.
- **Dependencies are pinned.** Forge comes only from the official Card-Forge repository at a pinned release, built from source, with upstream fix commits kept as named patches.

The full list of rules this project follows (Wizards' Fan Content Policy, Scryfall's and 17Lands' terms, Forge's GPL) is in [docs/compliance.md](docs/compliance.md).

## How it was built

This project was built by one developer working with AI coding agents (Claude Code), with a deliberate process around them. That process is documented in the repo:

- **[docs/workflow.md](docs/workflow.md)**: how work runs. Each plan is written in detail just before it starts, then checked by two independent reviewers before any code: a technical one, and a Magic Limited specialist for the game-judgment calls. Implementation is test-first, with a review after every task. Gates measure the pipeline's yield on fixed, seeded samples. Every change ships as a pull request after a final review.
- **[docs/superpowers/plans/](docs/superpowers/plans/)** and **[specs/](docs/superpowers/specs/)**: every plan and design doc, with the measurements and rulings made along the way.
- **[docs/roadmap.md](docs/roadmap.md)**: what's built, the yield at each stage, and what's deferred.
- **[CLAUDE.md](CLAUDE.md)**: the standing rules the agents work under (code conventions, security, third-party terms).

## Running it locally

The site runs from the puzzle files; generating them needs the full pipeline, including a Forge build.

```bash
# Pipeline (Python 3.12+)
python -m venv .venv && .venv/bin/pip install -e "pipeline[dev]"
.venv/bin/python -m pytest pipeline/tests

# Forge helper (JDK 21; downloads and builds Forge, several hundred MB)
bash forge-helper/setup-forge.sh
vendor/maven/bin/mvn -f forge-helper/pom.xml test

# Site (Node 24)
npm --prefix site ci
npm --prefix site run check      # svelte-check + vitest
npm --prefix site run dev
```

See [site/README.md](site/README.md) for generating puzzle files, and [forge-helper/README.md](forge-helper/README.md) for the helper's protocol.

## Credits and legal

What's the Play? is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

- **Card images and data** from [Scryfall](https://scryfall.com/). Not produced by or endorsed by Scryfall.
- **Game data** from [17Lands](https://www.17lands.com/), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and transformed into puzzles.
- **Rules engine**: [Forge](https://github.com/Card-Forge/forge) (GPL-3.0), run offline only. It is never bundled with or run on the site.
- **Display font**: Grenze by Omnibus-Type, under the SIL Open Font License 1.1.

The site is free and always will be. Nothing on it is gated behind payment or an account.

## License

[GPL-3.0-or-later](LICENSE). The Forge helper links against Forge, which is GPL-3.0, and the rest of the project uses the same license.
