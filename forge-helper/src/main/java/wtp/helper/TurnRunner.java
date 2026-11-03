// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.eventbus.Subscribe;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.game.card.Card;
import forge.game.card.CardView;
import forge.game.event.GameEventSpellAbilityCast;
import forge.game.event.GameEventTurnPhase;
import forge.game.phase.PhaseHandler;
import forge.game.phase.PhaseType;
import forge.util.MyRandom;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;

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
     * View.mergeKey there: history.py merges a turn's roots by it. {@code blockKey}: View.blockKey, set only
     * for a blocks choice (null elsewhere). {@code fired}: the triggers that fired after the
     * path's last choice (Firings).
     */
    public record AtChoice(JsonObject view, String mergeKey, String blockKey, JsonArray fired, JsonObject blocks, JsonArray targets, Choice choice,
            List<Integer> path) implements Outcome {
        static AtChoice of(Games.Loaded l, Firings fired, Choice choice, List<Integer> path) {
            JsonObject view = View.of(l);
            int tag = path.size();
            return new AtChoice(view, View.mergeKey(l, view), choice.kind().equals("blocks") ? View.blockKey(l, view) : null, fired.since(tag),
                    fired.blocksSince(tag), fired.targetsSince(tag), choice, path);
        }
    }

    /**
     * {@code mergeKey}: View.mergeKey of the end, so ends that differ only in the taps of the non-active player's
     * lands that will untap share it; the active player's taps, the mana they left up, still split ends.
     * {@code game} is the live game there, which export reads.
     */
    public record AtEnd(JsonObject view, String mergeKey, JsonArray fired, JsonObject blocks, JsonArray targets, Games.Loaded game) implements Outcome {}

    /**
     * The triggers put on the stack during a run, each tagged with how many path choices had been applied, in the
     * order they fired. They are evidence about the line, not state: they stay out of the view, so out of the
     * fingerprint and merge_key, and two lines that reach one position are still one node. history.py requires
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
                CardView host = e.si().getSourceCard();
                JsonObject f = new JsonObject();
                f.addProperty("player", e.si().getActivatingPlayer().getId() == l.expert().getId() ? "expert" : "opponent");
                f.addProperty("card", host.getCurrentState().getOracleName());
                if (host.isToken()) f.addProperty("token", true);
                all.add(new Firing(chooser.consumed().size(), f));
            } catch (RuntimeException ex) {
                unread = true;
            }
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
        return run(p, seed, prefix, blockOverrides, false);
    }

    /**
     * {@code blockOverrides} maps the fingerprint of the position where the opponent declares blockers to the
     * blocks to use there. With {@code stopAtBlocks}, a run whose prefix is used up when the opponent is to
     * block stops there with a "blocks" choice listing every legal assignment (the blocks command).
     */
    static Outcome run(Position p, long seed, List<Integer> prefix, Map<String, JsonObject> blockOverrides, boolean stopAtBlocks) {
        Games.Loaded l = Games.load(p, seed);
        Chooser chooser = new Chooser(prefix);
        l.expert().dangerouslySetController(new EnumeratingController(l, chooser));
        l.opponent().dangerouslySetController(new Combat.Opponent(l, seed, blockOverrides, stopAtBlocks ? chooser : null));
        return drive(l, chooser, seed, prefix.size());
    }

    /**
     * Replay mode: both players enumerated on one Chooser, each under its allow-list ({@code allow} has
     * "expert" and "opponent"), so the path holds both players' decisions in the order Forge asks them.
     * {@code noMana} ("expert", "opponent" or null) is the player any mana payment of whose rejects the run.
     */
    static Outcome replay(Position p, long seed, List<Integer> prefix, Map<String, List<String>> allow, String noMana) {
        Games.Loaded l = Games.load(p, seed);
        Chooser chooser = new Chooser(prefix);
        l.expert().dangerouslySetController(new EnumeratingController(l, l.expert(), chooser, allow.get("expert"), "expert".equals(noMana)));
        l.opponent().dangerouslySetController(
                new EnumeratingController(l, l.opponent(), chooser, allow.get("opponent"), "opponent".equals(noMana)));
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
        PhaseHandler ph = l.game().getPhaseHandler();
        if (ph.is(PhaseType.MAIN1)) ph.onStackResolved();
        Firings fired = new Firings(l, chooser);
        if (l.opponent().getController() instanceof Combat.Opponent o) {
            o.fired = fired;
            fired.recordBlocks = o.declares();
        }
        Outcome out = steps(l, chooser, seed, prefixLength, fired);
        // A dropped firing would show a trigger 17Lands logged as unfired and kill the real line, so a run with
        // one rejects instead.
        return fired.problem() != null ? new Rejected(fired.problem()) : out;
    }

    private static Outcome steps(Games.Loaded l, Chooser chooser, long seed, int prefixLength, Firings fired) {
        PhaseHandler ph = l.game().getPhaseHandler();
        try {
            for (int step = 0; step < MAX_STEPS; step++) {
                JsonObject view = View.of(l);
                if (l.game().isGameOver() || (ph.is(PhaseType.CLEANUP, l.active()) && !givesPriority(ph))) {
                    if (chooser.consumed().size() < prefixLength) {
                        throw new BadRequest("path continues past the end of the turn");
                    }
                    return new AtEnd(view, View.mergeKey(l, view), fired.since(prefixLength), fired.blocksSince(prefixLength),
                            fired.targetsSince(prefixLength), l);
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
            AtChoice skipped = unblockable(l, chooser);
            if (skipped != null) return skipped; // a choice later in the step that skipped the blocks
            return AtChoice.of(l, fired, n.choice, chooser.consumed());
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
                if (c instanceof NeedChoice n) return AtChoice.of(l, fired, n.choice, chooser.consumed());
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
