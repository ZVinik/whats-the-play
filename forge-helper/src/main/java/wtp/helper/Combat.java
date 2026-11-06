// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.common.eventbus.Subscribe;
import forge.ai.PlayerControllerAi;
import forge.game.Game;
import forge.game.GameEntity;
import forge.game.card.Card;
import forge.game.card.CardCollection;
import forge.game.card.CardCollectionView;
import forge.game.combat.CombatUtil;
import forge.game.event.GameEventTurnPhase;
import forge.game.phase.PhaseType;
import forge.game.player.DelayedReveal;
import forge.game.player.Player;
import forge.game.player.PlayerActionConfirmMode;
import forge.game.replacement.ReplacementEffect;
import forge.game.spellability.AbilitySub;
import forge.game.spellability.OptionalCostValue;
import forge.game.spellability.SpellAbility;
import forge.game.trigger.WrappedAbility;
import forge.util.MyRandom;
import forge.util.collect.FCollectionView;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/**
 * The opponent's side of the expert's combat: blocks come from Forge's AI, seeded by the position, or from a
 * caller's override, and can be listed for plan 3 to match against a recorded game.
 */
public final class Combat {
    private Combat() {}

    /**
     * Every legal assignment, attacker ID to blocker IDs, the empty one first. Legality is Forge's own: each
     * pair must be possible (see canBlock below), then validateBlocks judges the whole assignment. Assignments
     * that differ only in which of two identical cards does what are listed once.
     */
    public static List<Map<Integer, List<Integer>>> legalBlocks(Game g, Player defender) {
        forge.game.combat.Combat combat = g.getCombat();
        List<Card> attackers = combat.getAttackers();
        List<Card> blockers = defender.getCreaturesInPlay();
        List<List<List<Card>>> perBlocker = new ArrayList<>();
        long count = 1;
        for (Card b : blockers) {
            List<Card> can = new ArrayList<>();
            for (Card a : attackers) if (canBlock(a, b, defender, combat)) can.add(a);
            int most = b.canBlockAny() ? can.size() : 1 + b.canBlockAdditional();
            List<List<Card>> options = Combinations.subsets(can, 0, most);
            perBlocker.add(options);
            count *= options.size();
            if (count > Combinations.MAX_OPTIONS) throw new Unsupported("too_many_options");
        }
        List<Map<Integer, List<Integer>>> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int[] pick = new int[perBlocker.size()];
        for (long n = 0; n < count; n++) {
            Map<Card, List<Card>> blocks = new LinkedHashMap<>();
            for (Card a : attackers) blocks.put(a, new ArrayList<>());
            for (int i = 0; i < pick.length; i++) {
                for (Card a : perBlocker.get(i).get(pick[i])) blocks.get(a).add(blockers.get(i));
            }
            blocks.values().removeIf(List::isEmpty);
            if (place(blocks, defender, combat) && seen.add(describe(blocks))) out.add(ids(blocks));
            clear(combat);
            // Odometer over the blockers' options; the all-zero start is "no blocks".
            for (int i = pick.length - 1; i >= 0 && ++pick[i] == perBlocker.get(i).size(); i--) pick[i] = 0;
        }
        return out;
    }

    /** Applies an override, or rejects the run: a block the caller recorded must be one Forge allows. */
    static void apply(JsonObject override, Game g, Player defender) {
        forge.game.combat.Combat combat = g.getCombat();
        Map<Card, List<Card>> blocks = new LinkedHashMap<>();
        Set<Card> mine = new HashSet<>(defender.getCreaturesInPlay());
        for (Map.Entry<Integer, List<Integer>> e : parse(override).entrySet()) {
            Card a = g.findById(e.getKey());
            if (a == null || !combat.isAttacking(a)) throw new Unsupported("bad_block_override");
            List<Card> bs = new ArrayList<>();
            for (int id : e.getValue()) {
                Card b = g.findById(id);
                if (b == null || !mine.contains(b)) throw new Unsupported("bad_block_override");
                bs.add(b);
            }
            blocks.put(a, bs);
        }
        if (!place(blocks, defender, combat)) {
            clear(combat);
            throw new Unsupported("bad_block_override");
        }
    }

    private static Map<Integer, List<Integer>> parse(JsonObject override) {
        try {
            Map<Integer, List<Integer>> out = new LinkedHashMap<>();
            for (Map.Entry<String, JsonElement> e : override.getAsJsonObject("blocks").entrySet()) {
                List<Integer> bs = new ArrayList<>();
                e.getValue().getAsJsonArray().forEach(b -> bs.add(b.getAsInt()));
                out.put(Integer.parseInt(e.getKey()), bs);
            }
            return out;
        } catch (RuntimeException ex) {
            throw new BadRequest("block override must be {\"blocks\":{attackerId:[blockerIds]}}: " + override);
        }
    }

    /**
     * Whether the pair is possible at all, given the blocks placed so far. Not CombatUtil.canBlock(a, b, combat):
     * its lure clause refuses a blocker for a plain attacker while a must-be-blocked attacker is still unblocked,
     * so it judges a partial assignment, and the result depends on the order pairs are added in. Requirements
     * like that are validateBlocks' job, on the whole assignment.
     */
    private static boolean canBlock(Card a, Card b, Player defender, forge.game.combat.Combat combat) {
        return CombatUtil.canBlock(a, b) && CombatUtil.canBeBlocked(a, combat, defender) && CombatUtil.canBlock(b, combat)
                && !combat.isBlocking(b, a);
    }

    private static boolean place(Map<Card, List<Card>> blocks, Player defender, forge.game.combat.Combat combat) {
        for (Map.Entry<Card, List<Card>> e : blocks.entrySet()) {
            for (Card b : e.getValue()) {
                if (!canBlock(e.getKey(), b, defender, combat)) return false;
                combat.addBlocker(e.getKey(), b);
            }
        }
        return CombatUtil.validateBlocks(combat, defender) == null;
    }

    private static void clear(forge.game.combat.Combat combat) {
        for (Card b : combat.getAllBlockers()) combat.undoBlockingAssignment(b);
    }

    private static String describe(Map<Card, List<Card>> blocks) {
        List<String> fights = new ArrayList<>();
        blocks.forEach((a, bs) -> {
            List<String> ds = new ArrayList<>();
            bs.forEach(b -> ds.add(View.describe(b).toString()));
            ds.sort(null);
            fights.add(View.describe(a) + "<-" + ds);
        });
        fights.sort(null);
        return fights.toString();
    }

    private static Map<Integer, List<Integer>> ids(Map<Card, List<Card>> blocks) {
        Map<Integer, List<Integer>> out = new LinkedHashMap<>();
        blocks.forEach((a, bs) -> out.put(a.getId(), bs.stream().map(Card::getId).toList()));
        return out;
    }

    static JsonObject label(Map<Integer, List<Integer>> blocks) {
        JsonObject m = new JsonObject();
        blocks.forEach((a, bs) -> {
            JsonArray arr = new JsonArray();
            bs.forEach(arr::add);
            m.add(String.valueOf(a), arr);
        });
        JsonObject o = new JsonObject();
        o.add("blocks", m);
        return o;
    }

    /**
     * Every division of an attacker's damage among {@code blockers}, by their place in the list, that the rules
     * EnumeratingController.assignCombatDamage names allow; what a trampler doesn't assign goes to the player.
     */
    static List<int[]> damageSplits(List<Card> blockers, int damage, boolean deathtouch, boolean trample) {
        if (Combinations.binomial(damage + blockers.size(), blockers.size()) > Combinations.MAX_OPTIONS) {
            throw new Unsupported("too_many_options");
        }
        List<int[]> out = new ArrayList<>();
        addSplits(blockers, deathtouch, trample, new int[blockers.size()], 0, damage, out);
        return out;
    }

    private static void addSplits(List<Card> bs, boolean deathtouch, boolean trample, int[] cur, int i, int left, List<int[]> out) {
        if (i == bs.size()) {
            boolean allLethal = true;
            for (int j = 0; j < bs.size(); j++) {
                int lethal = Math.max(0, bs.get(j).getLethalDamage());
                allLethal &= cur[j] >= (deathtouch ? Math.min(lethal, 1) : lethal);
            }
            if (left == 0 || (trample && allLethal)) out.add(cur.clone());
            return;
        }
        for (int n = 0; n <= left; n++) {
            cur[i] = n;
            addSplits(bs, deathtouch, trample, cur, i + 1, left - n, out);
        }
    }

    /**
     * The opponent's controller: Forge's AI, except at the block declaration. There the run stops if asked
     * to (the blocks command), applies the override keyed by the position's View.blockKey, or lets the AI block with the
     * random stream reseeded from the position, so the same position always gets the same blocks.
     */
    static class Opponent extends PlayerControllerAi {
        private final Games.Loaded l;
        private final long seed;
        private final Map<String, JsonObject> overrides;
        /** Non-null for the blocks command: the run stops here once this chooser's prefix is used up. */
        private final Chooser stopAfter;

        /** The view where blockers would have been declared, when Forge skipped asking because nobody can block. */
        private JsonObject unasked;
        private String unaskedKey;
        private JsonArray unaskedFired;

        /** The run's firings, set by TurnRunner.drive, which subscribes after this controller is built. */
        TurnRunner.Firings fired;
        /** The run's step recorder, or null; the AI's choices below mark it. */
        TurnRunner.StepLog steps;

        Opponent(Games.Loaded l, long seed, Map<String, JsonObject> overrides, Chooser stopAfter) {
            super(l.game(), l.opponent(), l.opponent().getController().getLobbyPlayer());
            this.l = l;
            this.seed = seed;
            this.overrides = overrides;
            this.stopAfter = stopAfter;
            // Forge skips declareBlockers when no creature can block (PhaseHandler.declareBlockersTurnBasedAction),
            // so the step's start is the only hook left; its event is posted synchronously, just before.
            if (stopAfter != null) l.game().subscribeToEvents(this);
        }

        @Subscribe
        public void onPhase(GameEventTurnPhase e) {
            forge.game.combat.Combat combat = l.game().getCombat();
            if (e.phase() == PhaseType.COMBAT_DECLARE_BLOCKERS && stopAfter.done() && combat != null
                    && !combat.getAttackers().isEmpty()) {
                unasked = View.of(l);
                unaskedKey = View.mergeKey(l, unasked);
                unaskedFired = fired.since(stopAfter.consumed().size());
            }
        }

        /** The blocks stop for a combat Forge asked no blocks for, or null. */
        TurnRunner.AtChoice unblockable(Chooser chooser) {
            return unasked == null ? null
                    : new TurnRunner.AtChoice(unasked, unaskedKey, View.blockKey(l, unasked), unaskedFired, null, null, new Choice("blocks", "opponent", List.of(new Choice.Option(label(Map.of())))),
                            chooser.consumed(), null, null);
        }

        @Override
        public void declareBlockers(Player defender, forge.game.combat.Combat combat) {
            unasked = null;
            JsonObject view = View.of(l);
            String fp = View.fingerprint(view);
            if (stopAfter != null && stopAfter.done()) {
                List<Choice.Option> options = new ArrayList<>();
                legalBlocks(l.game(), defender).forEach(b -> options.add(new Choice.Option(label(b))));
                throw new NeedChoice(new Choice("blocks", "opponent", options));
            }
            JsonObject override = overrides.get(View.blockKey(l, view));
            if (override != null) {
                apply(override, l.game(), defender);
            } else {
                MyRandom.setRandom(new Random(TurnRunner.nodeSeed(seed, fp)));
                super.declareBlockers(defender, combat);
            }
            fired.declared(combat, false);
        }

        /** Whether this run records its block declarations (the blocks command's own stop is none). */
        boolean declares() {
            return stopAfter == null;
        }

        // Everything below is Forge's AI choosing for the opponent, as the label "simulated by Forge's AI" says: the
        // record never names these choices, even on the expert's line. Each marks the step it leads to (StepLog.aiChose)
        // and calls super. A call with nothing to choose between (one candidate, a mandatory trigger) is no choice.
        // Block declarations are left out: a recorded block has its own label and the AI's block is not "ai_chose".
        private void chose(boolean real) {
            if (real && steps != null) steps.aiChose();
        }

        @Override
        public boolean chooseTargetsFor(SpellAbility currentAbility) {
            chose(true);
            return super.chooseTargetsFor(currentAbility);
        }

        @Override
        public <T extends GameEntity> T chooseSingleEntityForEffect(FCollectionView<T> optionList, DelayedReveal delayedReveal,
                SpellAbility sa, String title, boolean isOptional, Player targetedPlayer, Map<String, Object> params) {
            chose(optionList.size() > 1 || isOptional);
            return super.chooseSingleEntityForEffect(optionList, delayedReveal, sa, title, isOptional, targetedPlayer, params);
        }

        @Override
        public CardCollectionView chooseCardsForEffect(CardCollectionView sourceList, SpellAbility sa, String title, int min, int max,
                boolean isOptional, Map<String, Object> params) {
            chose(sourceList.size() > min);
            return super.chooseCardsForEffect(sourceList, sa, title, min, max, isOptional, params);
        }

        @Override
        public CardCollectionView choosePermanentsToSacrifice(SpellAbility sa, int min, int max, CardCollectionView validTargets, String message) {
            chose(validTargets.size() > min);
            return super.choosePermanentsToSacrifice(sa, min, max, validTargets, message);
        }

        @Override
        public CardCollectionView choosePermanentsToDestroy(SpellAbility sa, int min, int max, CardCollectionView validTargets, String message) {
            chose(validTargets.size() > min);
            return super.choosePermanentsToDestroy(sa, min, max, validTargets, message);
        }

        @Override
        public CardCollection chooseCardsToDiscardFrom(Player p, SpellAbility sa, CardCollection validCards, int min, int max,
                CardCollectionView visibleToChooser) {
            chose(validCards.size() > min);
            return super.chooseCardsToDiscardFrom(p, sa, validCards, min, max, visibleToChooser);
        }

        @Override
        public List<AbilitySub> chooseModeForAbility(SpellAbility sa, List<AbilitySub> possible, int min, int num, boolean allowRepeat) {
            chose(possible.size() > min);
            return super.chooseModeForAbility(sa, possible, min, num, allowRepeat);
        }

        @Override
        public List<OptionalCostValue> chooseOptionalCosts(SpellAbility chosen, List<OptionalCostValue> optionalCostValues) {
            chose(true);
            return super.chooseOptionalCosts(chosen, optionalCostValues);
        }

        @Override
        public boolean confirmAction(SpellAbility sa, PlayerActionConfirmMode mode, String message, List<String> options, Card cardToShow,
                Map<String, Object> params) {
            chose(true);
            return super.confirmAction(sa, mode, message, options, cardToShow, params);
        }

        @Override
        public boolean confirmTrigger(WrappedAbility wrapper) {
            chose(!wrapper.isMandatory());
            return super.confirmTrigger(wrapper);
        }

        @Override
        public boolean confirmReplacementEffect(ReplacementEffect replacementEffect, SpellAbility effectSA, GameEntity affected, String question) {
            chose(true);
            return super.confirmReplacementEffect(replacementEffect, effectSA, affected, question);
        }
    }
}
