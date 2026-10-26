# Plan 2: Forge Java Helper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Java helper running inside Forge that loads an exact position, explores every legal decision the expert can make through the whole turn (with one seeded opponent reply wherever the opponent decides), and returns the complete turn graph to the Python pipeline over JSON lines on stdin/stdout.

**Architecture:** A Maven module `forge-helper/` (GPL-3.0) built against Forge 2.0.15, which is built from source into a gitignored `vendor/forge/`. The expert's player gets an `EnumeratingController` (a `PlayerControllerAi` subclass) that, at every decision, either follows a scripted prefix of choice indices or stops the run by throwing `NeedChoice` with the options. The graph is built by depth-first search that **replays from the loaded position** for each prefix, so no mid-resolution game copying is needed. Priority, attack, and end positions are merged by a fingerprint that ignores card IDs. The opponent is Forge's AI, reseeded from (seed, fingerprint) at every position so the same position always gets the same reply. A thin Python client (`wtp.forge`) runs the helper as a subprocess.

**Tech Stack:** Java 17 bytecode on the installed JDK 21; Apache Maven 3.9.11; Forge `forge-2.0.15` (tag object `b18e110a…`, commit `4ec5f1a2c32fa90ecb983a72b9eb47aa5c5d7676`); Gson 2.13.2 and TestNG 7.10.2 (the versions Forge itself already uses, so no new libraries enter the build); maven-shade-plugin 3.6.0. Python side: standard library only, pytest as in plan 1.

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md). Read "Constraints" (rules engine), "Offline pipeline" step 4 and the helper paragraph, "Puzzle selection" 3, "Opponent decisions", "Risks" (Forge nondeterminism, graph explosion), and "Left to the builder". Also [CLAUDE.md](../../../CLAUDE.md), especially the Forge rules.

**Where this plan sits:** Plan 2 of 4. Plan 1 (merged) writes candidate turns. Plan 3 rebuilds each game's history into a `Position` (this plan's input format), finds the expert's line in this plan's graph, and reconstructs the real blocks with this plan's `blocks` command. Plan 4 turns graphs into puzzle files and the site.

## Global Constraints

- **Forge source:** only `https://github.com/Card-Forge/forge`, tag `forge-2.0.15`, checked to resolve to commit `4ec5f1a2c32fa90ecb983a72b9eb47aa5c5d7676`, built from source. Never a prebuilt bundle. Forge runs only on the developer's machine; nothing from `forge-helper/` or `vendor/` ever reaches the site.
- **GPL-3.0:** `forge-helper/LICENSE` holds the GPL-3.0 text, and every Java file starts with `// SPDX-License-Identifier: GPL-3.0-or-later`.
- **Downloads need the user's go-ahead** (memory rule): stop at Task 1 Step 1 and ask before cloning Forge (a shallow clone is several hundred MB, mostly card scripts) and downloading Maven plus Forge's Maven dependencies (a few hundred MB more).
- **Pinned versions** everywhere: Maven 3.9.11, Forge 2.0.15, Gson 2.13.2, TestNG 7.10.2, shade 3.6.0. No other Java dependency.
- **Set-agnostic:** no set code in `forge-helper/` or `pipeline/src/`. Java tests use long-reprinted core cards that Forge certainly has (Grizzly Bears, Hill Giant, Forest, Mountain, Shock, Opt, ...); Python tests use the fake set `TST` and a fake helper.
- **Seeds:** every graph request carries an explicit `seed`. `MyRandom.setRandom(new Random(nodeSeed(seed, fingerprint)))` before every run step that can consult randomness; no `SecureRandom` path stays live.
- **Protocol stdout is sacred:** Forge prints to `System.out`. The helper keeps the real stdout for protocol lines only and points `System.out` at `System.err` before Forge loads.
- **Completeness over size** (spec, Puzzle selection 3): a graph is either `complete`, `too_large`, or `unsupported`. Nothing is pruned silently. A decision the helper can't enumerate makes the whole graph `unsupported`, never a guess.
- Every commit passes the pre-commit hook (extended in Task 1 to run the Java tests when `forge-helper/` changes). Never `--no-verify`.
- Follow CLAUDE.md's code conventions: comments explain why, code stays short, tests come first.

## Decisions this plan makes (the spec left them to the builder)

1. **Replay from the root, not game copies.** Each graph node is reached by replaying its choice-index path from a freshly loaded position. Slower (cost grows with depth) but needs no copy of a game mid-resolution, which `GameCopier` doesn't promise. Determinism makes it sound; the verify-twice check (Task 8) guards it.
2. **Which positions merge.** Only *settled* nodes merge: `priority`, `attackers`, and `end`. Sub-decisions inside a cast or resolution (`targets`, `payment`, `modes`, `cards`, ...) are never merged, because part of their state is inside Forge's half-built spell, not the board.
3. **Fingerprint.** SHA-256 of a canonical JSON view: turn, phase, players' life, lands played and floating mana, each zone's cards described *without IDs* (name, tapped, sick, counters, damage, power/toughness, token, sorted keywords including granted ones, and attachment as the host's description), each player's command zone (Forge's effect cards, by name and rules text, with what they affect as card descriptions), zones sorted as multisets except library and stack (ordered), stack objects with their targets as descriptions, plus the combat assignment. Two identical Forests are interchangeable. *Amended after the final review:* the first version had no keywords, effects or stack targets, so Jump on the Bears and Jump on the Giant were one position. A golden test pins the canonical form.
4. **Where the expert gets a priority node.** MAIN1, MAIN2, after attackers are declared, after blockers are declared, the first-strike damage step if it happens, and the end step, and only while the stack holds no object of the expert's (they resolve in order). A priority point whose only option is "pass" is collapsed. Rationale: with a tapped-out opponent, instants cast in beginning of combat, the combat damage step, or end of combat reach the same positions as an adjacent kept step, and responding to one's own spell almost never changes the outcome. This is the one place the plan trades completeness for size; flagged for the user's review.
5. **Any choice with exactly one distinct option creates no node.** Options at a node are deduplicated by (label with card IDs replaced by card descriptions, child). A card's description includes the cards attached to it, the effects on it and, for a library card, its place. *Amended after the final review:* a play Forge rolls back for lack of payment (an unaffordable kicker, a target-raised cost) is no legal action; its option is dropped, so a node can keep one option and options carry their `index`.
6. **Mana payment** is a decision: which set of mana ability activations pays the cost, deduplicated by the resulting position. Every ability whose cost includes `{T}` or sacrificing the source itself is a source, used at most once: plain lands and mana creatures, Treasures and other sacrifice-for-mana, pay-life sources, and **filters**, whose own mana cost is added to what the rest of the chosen set must pay. So "crack the Treasure or tap the land" and "filter for colors or leave a land open" are real choices in the graph. Only repeatable mana abilities (neither `{T}` nor sacrificing itself, e.g. Ashnod's Altar) or ones with a variable amount make the graph `unsupported` with reason `mana_source`.
7. **Size cap:** `max_nodes` default **5000**. Plan 3 tunes it from the measured yield. The graph also reports `root_options` (distinct options at the root) so plan 3 can apply "about 10 or fewer".
8. **Opponent hidden cards** are placeholders: `hand_count` / `library_count` fill the opponent's zones with `Wastes` (a card that can't be cast or played on the expert's turn), shown in the view as `{"hidden": true}`.

## Review Focus

1. **Forge writes to stdout mid-request** (card loading, AI logs): the protocol stream must contain only JSON lines. Test: Task 1, `ServeTest.forgeChatterNeverReachesProtocol`.
2. **Forge swallows the control-flow signal** (`catch (Exception)` inside effect resolution): `NeedChoice` and `Unsupported` extend `Error`, and a choice made during resolution (Opt's scry) must still surface as a node. Test: Task 4, `RunnerTest.resolutionChoiceSurfacesAsNode`.
3. **Same position, different path, different opponent reply** (the random stream drifts with the path): blocks must depend only on (seed, fingerprint). Test: Task 6, `CombatTest.blocksDependOnlyOnPosition`.
4. **A bad request** (unknown card name, malformed JSON, an exception inside Forge) must return `{"ok": false, ...}` and leave the helper serving. Tests: Task 1 `ServeTest.badLineKeepsServing`, Task 2 `PositionTest.unknownCardIsAnError`, Task 7 `GraphTest.forgeExceptionIsAnErrorReply`.
5. **The helper hangs or dies** (Forge AI loop, out of memory): the Python client must time out, kill the process, and raise, never block the pipeline. Test: Task 3, `test_hung_helper_times_out`.

---

## File Structure

```
.gitignore                       # + vendor/
.githooks/pre-commit             # + Java tests when forge-helper/ is staged
forge-helper/
  LICENSE                        # GPL-3.0 text
  README.md                      # setup, run, protocol reference (the protocol's one home)
  setup-forge.sh                 # pinned Maven + Forge checkout and build into vendor/
  pom.xml
  src/main/java/wtp/helper/
    Main.java                    # JSON-lines loop, stdout isolation, command dispatch
    ForgeRuntime.java            # one-time headless FModel init
    Position.java                # input records (Gson) + to Forge GameState lines
    Games.java                   # new two-player Game from a Position, controllers wired
    View.java                    # Game -> JSON view, fingerprint, card descriptions
    NeedChoice.java  Unsupported.java  Choice.java
    Chooser.java                 # follows a prefix, throws NeedChoice past it
    EnumeratingController.java   # PlayerControllerAi subclass for the expert
    ManaPayments.java            # distinct payments for a cost
    Combat.java                  # attacker subsets, block listing, block overrides
    TurnRunner.java              # run one prefix to a choice or the end of the turn
    GraphBuilder.java            # DFS, merging, cap
  src/test/java/wtp/helper/      # TestNG; ForgeTest base class inits FModel once
vendor/                          # gitignored: maven/, forge/
pipeline/src/wtp/
  paths.py                       # + repo_root(), forge_checkout(), helper_jar()
  forge.py                       # ForgeHelper client, build_graph, coverage
  cli.py                         # + forge-coverage, graph
pipeline/tests/
  fake_helper.py  test_forge.py
```

Commands (repo root, Git Bash):
- Java tests: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`
- Java build: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`
- Python tests: `.venv/Scripts/python -m pytest pipeline/tests -q`

---

### Task 1: Forge build, helper skeleton, and the protocol loop

**Files:**
- Create: `forge-helper/setup-forge.sh`, `forge-helper/pom.xml`, `forge-helper/LICENSE`, `forge-helper/README.md`, `forge-helper/src/main/java/wtp/helper/{Main,ForgeRuntime}.java`, `forge-helper/src/test/java/wtp/helper/{ForgeTest,ServeTest}.java`
- Modify: `.gitignore`, `.githooks/pre-commit`

**Interfaces:**
- Produces:
  - `Main.serve(BufferedReader in, PrintStream out)`: reads one JSON object per line, writes exactly one JSON object per line. Every reply echoes the request's `id`. Success: `{"id":…,"ok":true,…}`. Failure: `{"id":…,"ok":false,"error":<code>,"detail":<text>}` with codes `bad_request`, `unknown_command`, `unknown_card`, `forge_exception`. Commands registered in a `Map<String, Function<JsonObject, JsonObject>>`; this task adds `ping` → `{"forge":"2.0.15"}`.
  - `Main.main`: saves `System.out` as the protocol stream, then `System.setOut(System.err)`, sets `java.awt.headless=true`, calls `ForgeRuntime.init()`, then `serve(stdin, protocolOut)`.
  - `ForgeRuntime.init()`: idempotent; `GuiBase.setInterface(new GuiDesktop())`, `FModel.initialize(null, prefs -> { LOAD_CARD_SCRIPTS_LAZILY=true; UI_LANGUAGE="en-US" })` (pattern from Forge's `forge-gui-desktop/src/test/java/forge/ai/AITest.java`).
  - `ForgeTest` (test base): `@BeforeClass` calls `ForgeRuntime.init()`.
  - Run contract: `java -jar forge-helper/target/forge-helper.jar` with working directory `vendor/forge/forge-gui` (Forge resolves `res/` relative to it in both release and git builds). The Maven surefire config sets the same `workingDirectory`.

- [ ] **Step 1: Ask the user before downloading.** Tell them: Maven 3.9.11 (~10 MB), a shallow clone of Forge at `forge-2.0.15` (several hundred MB), and Forge's Maven dependencies (a few hundred MB). Wait for a yes.

- [ ] **Step 2: Write `forge-helper/setup-forge.sh`** (bash, idempotent, `set -euo pipefail`):
  - Maven: download `https://archive.apache.org/dist/maven/maven-3/3.9.11/binaries/apache-maven-3.9.11-bin.zip` and its `.sha512`, verify with `sha512sum`, extract with `.venv/Scripts/python -I -m zipfile -e` into `vendor/`, rename to `vendor/maven`.
  - Forge: `git clone --depth 1 --branch forge-2.0.15 https://github.com/Card-Forge/forge vendor/forge`, then fail unless `git -C vendor/forge rev-parse HEAD` equals `4ec5f1a2c32fa90ecb983a72b9eb47aa5c5d7676`.
  - Build: `vendor/maven/bin/mvn -f vendor/forge/pom.xml -pl forge-gui-desktop -am install -DskipTests`.
  - Add `vendor/` to `.gitignore`.

- [ ] **Step 3: Run it.** Run: `bash forge-helper/setup-forge.sh`. Expected: ends with Maven's `BUILD SUCCESS`, and `~/.m2/repository/forge/forge-gui-desktop/2.0.15/` exists.

- [ ] **Step 4: Write `forge-helper/pom.xml`.** `groupId wtp`, `artifactId forge-helper`, `<maven.compiler.release>17</maven.compiler.release>`; dependencies `forge:forge-gui-desktop:2.0.15`, `com.google.code.gson:gson:2.13.2`, `org.testng:testng:7.10.2` (test); surefire `workingDirectory` `${project.basedir}/../vendor/forge/forge-gui` and `argLine -Djava.awt.headless=true`; shade 3.6.0 producing `target/forge-helper.jar` with `Main-Class wtp.helper.Main`.

- [ ] **Step 5: Write the failing tests** (`ServeTest extends ForgeTest`):

```java
@Test public void pingRepliesWithForgeVersion() {
    List<JsonObject> out = serve("{\"id\":1,\"cmd\":\"ping\"}");
    assertEquals(out.get(0).get("id").getAsInt(), 1);
    assertTrue(out.get(0).get("ok").getAsBoolean());
    assertEquals(out.get(0).get("forge").getAsString(), "2.0.15");
}
@Test public void badLineKeepsServing() {
    List<JsonObject> out = serve("not json", "{\"id\":2,\"cmd\":\"nope\"}", "{\"id\":3,\"cmd\":\"ping\"}");
    assertEquals(out.get(0).get("error").getAsString(), "bad_request");
    assertEquals(out.get(1).get("error").getAsString(), "unknown_command");
    assertTrue(out.get(2).get("ok").getAsBoolean());
}
@Test public void forgeChatterNeverReachesProtocol() {
    // a command handler that prints to System.out mid-request, registered for this test
    // assert: every protocol line parses as a JSON object; the chatter is absent from it
}
```
`serve(String... lines)` is a test helper that runs `Main.serve` over a `ByteArrayOutputStream` and parses each output line.

- [ ] **Step 6: Run to verify they fail.** Run the Java tests. Expected: compilation failure (`Main` missing).

- [ ] **Step 7: Implement `Main` and `ForgeRuntime`.** A handler exception becomes `forge_exception` with the exception's class and message as `detail`; the loop continues.

- [ ] **Step 8: Run to verify they pass.** Expected: `Tests run: 3, Failures: 0`.

- [ ] **Step 9: Extend the pre-commit hook.** If `git diff --cached --name-only` lists anything under `forge-helper/`: fail with "run forge-helper/setup-forge.sh first" when `vendor/maven/bin/mvn` is missing, else run the Java tests. Write `forge-helper/README.md`: what the helper is, the GPL notice, setup, how to run, and a "Protocol" section that each later task extends.

- [ ] **Step 10: Commit**

```bash
git add .gitignore .githooks/pre-commit forge-helper/
git commit -m "feat(helper): Forge 2.0.15 build and JSON-lines helper skeleton"
```

---

### Task 2: Positions in and out

**Files:**
- Create: `forge-helper/src/main/java/wtp/helper/{Position,Games,View}.java`
- Test: `forge-helper/src/test/java/wtp/helper/PositionTest.java`

**Interfaces:**
- Consumes: `Main` command map, `ForgeTest`.
- Produces:
  - `record Position(int turn, PlayerPos expert, PlayerPos opponent)`; `record PlayerPos(int life, int landsPlayed, List<CardPos> hand, List<CardPos> battlefield, List<CardPos> graveyard, List<CardPos> exile, List<CardPos> library /* top first */, int handCount, int libraryCount)`; `record CardPos(int id, String name, boolean tapped, boolean sick, Map<String,Integer> counters, Integer attachedTo, int damage, boolean token)`. Missing JSON fields default to empty/false/0. `handCount`/`libraryCount` add `Wastes` placeholders after the listed cards.
  - `Position.toStateLines() -> List<String>`: Forge `GameState` format: `turn=`, `activeplayer=p0`, `activephase=MAIN1`, `p0life=`, `p0landsplayed=`, `p0hand=`/`p0battlefield=`/… as `;`-separated cards with `|` modifiers `Id:<n>`, `Tapped`, `SummonSick`, `Counters:P1P1=1,…`, `AttachedTo:<id>`, `Damage:<n>`, `IsToken`. The expert is `p0`, the opponent `p1`.
  - `Games.load(Position p, long seed) -> Loaded`: `record Loaded(Game game, Player expert, Player opponent, Set<Integer> hiddenIds)`. Two players registered expert first, each a `LobbyPlayerAi` with AI profile `"Default"`; applies the state with `forge.game.GameState.parse(lines)` then `applyToGame(game)`. Throws `UnknownCard(name)` (mapped to `unknown_card`) before touching Forge if `StaticData.instance().getCommonCards().getCard(name)` is null after `attemptToLoadCard(name)`.
  - `View.of(Loaded l) -> JsonObject`: `{"turn","phase","active", "expert":{life, lands_played, hand, battlefield, graveyard, exile, library}, "opponent":{…}, "stack":[…], "combat":[{"attacker":id,"blockers":[ids]}]}`; each card `{id,name,tapped,sick,counters,attached_to,damage,power,toughness,token}` or `{id,"hidden":true}` for placeholders.
  - `View.fingerprint(JsonObject view) -> String` (hex SHA-256, Decision 3) and `View.describe(Card c) -> JsonObject` (a card's ID-free description, reused for labels).
  - Commands: `check_cards {names:[…]}` → `{"missing":[…]}`; `load {position}` → `{"state":view,"fingerprint":…}`.

- [ ] **Step 1: Write the failing tests**

```java
@Test public void roundTripKeepsEveryField() {
    // expert: battlefield Forest(tapped), Grizzly Bears(sick, P1P1=1, damage 1); hand Hill Giant;
    //         library [Opt, Shock] in that order. opponent: life 7, handCount 2, libraryCount 5.
    JsonObject v = View.of(Games.load(pos, 1));
    // assert each field reads back; opponent hand is two {"hidden":true}; library order Opt, Shock;
    // Bears power 3 (counter) and damage 1
}
@Test public void unknownCardIsAnError()          // load with "Not A Real Card" → reply error "unknown_card", detail names it
@Test public void checkCardsListsMissing()        // ["Grizzly Bears","Not A Real Card"] → missing == ["Not A Real Card"]
@Test public void auraAttachmentSurvivesLoad()    // Pacifism attachedTo Bears → Bears can't attack (CombatUtil.canAttack false)
@Test public void fingerprintIgnoresIdsAndOrder() // same cards, different ids and list order → equal
@Test public void fingerprintSeesState()          // tap one Forest, or add a counter → different
@Test public void identicalCardsAreInterchangeable() // Forest(1,tapped)+Forest(2) == Forest(1)+Forest(2,tapped)
```

- [ ] **Step 2: Run to verify they fail** (missing classes).
- [ ] **Step 3: Implement `Position`, `Games`, `View`** and register the two commands.
- [ ] **Step 4: Run to verify they pass.** Expected: all `PositionTest` tests pass.
- [ ] **Step 5: Document** the position and view JSON in the README's Protocol section.
- [ ] **Step 6: Commit** `feat(helper): load positions and fingerprint game views`

---

### Task 3: Python client and Forge coverage check

**Files:**
- Create: `pipeline/src/wtp/forge.py`, `pipeline/tests/fake_helper.py`, `pipeline/tests/test_forge.py`
- Modify: `pipeline/src/wtp/paths.py`, `pipeline/src/wtp/cli.py`, `pipeline/tests/test_cli.py`

**Interfaces:**
- Consumes: the `ping`, `check_cards` commands; `CardDb.set_cards(set_code)` from plan 1.
- Produces:
  - `paths.repo_root() -> Path`, `paths.forge_checkout() -> Path` (`vendor/forge`), `paths.helper_jar() -> Path` (`forge-helper/target/forge-helper.jar`).
  - `class HelperError(Exception)` with `code: str`.
  - `class ForgeHelper` (context manager): `__init__(self, cmd: list[str] | None = None, cwd: Path | None = None, timeout: float = 600.0)`; the default `cmd` is `["java", "-jar", str(helper_jar())]` and `cwd` is `forge_checkout() / "forge-gui"`; `request(self, cmd: str, **fields) -> dict` sends `{"id": n, "cmd": cmd, **fields}`, returns the reply, raises `HelperError(code)` on `ok: false`, and on timeout or process death kills the process and raises `HelperError("helper_died")`. Arguments go as a list, never through a shell; untrusted card names travel only inside JSON.
  - `missing_cards(helper: ForgeHelper, names: list[str]) -> list[str]`.
  - CLI `forge-coverage --set SET [--data-dir]`: prints `N of M cards missing from Forge` and the names; exit code 1 when any are missing.
  - `fake_helper.py`: a protocol stand-in for tests, behavior chosen by argv (`echo`, `hang`, `die`, `error`).

- [ ] **Step 1: Write the failing tests**

```python
def test_request_round_trip(fake):          # fake echo → request("ping") returns {"id": 1, "ok": True, ...}
def test_error_reply_raises_with_code(fake) # fake error → HelperError, .code == "unknown_card"
def test_hung_helper_times_out(fake):       # fake hang, timeout=1 → HelperError("helper_died") within ~2 s; process gone
def test_dead_helper_raises(fake)           # fake die → HelperError("helper_died")
def test_forge_coverage_cli(tmp_path, monkeypatch)
    # TST set with Bear, Forest; a fake whose check_cards reports ["Bear"] missing
    # → exit 1, output contains "1 of 2 cards missing" and "Bear"
@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_ping_and_coverage()    # real jar: ping ok; missing_cards(["Grizzly Bears", "Not A Real Card"]) == ["Not A Real Card"]
```
`fake` is a fixture returning a `ForgeHelper` factory over `[sys.executable, "-I", fake_helper.py, mode]`.

- [ ] **Step 2: Run to verify they fail.** Run: `.venv/Scripts/python -m pytest pipeline/tests/test_forge.py -q`. Expected: `ModuleNotFoundError: No module named 'wtp.forge'`.
- [ ] **Step 3: Implement** `paths` additions, `forge.py` (a reader thread with a queue gives the timeout), and the CLI command.
- [ ] **Step 4: Run all Python tests.** Expected: all pass (the real-helper test skipped).
- [ ] **Step 5: Run the real coverage check once.** `WTP_FORGE=1 .venv/Scripts/python -m pytest pipeline/tests/test_forge.py -q`, then `.venv/Scripts/python -m wtp forge-coverage --set HOB`. Expected: the test passes; HOB reports `0 of 188 cards missing` or close (the spec found all 188 non-basic HOB cards). Record any missing names in the roadmap.
- [ ] **Step 6: Commit** `feat(pipeline): Forge helper client and card coverage check`

---

### Task 4: Decision capture and the turn runner

**Files:**
- Create: `forge-helper/src/main/java/wtp/helper/{Choice,NeedChoice,Unsupported,Chooser,EnumeratingController,TurnRunner}.java`
- Test: `forge-helper/src/test/java/wtp/helper/{RunnerTest,ControllerCoverageTest}.java`

**Interfaces:**
- Consumes: `Games.load`, `View`.
- Produces:
  - `record Option(JsonObject label)`; `record Choice(String kind, List<Option> options)` with `kind` one of `priority`, `attackers`, `targets`, `payment`, `modes`, `cards`, `confirm`, `number`, `order`, `damage`, `discard`. Labels reference cards by ID: priority `{"action":"cast"|"play_land"|"activate"|"pass","card":id,"ability":text}`; targets `{"targets":[id | "expert" | "opponent"]}`; cards/discard `{"cards":[ids]}`; modes `{"modes":[text]}`; confirm `{"yes":bool}`; number `{"n":k}`; order `{"top":[ids],"bottom":[ids]}`; damage `{"assign":{id:n}}`.
  - `final class NeedChoice extends Error { Choice choice; }` and `final class Unsupported extends Error { String reason; }`. `Error`, not `Exception`, so Forge's `catch (Exception)` blocks can't swallow them.
  - `Chooser(List<Integer> prefix)`: `int choose(Choice c)` returns 0 without consuming the prefix when `c` has one option (Decision 5), else the next prefix index, else throws `NeedChoice(c)`; `List<Integer> consumed()`.
  - `EnumeratingController extends PlayerControllerAi`, built with a `Chooser`. It overrides the **branching** methods, turning Forge's options into a `Choice`: `chooseSpellAbilityToPlay` (priority, filtered by Decision 4), `chooseTargetsFor`, `chooseModeForAbility`, `chooseSingleEntityForEffect`, `chooseEntitiesForEffect`, `chooseCardsForEffect`, `chooseSingleCardForZoneChange`, `chooseCardsForZoneChange`, `confirmAction`, `confirmTrigger`, `chooseBinary`, `chooseNumber` (both), `announceRequirements`, `chooseOptionalCosts`, `arrangeForScry`, `arrangeForSurveil`, `chooseCardsToDiscardFrom`, `chooseCardsToDiscardToMaximumHandSize`. Multi-card choices enumerate every combination between `min` and `max`. Every other decision method is either listed in `PASSTHROUGH` (no real choice: `reveal`, `notifyOfValue`, `autoPassCancel`, `awaitNextInput`, `cancelAwaitNextInput`, `revealAnte`, `revealAISkipCards`, `revealUnsupported`, the sideboard, mulligan, and starting-player methods) or overridden to `throw new Unsupported(methodName)`. Until Task 5, `payManaCost` falls through to `PlayerControllerAi`'s automatic payment so this task's tests can cast; `declareAttackers` and `assignCombatDamage` are `Unsupported` until Task 6 (this task's tests have no creature able to attack).
  - `TurnRunner.run(Position p, long seed, List<Integer> prefix) -> Outcome`, `sealed interface Outcome permits AtChoice, AtEnd, Rejected`: `AtChoice(JsonObject view, Choice choice, List<Integer> path)`, `AtEnd(JsonObject view)`, `Rejected(String reason)`. Drives `game.getPhaseHandler().mainLoopStep()` until a `NeedChoice` escapes, the game ends, or the expert's `CLEANUP` step completes. Before each step it reseeds `MyRandom` with `nodeSeed(seed, fingerprint)` = first 8 bytes of SHA-256(`seed + ":" + fingerprint`). A guard of 10,000 steps per run returns `Rejected("runaway")`.

- [ ] **Step 1: Write the failing tests**

```java
@Test public void rootIsPriorityWithCastAndPass()
    // expert: battlefield Forest, Forest; hand Grizzly Bears → AtChoice kind "priority",
    // labels {cast Bears, pass}; phase MAIN1
@Test public void followingPrefixReachesTheEnd()
    // same position, prefix [1] (pass) then pass at MAIN2 → AtEnd; Bears still in hand
@Test public void endIsTheExpertsCleanup()
    // cast Bears in MAIN1 (prefix [0, ...passes]) → AtEnd view: phase CLEANUP, active expert,
    // both Forests still tapped (the opponent's untap has not happened)
@Test public void resolutionChoiceSurfacesAsNode()
    // hand Opt, battlefield Island, library [Shock, Hill Giant] → after casting, AtChoice kind "order"
    // with two options (Shock on top / on bottom)
@Test public void targetsListEveryLegalTarget()
    // hand Shock, battlefield Mountain; opponent battlefield Grizzly Bears →
    // targets labels == {expert, opponent, Bears}
@Test public void discardAtCleanupIsAChoice()
    // hand 7 Hill Giant + 1 Craw Wurm, no lands → at cleanup AtChoice kind "discard", 2 options
@Test public void unsupportedChoiceRejects()
    // hand Cavern of Souls → playing it asks chooseSomeType → Rejected("chooseSomeType")
```
```java
// ControllerCoverageTest
@Test public void everyDecisionMethodIsClassified()
    // reflect over PlayerController's abstract methods: each is overridden by
    // EnumeratingController or named in PASSTHROUGH. Fails, naming the method, when a Forge
    // upgrade adds a decision the helper hasn't classified.
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** the classes above. The expert's controller is installed with `player.dangerouslySetController(...)` after the state is applied.
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: Commit** `feat(helper): enumerate the expert's decisions by replaying a choice prefix`

---

### Task 5: Mana payment choices

**Files:**
- Create: `forge-helper/src/main/java/wtp/helper/ManaPayments.java`
- Modify: `EnumeratingController.java` (`payManaCost`, `applyManaToCost`, `chooseCardsForConvokeOrImprovise` stay `Unsupported`)
- Test: `forge-helper/src/test/java/wtp/helper/PaymentTest.java`

**Interfaces:**
- Produces: `ManaPayments.options(Player p, ManaCost cost, SpellAbility sa) -> List<List<SpellAbility>>`: every set of mana ability activations (at most one per source, since each taps or sacrifices it) whose output pays `cost` plus the mana costs of the chosen filter abilities, paid from the other activations in the same set; non-mana costs (sacrifice, life) must be payable. Deduplicated by the resulting position (the fingerprint of the board after paying). Throws `Unsupported("mana_source")` if a usable mana ability is repeatable or makes a variable amount. `payManaCost` asks the `Chooser` (kind `payment`, label `{"use":[{"card":id,"ability":text}]}`), then pays by activating exactly the chosen abilities, filters' costs first from the rest of the set. Sources with several abilities (dual lands, filters with several outputs) contribute one candidate per ability. Reference for paying from chosen sources: Forge's `forge.ai.ComputerUtilMana` and `forge-gui-desktop/src/test/java/forge/ai/controller/AutoPaymentTest.java`.

- [ ] **Step 1: Write the failing tests**

```java
@Test public void identicalLandsGiveOnePayment()
    // Forest, Forest; cast Grizzly Bears → no payment node (one distinct option)
@Test public void colorsLeftOpenAreDistinct()
    // Forest, Forest, Mountain; cast Grizzly Bears → payment node with 2 options;
    // the untapped land left is "Mountain" in one and "Forest" in the other
@Test public void unpayableSpellIsNotOffered()
    // Mountain only; hand Grizzly Bears → root has no cast option (collapsed: pass only → AtEnd)
@Test public void manaCreatureCountsAsSource()
    // Forest + Llanowar Elves (not sick); cast Grizzly Bears → no Unsupported, and the one
    // payment taps both (Elves' ability costs only {T})
@Test public void treasureOrLandIsAChoice()
    // Forest, Forest, Treasure token; cast Grizzly Bears → 2 options: two Forests (Treasure kept),
    // or Forest + Treasure (a Forest left untapped, Treasure gone)
@Test public void filterPaysItsOwnCostFromTheRest()
    // Plains, Darkwater Catacombs ({1},{T}: add {U}{B}); hand Agony Warp ({U}{B}); opponent Grizzly Bears →
    // root offers casting Agony Warp, and its one payment uses the Plains to pay the Catacombs
@Test public void repeatableManaAbilityIsUnsupported()
    // Ashnod's Altar (sacrifice a creature: add {C}{C}) and Grizzly Bears; hand Hill Giant → Rejected("mana_source")
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement `ManaPayments` and the `payManaCost` override.**
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: Commit** `feat(helper): enumerate mana payments that leave different lands open`

---

### Task 6: Combat: attacks, seeded blocks, block overrides, block listing

**Files:**
- Create: `forge-helper/src/main/java/wtp/helper/Combat.java`
- Modify: `EnumeratingController.java` (`declareAttackers`, `assignCombatDamage`), `TurnRunner.java`, `Main.java`
- Test: `forge-helper/src/test/java/wtp/helper/CombatTest.java`

**Interfaces:**
- Consumes: `TurnRunner`, `View.fingerprint`, `Chooser`.
- Produces:
  - `declareAttackers` → kind `attackers`, label `{"attackers":[ids]}` over every subset of creatures for which `CombatUtil.canAttack` holds, defender the opponent (no planeswalkers or battles in phase-1 puzzles: if the opponent controls one, `Unsupported("attack_target")`). Subsets deduplicated by the multiset of descriptions. Creatures that must attack are always included.
  - `assignCombatDamage` → kind `damage` when the expert's attacker is blocked by two or more creatures: every legal split, label `{"assign":{blockerId:n}}`.
  - `TurnRunner.run(Position, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides)` (Task 4's three-argument form now passes an empty map): when the opponent declares blockers, if the fingerprint of the position at the block declaration (taken when Forge asks the opponent to block, so after any plays in the declare-attackers step; it is the board the opponent blocks on, and two paths to the same board must get the same blocks) is a key of `blockOverrides`, its value `{"blocks":{attackerId:[blockerIds]}}` is applied instead of the AI's choice (IDs are those of that position's view). That fingerprint never equals a graph node's, so keys come only from `blocks` replies. An override that isn't legal → `Rejected("bad_block_override")`. Otherwise the opponent's `PlayerControllerAi` decides, with `MyRandom` reseeded from that fingerprint.
  - `Combat.legalBlocks(Game g, Player defender) -> List<Map<Integer, List<Integer>>>`: every legal block assignment, deduplicated by descriptions (the "no blocks" assignment included).
  - Command `blocks {position, seed, path, block_overrides?}` → `{"fingerprint":…, "assignments":[{"blocks":{…}}, …]}` for the position reached by `path`, which must end right after attackers are declared, else `error: "not_at_blocks"`. Plan 3 uses it to try every assignment against the recorded combat.

- [ ] **Step 1: Write the failing tests**

```java
@Test public void attackSubsetsAreEnumerated()
    // expert: Grizzly Bears, Hill Giant (not sick); opponent: Grizzly Bears →
    // attackers options: {}, {Bears}, {Giant}, {Bears, Giant}
@Test public void identicalAttackersDedupe()       // expert: two Grizzly Bears → {}, {Bears}, {Bears, Bears}
@Test public void sickAndPacifiedCreaturesCantAttack()
@Test public void blocksDependOnlyOnPosition()
    // expert: 4 Forest, Hill Giant (not sick); hand Grizzly Bears, Llanowar Elves; opponent: Grizzly Bears.
    // Run TurnRunner directly (not the graph, which would merge the paths) with two prefixes:
    // Bears then Elves, and Elves then Bears, each then attacking with Hill Giant →
    // the post-attack fingerprints are equal and so are the blocks in both end views
@Test public void blockOverrideReplacesTheAi()     // override "Bears blocks Giant" → end view shows Giant blocked by Bears
@Test public void illegalOverrideRejects()         // override naming a tapped blocker → Rejected("bad_block_override")
@Test public void blocksCommandListsAssignments()
    // attack with Bears + Giant into one untapped Bears → 3 assignments (none, block Bears, block Giant)
@Test public void doubleBlockAsksForDamageSplit()
    // expert Craw Wurm (6/4) attacks; opponent has two Grizzly Bears and the override double-blocks →
    // AtChoice kind "damage" with the legal splits
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** the overrides, `Combat`, and the `blocks` command.
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: Document** the `blocks` command and override format in the README.
- [ ] **Step 6: Commit** `feat(helper): attacks, seeded opponent blocks, and block reconstruction support`

---

### Task 7: The turn graph

**Files:**
- Create: `forge-helper/src/main/java/wtp/helper/GraphBuilder.java`
- Modify: `Main.java`
- Test: `forge-helper/src/test/java/wtp/helper/GraphTest.java`

**Interfaces:**
- Consumes: `TurnRunner.run(..., blockOverrides)`, `View`, `Choice`.
- Produces: `GraphBuilder.build(Position p, long seed, int maxNodes, Map<String, JsonObject> blockOverrides) -> JsonObject`, exposed as command `graph {position, seed, max_nodes?=5000, block_overrides?}` →

```json
{"status": "complete" | "too_large" | "unsupported", "reason": null | "<text>",
 "seed": 1, "root": 0, "root_options": 2,
 "nodes": [{"id": 0, "path": [], "kind": "priority", "phase": "MAIN1",
            "fingerprint": "…", "state": {…},
            "options": [{"label": {…}, "child": 3}]}]}
```
  Node IDs are assigned in DFS order (option order as Forge lists them), so equal inputs give byte-identical output. `kind: "end"` nodes have no options. Settled nodes (`priority`, `attackers`, `end`) merge by fingerprint; others never merge (Decision 2). Options at a node merge by (ID-free label, child) (Decision 5). Any `Rejected` reached stops the build with `status: "unsupported"` and that reason; more than `maxNodes` nodes stops it with `too_large`. Graphs that stop early still list the nodes built so far, for debugging.

- [ ] **Step 1: Write the failing tests**

```java
@Test public void castInEitherMainPhaseMergesTheEnd()
    // expert: Forest, Forest; hand Grizzly Bears → 4 nodes: root (MAIN1: cast, pass),
    // MAIN2 priority (cast, pass), and 2 end nodes (Bears on battlefield / in hand);
    // both "cast" options lead to the same end node
@Test public void rootOptionsCountsDistinctOptions()  // the above → root_options == 2
@Test public void capGivesTooLarge()                  // the above with max_nodes 2 → status "too_large"
@Test public void unsupportedStopsTheBuild()          // hand Cavern of Souls, Forest → "unsupported", reason "chooseSomeType"
@Test public void sameInputSameBytes()                // build twice in one JVM → identical JSON strings
@Test public void forgeExceptionIsAnErrorReply()      // a handler-level Forge exception → ok:false, forge_exception; next ping ok
@Test public void everyPathEndsAtAnEndNode()
    // the combat position from Task 6 → every node reachable from root reaches some "end"; no dangling child ids
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement `GraphBuilder`** (iterative DFS over paths; a `Map<String,Integer>` from fingerprint to node ID for settled nodes).
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: Document** the graph format in the README.
- [ ] **Step 6: Commit** `feat(helper): build the whole turn's graph with merging and a size cap`

---

### Task 8: Graph from Python, verified twice, and the roadmap

**Files:**
- Modify: `pipeline/src/wtp/forge.py`, `pipeline/src/wtp/cli.py`, `pipeline/tests/test_forge.py`, `pipeline/tests/fake_helper.py`, `docs/roadmap.md`

**Interfaces:**
- Consumes: the `graph` command.
- Produces:
  - `build_graph(position: dict, seed: int, max_nodes: int = 5000, block_overrides: dict | None = None, verify: bool = True, helper_factory: Callable[[], ForgeHelper] = ForgeHelper) -> dict`: runs `graph` in one helper process; when `verify`, runs it again in a **second, fresh** process and raises `HelperError("nondeterministic")` unless the two replies are equal (spec, Risks: generate twice and compare).
  - CLI `graph POSITION_JSON --seed N [--max-nodes N] [--out FILE] [--no-verify]`: writes the graph JSON (default stdout) and prints status, node count, and `root_options` to stderr. `POSITION_JSON` is a file in the Task 2 position format; plan 3 will produce these.

- [ ] **Step 1: Write the failing tests**

```python
def test_build_graph_verifies_with_a_second_process(fake)  # fake returns the same graph twice → returned; two processes started
def test_nondeterminism_raises(fake)                        # fake returns a different graph on its second process → HelperError("nondeterministic")
def test_graph_cli_writes_file(tmp_path, fake)              # writes --out; stderr has "complete" and the node count
@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_graph_bears():
    # position: expert Forest, Forest, hand Grizzly Bears; opponent life 20 →
    # status "complete", 4 nodes, root_options 2
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** `build_graph` and the CLI command.
- [ ] **Step 4: Run all tests.** Python: `.venv/Scripts/python -m pytest pipeline/tests -q`, then again with `WTP_FORGE=1`; Java: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`. Expected: all pass.
- [ ] **Step 5: Hand-check one real position.** Write a position by hand from one HOB candidate (`python -m wtp show --set HOB`), with the opponent's hand and library as counts, run `python -m wtp graph`, and look at the graph with the user: node count, root options, and whether the opponent's block looks sane. Record the node count and timing in the roadmap; plan 3 uses it to tune `max_nodes`.
- [ ] **Step 6: Update `docs/roadmap.md`:** plan 2 status → done with a link to this plan; tick "Set up Forge"; add to plan 3's list: build `Position` JSON from the rebuilt history, use the `blocks` command for real blocks, tune `max_nodes`; record any HOB cards missing from Forge.
- [ ] **Step 7: Commit** `feat(pipeline): build turn graphs through Forge, verified across two processes`
