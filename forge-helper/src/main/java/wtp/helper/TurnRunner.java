// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.eventbus.Subscribe;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.game.card.Card;
import forge.game.card.CardView;
import forge.game.event.GameEventAttackersDeclared;
import forge.game.event.GameEventBlockersDeclared;
import forge.game.event.GameEventCardDamaged;
import forge.game.event.GameEventCombatEnded;
import forge.game.event.GameEventPlayerDamaged;
import forge.game.event.GameEventSpellAbilityCast;
import forge.game.event.GameEventSpellRemovedFromStack;
import forge.game.event.GameEventSpellResolved;
import forge.game.event.GameEventTurnPhase;
import forge.game.phase.PhaseHandler;
import forge.game.phase.PhaseType;
import forge.game.player.Player;
import forge.game.spellability.SpellAbilityStackInstance;
import forge.game.spellability.SpellAbilityView;
import forge.game.spellability.StackItemView;
import forge.game.zone.ZoneType;
import forge.util.MyRandom;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.TreeSet;

/**
 * Replays one prefix of the expert's choices from a freshly loaded position (Decision 1: no mid-turn game
 * copies) and reports where it stopped.
 */
public final class TurnRunner {
    private TurnRunner() {}

    static final int MAX_STEPS = 10_000;

    public sealed interface Outcome permits AtChoice, AtEnd, Rejected, RolledBack {}

    /**
     * {@code path} is the prefix indices actually consumed, i.e. this node's path in the graph. {@code mergeKey} is
     * View.mergeKey there: evidence.py merges a turn's roots by it. {@code blockKey}: View.blockKey, set only
     * for a blocks choice (null elsewhere). {@code fired}: the triggers that fired after the
     * path's last choice (Firings). {@code steps} and {@code start}: the StepLog's record of the run after the
     * path's last choice, null unless asked for.
     */
    public record AtChoice(JsonObject view, String mergeKey, String blockKey, JsonArray fired, JsonObject blocks, JsonArray targets, Choice choice,
            List<Integer> path, JsonArray steps, JsonObject start) implements Outcome {
        static AtChoice of(Games.Loaded l, Firings fired, StepLog log, Choice choice, List<Integer> path) {
            JsonObject view = View.of(l);
            int tag = path.size();
            return new AtChoice(view, View.mergeKey(l, view), choice.kind().equals("blocks") ? View.blockKey(l, view) : null, fired.since(tag),
                    fired.blocksSince(tag), fired.targetsSince(tag), choice, path, log == null ? null : log.steps, log == null ? null : log.start);
        }
    }

    /**
     * {@code mergeKey}: View.mergeKey of the end, so ends that differ only in the taps of the non-active player's
     * lands that will untap share it; the active player's taps, the mana they left up, still split ends.
     * {@code game} is the live game there, which export reads.
     */
    public record AtEnd(JsonObject view, String mergeKey, JsonArray fired, JsonObject blocks, JsonArray targets, JsonArray steps, JsonObject start,
            Games.Loaded game) implements Outcome {}

    /**
     * The triggers put on the stack during a run, each tagged with how many path choices had been applied, in the
     * order they fired. They are evidence about the line, not state: they stay out of the view, so out of the
     * fingerprint and merge_key, and two lines that reach one position are still one node. turn_replay.py requires
     * every trigger 17Lands logged to be among a line's firings.
     *
     * A "may" trigger goes on the stack before it is asked (WrappedAbility.resolve calls confirmTrigger), so
     * declining it still reports it, as a declined trigger has fired. Two kinds never reach the stack and are never
     * reported: Static$ True triggers, optional or not, and a targeted trigger with no legal target (CR 603.3d).
     *
     * A trigger whose trip to the stack asks a decision (trigger_order, its own targets) fires after that decision,
     * so its firing sits on that decision's edges, not on the edge that caused it. Only the union of root_fired and
     * every fired along a whole line is exact; consumers must never match firings per edge.
     */
    static final class Firings {
        private record Firing(int tag, JsonObject label) {}

        /** The expert's own cast (not a trigger) with the targets Forge chose without asking, null if a targets decision was asked. */
        private record Cast(int tag, JsonArray targets) {}

        /** The opponent's block declaration; provisional until declareBlockers runs, as Forge skips it when nothing can block. */
        private record Declaration(int tag, JsonObject blocks, boolean provisional) {}

        private final Games.Loaded l;
        private final Chooser chooser;
        private final List<Firing> all = new ArrayList<>();
        /** Set when an event could not be read. Guava's bus would log and swallow the exception, dropping a firing. */
        private boolean unread;
        private final List<Cast> casts = new ArrayList<>();
        private final List<Declaration> declarations = new ArrayList<>();
        private int askedSeen;
        /** Whether to record blocks: not for the blocks command, whose own stop is no declaration. */
        boolean recordBlocks;
        /** A second declaration in one segment (an extra combat): which blocks belong to which edge isn't guessed at. */
        private boolean twoDeclarations;

        Firings(Games.Loaded l, Chooser chooser) {
            this.l = l;
            this.chooser = chooser;
            l.game().subscribeToEvents(this); // the stack event only: statics and no-target triggers never fire it
        }

        /** Reads views, all the event carries; the host's name is View's card name, so matching.view_name applies. */
        @Subscribe
        public void onCast(GameEventSpellAbilityCast e) {
            try {
                boolean asked = chooser.targetsAsked > askedSeen;
                askedSeen = chooser.targetsAsked;
                if (!e.si().isTrigger()) {
                    if (e.si().getActivatingPlayer().getId() == l.expert().getId()) {
                        casts.add(new Cast(chooser.consumed().size(), asked ? null : View.targets(l, l.game().getStack().iterator().next())));
                    }
                    return;
                }
                all.add(new Firing(chooser.consumed().size(), label(l, e.si())));
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        /** A trigger's firing as the record names it; StepLog's {@code trigger} step carries the same object. */
        static JsonObject label(Games.Loaded l, StackItemView si) {
            CardView host = si.getSourceCard();
            JsonObject f = new JsonObject();
            f.addProperty("player", si.getActivatingPlayer().getId() == l.expert().getId() ? "expert" : "opponent");
            f.addProperty("card", host.getCurrentState().getOracleName());
            if (host.isToken()) f.addProperty("token", true);
            return f;
        }

        @Subscribe
        public void onPhase(GameEventTurnPhase e) {
            forge.game.combat.Combat c = l.game().getCombat();
            if (recordBlocks && e.phase() == PhaseType.COMBAT_DECLARE_BLOCKERS && c != null && !c.getAttackers().isEmpty()) {
                declared(c, true);
            }
        }

        /** Records the blocks of {@code c} as they stand: each attacker's blocker IDs, an empty list for an unblocked one. */
        void declared(forge.game.combat.Combat c, boolean provisional) {
            if (!recordBlocks) return;
            JsonObject blocks = new JsonObject();
            for (Card a : c.getAttackers()) {
                JsonArray bs = new JsonArray();
                c.getBlockers(a).forEach(b -> bs.add(b.getId()));
                blocks.add(String.valueOf(a.getId()), bs);
            }
            int tag = chooser.consumed().size();
            Declaration last = declarations.isEmpty() ? null : declarations.get(declarations.size() - 1);
            if (last != null && last.tag == tag) {
                if (last.provisional && !provisional) declarations.remove(declarations.size() - 1);
                else twoDeclarations = true;
            }
            declarations.add(new Declaration(tag, blocks, provisional));
        }

        /** Why the run can't be trusted, or null. */
        String problem() {
            return unread ? "firing_unread" : twoDeclarations ? "two_block_declarations" : null;
        }

        /** The declaration made after the path's first {@code tag} choices, or null. */
        JsonObject blocksSince(int tag) {
            for (Declaration d : declarations) if (d.tag == tag) return d.blocks.deepCopy();
            return null;
        }

        /** The one cast's unasked targets after the first {@code tag} choices; null for none, an asked cast, or more than one cast. */
        JsonArray targetsSince(int tag) {
            List<Cast> here = casts.stream().filter(c -> c.tag == tag).toList();
            return here.size() == 1 && here.get(0).targets != null && !here.get(0).targets.isEmpty() ? here.get(0).targets.deepCopy() : null;
        }

        JsonArray since(int tag) {
            JsonArray out = new JsonArray();
            for (Firing f : all) if (f.tag == tag) out.add(f.label.deepCopy());
            return out;
        }
    }

    /**
     * One board view per game event in the run after the path's last choice, which is all a click replays: the
     * run replays its path from the root, so recording only once the whole prefix is consumed means each run
     * pays for its own edge. Evidence like Firings, never state: nothing here reaches View.of, the fingerprint
     * or a merge key, and a run records the same steps whether or not anyone reads them.
     *
     * Forge has no event for combat damage or for the state-based actions after it. Both happen inside
     * mainLoopStep's checkStateBasedEffects, which runs at the start of each priority and is followed by the
     * triggers it caused with nothing in between. So damage (a combat-damage hit with an empty stack) and a
     * resolution (a stack item removed) only mark a step pending, and the step is taken at the first point the
     * check has certainly run: a trigger's cast event (before it, its view minus the pushed item),
     * chooseSpellAbilityToPlay's entry, a phase event, the run's stop. The step's cards are what left the
     * battlefield since the last view. A trigger whose cast event came first leaves later waves of the same
     * check (a lord dying, then what it pumped) to the next step's view.
     *
     * A phase step is pending the same way, because its board is the one after the step's turn-based actions
     * (the draw drawn, cleanup's damage removed), the first a player could act on in a real game. Those run
     * inside onPhaseBegin, after the event, so the first flush point after it is the board. In the expert's
     * turn the expert has the first priority of every step, so that is chooseSpellAbilityToPlay's entry, or an
     * earlier trigger's cast event (its view minus the pushed item); cleanup has no priority and is taken at
     * the run's end. An UNTAP load's start is pending from the untap event the same way, and is taken at the
     * upkeep event: nothing fires in between (onPhaseEnd(UNTAP) only empties mana pools).
     */
    static final class StepLog {
        private record Item(int host, boolean trigger, boolean ability) {}

        private final Games.Loaded l;
        private final Chooser chooser;
        private final int prefixLength;
        final JsonArray steps = new JsonArray();
        /** The board the root run starts from: the load itself, or the board after the untap for a load at the turn before's cleanup. */
        JsonObject start;
        private boolean startPending;
        /** The phase whose step awaits its turn-based actions, or null. */
        private PhaseType phase;
        /** Set when a view could not be read. Guava's bus would log and swallow the exception, dropping a step. */
        private boolean unread;
        /** Every stack item cast in the run, whenever: one cast in an earlier edge resolves in this one. */
        private final Map<SpellAbilityView, Item> items = new HashMap<>();
        private SpellAbilityView resolved;
        private boolean fizzled;
        private boolean damage;
        private boolean firstStrike;
        private boolean deaths;
        /** Whether this combat had attackers declared, in this edge or an earlier one: the creatures still in combat at its end say nothing, since the attackers may have died. */
        private boolean attacked;
        /** Set by the opponent's AI controller when it chose; goes on the next step recorded. */
        private boolean ai;
        /** Battlefield IDs at the last view: what a state-based action is measured against. */
        private Set<Integer> onField;

        StepLog(Games.Loaded l, Chooser chooser, int prefixLength) {
            this.l = l;
            this.chooser = chooser;
            this.prefixLength = prefixLength;
            if (prefixLength == 0 && !l.game().getPhaseHandler().is(PhaseType.CLEANUP)) start = View.of(l);
            l.game().subscribeToEvents(this);
        }

        /** Whether the run is in the edge the caller asked about: past its whole prefix, before the next decision. */
        boolean active() {
            return chooser.consumed().size() == prefixLength;
        }

        String problem() {
            return unread ? "step_unread" : null;
        }

        /** The opponent's AI made a choice the record doesn't name. */
        void aiChose() {
            if (active()) ai = true;
        }

        private void add(String kind, JsonObject fields, JsonObject view, boolean carriesAi) {
            JsonObject s = new JsonObject();
            s.addProperty("kind", kind);
            fields.entrySet().forEach(e -> s.add(e.getKey(), e.getValue()));
            if (carriesAi && ai) s.addProperty("ai_chose", true);
            if (carriesAi) ai = false;
            s.add("view", view);
            steps.add(s);
            onField = battlefield(view);
        }

        private static Set<Integer> battlefield(JsonObject view) {
            Set<Integer> ids = new HashSet<>();
            for (String who : List.of("expert", "opponent")) {
                view.getAsJsonObject(who).getAsJsonArray("battlefield").forEach(c -> ids.add(c.getAsJsonObject().get("id").getAsInt()));
            }
            return ids;
        }

        /** Takes the start, phase, damage or deaths step a pending mark owes, if any; {@code beforeTop} drops the stack item a trigger's cast event just pushed. */
        void flush(boolean beforeTop) {
            try {
                if (!active()) {
                    damage = deaths = startPending = false;
                    phase = null;
                    return;
                }
                if (!startPending && phase == null && !damage && !deaths) return;
                JsonObject view = View.of(l);
                if (beforeTop) view.getAsJsonArray("stack").remove(0);
                if (startPending) {
                    // The root frame names the step it shows; the game is already in the upkeep.
                    start = view.deepCopy();
                    start.addProperty("phase", PhaseType.UNTAP.name());
                    startPending = false;
                }
                // A phase and combat damage or deaths are never pending together (damage is marked only in damage
                // steps, which mark no phase, and deaths only after a priority call took the phase), but the phase
                // came first if they were.
                if (phase != null) {
                    JsonObject f = new JsonObject();
                    f.addProperty("phase", phase.name());
                    add("phase", f, view, false);
                    phase = null;
                }
                Set<Integer> left = new TreeSet<>(onField);
                left.removeAll(battlefield(view));
                if (damage || !left.isEmpty()) {
                    JsonObject f = new JsonObject();
                    if (damage && firstStrike) f.addProperty("first_strike", true);
                    JsonArray cards = new JsonArray();
                    left.forEach(cards::add);
                    f.add("cards", cards);
                    add(damage ? "damage" : "deaths", f, view, false);
                }
                damage = deaths = firstStrike = false;
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        /** The first event of an edge's run fixes what the first state-based action is measured against. */
        private void touch() {
            if (onField == null) onField = battlefield(View.of(l));
        }

        @Subscribe
        public void onCast(GameEventSpellAbilityCast e) {
            try {
                SpellAbilityStackInstance top = l.game().getStack().peek();
                Item item = new Item(top.getSourceCard().getId(), top.isTrigger(), !top.isSpell() && !top.isTrigger());
                items.put(top.getSpellAbility().getView(), item);
                if (!active()) return;
                touch();
                flush(true);
                JsonObject f = new JsonObject();
                if (item.trigger) {
                    f.add("fired", Firings.label(l, e.si()));
                    f.addProperty("card", item.host);
                    add("trigger", f, View.of(l), true);
                } else {
                    f.addProperty("player", top.getActivatingPlayer() == l.expert() ? "expert" : "opponent");
                    f.addProperty("card", item.host);
                    if (item.ability) f.addProperty("ability", true);
                    add("cast", f, View.of(l), true);
                }
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        /** Fires before finishResolving takes the item off the stack, so the step waits for the removal event. */
        @Subscribe
        public void onResolved(GameEventSpellResolved e) {
            resolved = e.spell();
            fizzled = e.hasFizzled();
        }

        @Subscribe
        public void onRemoved(GameEventSpellRemovedFromStack e) {
            try {
                // clear() fires it with null.
                if (e.sa() == null) return;
                boolean resolvedHere = e.sa().equals(resolved);
                // An Adventure spell's exile replacement removes it from the stack mid-resolution, and finishResolving
                // removes it again. Only the second has the card in its destination, so it is the one recorded;
                // the pending mark stays until then (a reused ability view resolves again later). Only a spell qualifies: a trigger
                // of a spell still on the stack (storm) has that host in Stack too, and its only removal must be recorded.
                if (resolvedHere && e.sa().isSpell()) {
                    Card host = l.game().findById(e.sa().getHostCard().getId());
                    if (host != null && host.isInZone(ZoneType.Stack)) return;
                }
                boolean hasFizzled = resolvedHere && fizzled;
                if (resolvedHere) resolved = null;
                if (!active()) return;
                touch();
                flush(false);
                Item item = items.get(e.sa());
                JsonObject f = new JsonObject();
                f.addProperty("card", item != null ? item.host : e.sa().getHostCard().getId());
                if (item != null && item.ability) f.addProperty("ability", true);
                if (item != null && item.trigger) f.addProperty("trigger", true);
                if (!resolvedHere) f.addProperty("countered", true);
                if (hasFizzled) f.addProperty("fizzled", true);
                add("resolve", f, View.of(l), true);
                deaths = true;
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        @Subscribe
        public void onPhase(GameEventTurnPhase e) {
            try {
                if (!active()) return;
                touch();
                flush(false);
                if (e.phase() == PhaseType.UNTAP && prefixLength == 0 && start == null) startPending = true;
                // Combat steps are boundaries Forge announces whether or not they happen; each has its own event.
                if (!NO_PHASE_STEP.contains(e.phase())) phase = e.phase();
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        private static final Set<PhaseType> NO_PHASE_STEP = Set.of(PhaseType.UNTAP, PhaseType.COMBAT_DECLARE_ATTACKERS,
                PhaseType.COMBAT_DECLARE_BLOCKERS, PhaseType.COMBAT_FIRST_STRIKE_DAMAGE, PhaseType.COMBAT_DAMAGE, PhaseType.COMBAT_END);

        @Subscribe
        public void onAttackers(GameEventAttackersDeclared e) {
            // Forge fires it with an empty map when nobody attacks; "no attack" is no step.
            if (e.attackersMap().isEmpty()) return;
            attacked = true;
            declared("attackers");
        }

        @Subscribe
        public void onBlockers(GameEventBlockersDeclared e) {
            declared("blockers");
        }

        @Subscribe
        public void onCombatEnded(GameEventCombatEnded e) {
            // Forge ends a combat nobody attacked in too, so "no attack" would say "End of combat"; nothing happened to end.
            if (attacked) declared("combat_end");
            attacked = false;
        }

        private void declared(String kind) {
            try {
                if (!active()) return;
                touch();
                flush(false);
                add(kind, new JsonObject(), View.of(l), false);
            } catch (RuntimeException ex) {
                unread = true;
            }
        }

        @Subscribe
        public void onCardDamaged(GameEventCardDamaged e) {
            combatDamage();
        }

        @Subscribe
        public void onPlayerDamaged(GameEventPlayerDamaged e) {
            combatDamage();
        }

        /** Combat damage is dealt by the phase handler with the stack empty; damage from a resolving spell has its item on the stack. */
        private void combatDamage() {
            try {
                PhaseType phase = l.game().getPhaseHandler().getPhase();
                if (!active() || !l.game().getStack().isEmpty()
                        || phase != PhaseType.COMBAT_DAMAGE && phase != PhaseType.COMBAT_FIRST_STRIKE_DAMAGE) {
                    return;
                }
                touch();
                damage = true;
                firstStrike = phase == PhaseType.COMBAT_FIRST_STRIKE_DAMAGE;
            } catch (RuntimeException ex) {
                unread = true;
            }
        }
    }

    public record Rejected(String reason) implements Outcome {}

    /** The path's last choice made a play Forge rolled back (EnumeratingController.playChosenSpellAbility). */
    public record RolledBack() implements Outcome {}

    /**
     * Whether the phase handler will give priority on its next step. In the active player's cleanup, false
     * means the step's turn-based actions are done and the next step hands the turn over (and untaps the other
     * player), so that is where the run ends. Forge exposes no getter; the field is pinned with the Forge version.
     */
    private static final Field GIVE_PRIORITY;

    static {
        try {
            GIVE_PRIORITY = PhaseHandler.class.getDeclaredField("givePriorityToPlayer");
            GIVE_PRIORITY.setAccessible(true);
        } catch (NoSuchFieldException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    public static Outcome run(Position p, long seed, List<Integer> prefix) {
        return run(p, seed, prefix, Map.of());
    }

    public static Outcome run(Position p, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides) {
        return run(p, seed, prefix, blockOverrides, false, false);
    }

    /**
     * {@code blockOverrides} maps the fingerprint of the position where the opponent declares blockers to the
     * blocks to use there. With {@code stopAtBlocks}, a run whose prefix is used up when the opponent is to
     * block stops there with a "blocks" choice listing every legal assignment (the blocks command).
     */
    static Outcome run(Position p, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides, boolean stopAtBlocks) {
        return run(p, seed, prefix, blockOverrides, stopAtBlocks, false);
    }

    /** {@code recordSteps}: also record the run's steps (StepLog), which only the graph command asks for. */
    static Outcome run(Position p, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides, boolean stopAtBlocks,
            boolean recordSteps) {
        return run(p, seed, prefix, blockOverrides, stopAtBlocks, recordSteps, Map.of());
    }

    /** {@code choices}: the request's {@code choice_overrides} (Main.choiceOverrides), applied to the expert's decisions. */
    static Outcome run(Position p, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides, boolean stopAtBlocks,
            boolean recordSteps, Map<String, String> choices) {
        Games.Loaded l = Games.load(p, seed);
        Chooser chooser = new Chooser(prefix);
        EnumeratingController expert = new EnumeratingController(l, chooser);
        expert.choices = choices;
        l.expert().dangerouslySetController(expert);
        l.opponent().dangerouslySetController(new Combat.Opponent(l, seed, blockOverrides, stopAtBlocks ? chooser : null));
        return drive(l, chooser, seed, prefix.size(), recordSteps);
    }

    /**
     * Replay mode: both players enumerated on one Chooser, each under its allow-list ({@code allow} has
     * "expert" and "opponent"), so the path holds both players' decisions in the order Forge asks them.
     * {@code noMana} ("expert", "opponent" or null) is the player any mana payment of whose rejects the run.
     */
    static Outcome replay(Position p, long seed, List<Integer> prefix, Map<String, List<String>> allow, String noMana) {
        return replay(p, seed, prefix, allow, noMana, Map.of());
    }

    static Outcome replay(Position p, long seed, List<Integer> prefix, Map<String, List<String>> allow, String noMana,
            Map<String, String> choices) {
        Games.Loaded l = Games.load(p, seed);
        Chooser chooser = new Chooser(prefix);
        EnumeratingController expert = new EnumeratingController(l, l.expert(), chooser, allow.get("expert"), "expert".equals(noMana));
        EnumeratingController opponent = new EnumeratingController(l, l.opponent(), chooser, allow.get("opponent"), "opponent".equals(noMana));
        expert.choices = choices;
        opponent.choices = choices;
        l.expert().dangerouslySetController(expert);
        l.opponent().dangerouslySetController(opponent);
        return drive(l, chooser, seed, prefix.size());
    }

    /**
     * Steps a loaded game with its controllers installed; separate from run so a test can install its own.
     * The state loader leaves the priority flag unset. A MAIN1 load sets it, or the first step would skip MAIN1
     * straight to combat (Forge's own AI tests do the same after loading a state). An UNTAP load (the other
     * player's cleanup, Position.toStateLines) must keep it unset: set, the first step would give priority in
     * that cleanup instead of handing the turn over, and the run would no longer start at the untap step.
     */
    static Outcome drive(Games.Loaded l, Chooser chooser, long seed, int prefixLength) {
        return drive(l, chooser, seed, prefixLength, false);
    }

    static Outcome drive(Games.Loaded l, Chooser chooser, long seed, int prefixLength, boolean recordSteps) {
        PhaseHandler ph = l.game().getPhaseHandler();
        if (ph.is(PhaseType.MAIN1)) ph.onStackResolved();
        Firings fired = new Firings(l, chooser);
        StepLog log = recordSteps ? new StepLog(l, chooser, prefixLength) : null;
        if (l.opponent().getController() instanceof Combat.Opponent o) {
            o.fired = fired;
            o.steps = log;
            fired.recordBlocks = o.declares();
        }
        for (Player p : List.of(l.expert(), l.opponent())) {
            if (p.getController() instanceof EnumeratingController c) c.steps = log;
        }
        Outcome out = steps(l, chooser, seed, prefixLength, fired, log);
        // A dropped firing would show a trigger 17Lands logged as unfired and kill the real line, so a run with
        // one rejects instead; so does a step that could not be read.
        String problem = fired.problem() != null ? fired.problem() : log != null ? log.problem() : null;
        return problem != null ? new Rejected(problem) : out;
    }

    private static Outcome steps(Games.Loaded l, Chooser chooser, long seed, int prefixLength, Firings fired, StepLog log) {
        PhaseHandler ph = l.game().getPhaseHandler();
        try {
            for (int step = 0; step < MAX_STEPS; step++) {
                JsonObject view = View.of(l);
                if (l.game().isGameOver() || (ph.is(PhaseType.CLEANUP, l.active()) && !givesPriority(ph))) {
                    if (chooser.consumed().size() < prefixLength) {
                        throw new BadRequest("path continues past the end of the turn");
                    }
                    // Lethal damage to a player ends the game inside checkStateBasedEffects, so nothing later would take its step.
                    if (log != null) log.flush(false);
                    return new AtEnd(view, View.mergeKey(l, view), fired.since(prefixLength), fired.blocksSince(prefixLength),
                            fired.targetsSince(prefixLength), log == null ? null : log.steps, log == null ? null : log.start, l);
                }
                // Reseeding from the position at each step, not from the path, gives the opponent the same
                // reply wherever a step starts from the same position. Within a step the stream still follows
                // what happened earlier in it, which is why the block declaration reseeds again (Combat).
                MyRandom.setRandom(new Random(nodeSeed(seed, View.fingerprint(view))));
                ph.mainLoopStep();
                AtChoice skipped = unblockable(l, chooser);
                if (skipped != null) return skipped;
            }
            return new Rejected("runaway");
        } catch (NeedChoice n) {
            if (log != null) log.flush(false);
            AtChoice skipped = unblockable(l, chooser);
            if (skipped != null) return skipped; // a choice later in the step that skipped the blocks
            return AtChoice.of(l, fired, log, n.choice, chooser.consumed());
        } catch (Unsupported u) {
            return new Rejected(u.reason);
        } catch (EnumeratingController.Rollback r) {
            return new RolledBack();
        } catch (BadRequest e) {
            throw e; // a bad path is the caller's error, not the position's
        } catch (VirtualMachineError e) {
            throw e; // out of memory or stack: the environment's problem, not the position's
        } catch (Throwable t) {
            // Forge sometimes wraps what it catches; our own signals keep their meaning.
            for (Throwable c = t.getCause(); c != null; c = c.getCause()) {
                if (c instanceof NeedChoice n) {
                    if (log != null) log.flush(false);
                    return AtChoice.of(l, fired, log, n.choice, chooser.consumed());
                }
                if (c instanceof Unsupported u) return new Rejected(u.reason);
                if (c instanceof EnumeratingController.Rollback) return new RolledBack();
            }
            // A Forge bug on one line must reject that turn visibly, never take down the graph build.
            return new Rejected("forge_exception: " + t.getClass().getName() + ": " + t.getMessage());
        }
    }

    private static AtChoice unblockable(Games.Loaded l, Chooser chooser) {
        return l.opponent().getController() instanceof Combat.Opponent o ? o.unblockable(chooser) : null;
    }

    private static boolean givesPriority(PhaseHandler ph) {
        try {
            return GIVE_PRIORITY.getBoolean(ph);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    /** First 8 bytes of SHA-256(seed:fingerprint): equal positions under one request seed share a stream. */
    static long nodeSeed(long seed, String fingerprint) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256")
                    .digest((seed + ":" + fingerprint).getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.wrap(d).getLong();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
