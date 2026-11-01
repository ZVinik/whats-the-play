// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import forge.ai.ComputerUtilMana;
import forge.card.CardStateName;
import forge.game.Game;
import forge.game.ability.AbilityUtils;
import forge.util.Expressions;
import forge.game.GameActionUtil;
import forge.game.card.Card;
import forge.game.card.CardLists;
import forge.game.card.CardPlayOption;
import forge.game.card.CardPredicates;
import forge.game.card.CardState;
import forge.game.cost.Cost;
import forge.game.staticability.StaticAbilityCastWithFlash;
import forge.game.spellability.Spell;
import forge.game.spellability.OptionalCostValue;
import forge.game.spellability.OptionalCost;
import forge.game.spellability.AbilitySub;
import forge.game.cost.CostWaterbend;
import forge.game.cost.CostPayment;
import forge.game.cost.CostPart;
import forge.game.cost.CostSacrifice;
import forge.game.cost.CostTapType;
import forge.game.keyword.Keyword;
import forge.game.mana.ManaCostBeingPaid;
import forge.game.phase.PhaseType;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityRestriction;
import forge.game.staticability.StaticAbility;
import forge.game.staticability.StaticAbilityMode;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * What the expert holds up going into the opponent's turn: each play of theirs that they could make there,
 * at the cheapest it could cost, and pay for from what they left untapped. The grade is that the expert held
 * the play, not that they cast it, so nothing about the opponent's turn is played through here.
 *
 * It reads the end of the expert's turn, so what is true at their cleanup but not on the opponent's turn
 * (a once-per-turn limit that resets only after this point, "only during an opponent's turn") is forced to
 * the opponent's side while each play is judged. A condition that can't be forced leaves the play unpriced,
 * never "not held": a missing play would read as the expert having passed it up.
 */
public final class HeldUp {
    private HeldUp() {}

    /** Convoke, improvise, crew and cost-sacrifice choices are searched over the sources among their candidates. */
    static final int MAX_CANDIDATES = 6;

    /** A play whose X keeps growing is bounded here; no real mana base pays for more. */
    private static final int MAX_X = 30;

    /** Payment searches one play may make before it is left unpriced; a big board with a big X would otherwise take seconds. */
    static final long MAX_WORK = 100_000;

    static long maxWork = MAX_WORK;

    private record Play(String name, String ability, Integer x) {}

    private static final Comparator<Play> ORDER = Comparator.comparing(Play::name)
            .thenComparing(Play::ability, Comparator.nullsFirst(Comparator.naturalOrder()))
            .thenComparing(Play::x, Comparator.nullsFirst(Comparator.naturalOrder()));

    /** What committing cards to a play's own cost leaves for mana: {@code used} are tapped for convoke, {@code excluded} can't make mana. */
    private record Plan(Set<Card> used, Set<Card> excluded) {}

    enum Kind { NOT_HELD, HELD, UNPRICED }

    record Verdict(Kind kind, Integer x) {}

    private static final Verdict NOT_HELD = new Verdict(Kind.NOT_HELD, null);
    private static final Verdict UNPRICED = new Verdict(Kind.UNPRICED, null);

    /** Test hook: runs before each play is judged. */
    static Consumer<SpellAbility> fault;

    /** Test hook: runs after each static of the opponent's-turn view is set. */
    static Consumer<StaticAbility> viewFault;

    /** {@code {"plays":[...],"unpriced":[...]}}, or "unsupported_source" when a mana source can't be modeled. */
    public static JsonElement of(Games.Loaded l) {
        Player expert = l.expert();
        EnumeratingController controller = (EnumeratingController) expert.getController();
        Set<Play> held = new TreeSet<>(ORDER);
        Set<Play> unpriced = new TreeSet<>(ORDER);
        try (OpponentsTurn view = new OpponentsTurn(expert)) {
            for (Card c : cards(l.game(), expert)) {
                for (SpellAbility sa : abilities(c, expert)) {
                    if (fault != null) fault.accept(sa);
                    Verdict v = judge(sa, expert, controller, view);
                    // A flashback only an expert-turn grant gives is not one the opponent's turn has.
                    if (v.kind() == Kind.HELD && view.grantedFlashback(sa)) v = UNPRICED;
                    if (v.kind() == Kind.NOT_HELD) continue;
                    String ability = sa.isSpell() ? null : sa.toString();
                    (v.kind() == Kind.HELD ? held : unpriced).add(new Play(name(sa), ability, v.x()));
                }
            }
        } catch (Unsupported u) {
            // Every play that costs mana enumerates the same sources, so one it can't model fails all of them.
            if (u.reason.startsWith("mana_source")) return new JsonPrimitive("unsupported_source");
            return new JsonPrimitive("held_up_error:Unsupported");
        } catch (VirtualMachineError e) {
            throw e;
        } catch (Throwable t) {
            // A bug in pricing one end must not cost the step its reply; the grade for that end is a name.
            return new JsonPrimitive("held_up_error:" + t.getClass().getSimpleName());
        }
        // Two copies of a card, one priced and one not, are one play, and the priced one is the answer.
        unpriced.removeIf(u -> held.stream().anyMatch(h -> h.name().equals(u.name()) && Objects.equals(h.ability(), u.ability())));
        JsonObject out = new JsonObject();
        out.add("plays", json(held));
        out.add("unpriced", json(unpriced));
        return out;
    }

    private static JsonArray json(Set<Play> plays) {
        JsonArray a = new JsonArray();
        for (Play p : plays) {
            JsonObject o = new JsonObject();
            o.addProperty("name", p.name());
            o.add("ability", p.ability() == null ? JsonNull.INSTANCE : new JsonPrimitive(p.ability()));
            o.add("x", p.x() == null ? JsonNull.INSTANCE : new JsonPrimitive(p.x()));
            a.add(o);
        }
        return a;
    }

    /** The cards the expert could play from, as ComputerUtilAbility.getAvailableCards, without any library. */
    private static Set<Card> cards(Game game, Player expert) {
        Set<Card> out = new LinkedHashSet<>();
        out.addAll(expert.getCardsIn(ZoneType.Hand));
        out.addAll(expert.getCardsIn(ZoneType.Graveyard));
        expert.getCardsIn(ZoneType.Command).forEach(c -> {
            if (!c.isImmutable() || c.isEmblem()) out.add(c);
        });
        out.addAll(game.getCardsIn(ZoneType.Exile));
        out.addAll(expert.getCardsIn(ZoneType.Battlefield));
        return out;
    }

    /**
     * Card.getAllPossibleAbilities without its last step, which drops what can't be played right now: that
     * test would drop an "only during combat" instant at the expert's cleanup before it could be forced.
     */
    private static List<SpellAbility> abilities(Card c, Player expert) {
        List<SpellAbility> out = new ArrayList<>();
        Consumer<SpellAbility> add = sa -> {
            out.add(sa);
            out.addAll(GameActionUtil.getAlternativeCosts(sa, expert, false));
        };
        for (SpellAbility sa : c.getSpellAbilities()) {
            if (!(sa.isAdventure() && c.isOnAdventure())) add.accept(sa);
        }
        if (c.isFaceDown() && c.isInZone(ZoneType.Exile)) {
            // A foretold card shows its alternative costs only from its face-up state, and not on the turn it was foretold;
            // the opponent's turn is a later one.
            int entered = c.getTurnInZone();
            c.setTurnInZone(-1);
            try {
                for (SpellAbility sa : c.getOriginalState(CardStateName.Original).getSpellAbilities()) {
                    out.addAll(GameActionUtil.getAlternativeCosts(sa, expert, false));
                }
            } finally {
                c.setTurnInZone(entered);
            }
        }
        if (c.isModal() && c.hasState(CardStateName.Backside)) {
            for (SpellAbility sa : c.getState(CardStateName.Backside).getSpellAbilities()) {
                if (sa.isSpell() || sa.isLandAbility()) add.accept(sa);
            }
        }
        if (!c.isInPlay() && c.hasState(CardStateName.Secondary) && c.getCurrentStateName() == CardStateName.Original) {
            for (SpellAbility sa : c.getState(CardStateName.Secondary).getSpellAbilities()) {
                if (!(sa.isAdventure() && c.isOnAdventure()) && (sa.isSpell() || sa.isLandAbility())) add.accept(sa);
            }
        }
        if (c.isInPlay() && c.isFaceDown()) {
            CardState original = c.getOriginalState(CardStateName.Original);
            if (c.getCurrentStateName() == CardStateName.FaceDown) {
                for (SpellAbility sa : original.getNonManaAbilities()) if (sa.isTurnFaceUp()) out.add(sa);
            }
            if (original.getType().isCreature() && original.getManaCost() != null && !original.getManaCost().isNoCost()) {
                if (c.isManifested()) out.add(original.getManifestUp());
                if (c.isCloaked()) out.add(original.getCloakUp());
            }
        }
        return out;
    }

    /** The card's own name, which a face-down permanent hides. */
    private static String name(SpellAbility sa) {
        Card host = sa.getHostCard();
        return host.isFaceDown() && host.isInPlay() ? host.getOriginalState(CardStateName.Original).getName() : EnumeratingController.playName(sa);
    }

    private static Verdict judge(SpellAbility original, Player expert, EnumeratingController controller, OpponentsTurn view) {
        if (original.isManaAbility() || original.isLandAbility()
                || !(original.isSpell() || original.isActivatedAbility() || original.isTurnFaceUp())) return NOT_HELD;
        original.setActivatingPlayer(expert);
        SpellAbilityRestriction first = original.getRestrictions();
        // None survives to the opponent's turn: "only during your turn", and a boast or other "attacked this turn" condition.
        if (first.isPlayerTurn() || original.isBoast() || attackedThisTurn(first)) return NOT_HELD;
        // Sneak, freerunning and prowl need the expert's own combat damage or unblocked attacker, which the opponent's turn can't give them.
        if (original.isSneak() || original.isFreerunning() || original.isProwl()) return NOT_HELD;
        // The face being cast decides its timing: Stomp is an instant on a creature card.
        Card host = original.getHostCard();
        Card from = original instanceof Spell spell ? Objects.requireNonNullElse(spell.getAlternateHost(host), host) : host;
        SpellAbility sa = original;
        // The timing of a spell that flashes itself on a condition nothing here judges was settled by the end board.
        if (original.isSpell() && !host.isInstant() && view.selfFlash.contains(host)) return UNPRICED;
        if (!sa.canCastTiming(from, expert) && !StaticAbilityCastWithFlash.anyWithFlashNeedsInfo(sa, from, expert)) {
            sa = withFlashCost(sa);
            if (sa == null) return view.maybeFlashed(original, from, expert) ? UNPRICED : NOT_HELD;
        }
        // Waterbend's cost is a choice nothing here models.
        if (waterbend(sa)) return UNPRICED;
        List<SpellAbility> variants = List.of(sa);
        if (sa.isSpell() && (host.hasKeyword(Keyword.SPREE) || host.hasKeyword(Keyword.TIERED))) {
            variants = withEachMode(sa);
            if (variants.isEmpty()) return UNPRICED;
        }
        Verdict best = NOT_HELD;
        boolean skipped = false;
        for (SpellAbility variant : variants) {
            if (variant == null) {
                skipped = true;
                continue;
            }
            Verdict v = judgeOne(variant, from, expert, controller);
            if (beats(v, best)) best = v;
        }
        // A mode nothing here prices could be the one the expert held, so no mode paid for is not "not held".
        return skipped && best.kind() == Kind.NOT_HELD ? UNPRICED : best;
    }

    /** Held beats unpriced beats not held, and the largest X across modes is the answer. */
    static boolean beats(Verdict v, Verdict best) {
        if (v.kind() == Kind.HELD) return best.kind() != Kind.HELD || v.x() != null && (best.x() == null || v.x() > best.x());
        return v.kind() == Kind.UNPRICED && best.kind() == Kind.NOT_HELD;
    }

    /** Forge checks the locks on casting and activating (CantBeCast, CantBeActivated) only when a play is made, not in canPlay. */
    private static boolean unlocked(SpellAbility sa, Player expert) {
        Card host = sa.getHostCard();
        SpellAbility castSA = host.getCastSA();
        try {
            return sa.checkRestrictions(expert);
        } finally {
            // The check marks the card as being cast.
            host.setCastSA(castSA);
        }
    }

    private static Verdict judgeOne(SpellAbility sa, Card from, Player expert, EnumeratingController controller) {
        sa.setActivatingPlayer(expert);
        SpellAbilityRestriction r = sa.getRestrictions();
        boolean opponentTurn = r.isOpponentTurn(), firstCombat = r.getFirstCombatOnly(), afterBlockers = r.getAfterBlockersOnly();
        String limit = r.getLimitToCheck();
        Set<PhaseType> phases = EnumSet.noneOf(PhaseType.class);
        phases.addAll(r.getPhases());
        ManaPayments.budget = maxWork;
        try {
            r.setOpponentTurn(false);
            r.setFirstCombatOnly(false);
            r.setAfterBlockersOnly(false);
            r.setLimitToCheck(null);
            r.getPhases().clear();
            if (!unlocked(sa, expert)) return NOT_HELD;
            if (!sa.canPlay()) {
                if (!stateDependent(sa, r) || !elseHolds(sa, r, from)) return NOT_HELD;
                // The mana is the one thing left to check, and it doesn't depend on the condition.
                return price(sa, expert, controller).kind() == Kind.NOT_HELD ? NOT_HELD : UNPRICED;
            }
            return price(sa, expert, controller);
        } catch (Unsupported u) {
            if (u.reason.startsWith("mana_source")) throw u;
            return UNPRICED;
        } catch (NeedChoice n) {
            return UNPRICED;
        } finally {
            ManaPayments.budget = Long.MAX_VALUE;
            r.setOpponentTurn(opponentTurn);
            r.setFirstCombatOnly(firstCombat);
            r.setAfterBlockersOnly(afterBlockers);
            r.setLimitToCheck(limit);
            r.getPhases().addAll(phases);
        }
    }

    /** Boast reads "IsPresent Card.attackedThisTurn": true now, never on the opponent's turn. */
    private static boolean attackedThisTurn(SpellAbilityRestriction r) {
        return r.getIsPresent() != null && r.getIsPresent().contains("attackedThisTurn");
    }

    /** The spell with its MayFlashCost paid on top, which makes it castable at instant speed; null if it has none. */
    private static SpellAbility withFlashCost(SpellAbility sa) {
        for (OptionalCostValue v : GameActionUtil.getOptionalCostValues(sa)) {
            if (v.getType() == OptionalCost.Flash) return GameActionUtil.addOptionalCosts(sa, List.of(v));
        }
        return null;
    }

    private static boolean waterbend(SpellAbility sa) {
        Cost cost = sa.getPayCosts();
        return cost != null && (cost.getMaxWaterbend() != null || cost.getCostParts().stream().anyMatch(p -> p instanceof CostWaterbend));
    }

    /** A copy of a Spree or Tiered spell for each mode, with that mode's cost on top of its own; null stands for a mode that isn't mana only. */
    private static List<SpellAbility> withEachMode(SpellAbility sa) {
        List<SpellAbility> out = new ArrayList<>();
        for (AbilitySub mode : sa.getAdditionalAbilityList("Choices")) {
            Cost c = mode.hasParam("ModeCost") ? new Cost(mode.getParam("ModeCost"), false) : null;
            if (c == null || !c.isOnlyManaCost()) {
                out.add(null);
                continue;
            }
            SpellAbility copy = sa.copy();
            // copy() shares Cost.Zero, and adding a mode to it would add that mode to every free cost.
            if (copy.getPayCosts() == Cost.Zero) copy.setPayCosts(Cost.Zero.copy());
            copy.getPayCosts().add(c);
            out.add(copy);
        }
        return out;
    }

    /**
     * Restrictions on the board or life that the opponent's turn could change, and the alternative costs that
     * need something to have happened this turn; one failing can't be told from one that will hold.
     */
    private static boolean stateDependent(SpellAbility sa, SpellAbilityRestriction r) {
        return r.getIsPresent() != null || r.getsVarToCheck() != null || r.getLifeTotal() != null || r.isThreshold()
                || r.isMetalcraft() || r.isDelirium() || r.isHellbent() || r.isBlessing()
                || sa.isSpectacle() || sa.isSurged();
    }

    /** Whether the zone, the activator and the non-mana costs all pass, so the state condition is what failed. */
    private static boolean elseHolds(SpellAbility sa, SpellAbilityRestriction r, Card from) {
        return r.checkZoneRestrictions(from, sa) && r.checkActivatorRestrictions(from, sa)
                && CostPayment.canPayAdditionalCosts(sa.getPayCosts(), sa, false);
    }

    /** What can gate a static on the board, the turn or the day; {@link #gate} says what the opponent's turn does to each. */
    private static final List<String> GATES = List.of("CheckSVar", "IsPresent", "IsPresent2", "Condition", "LifeTotal", "Metalcraft",
            "Delirium", "Threshold", "Hellbent", "Bloodthirst", "FatefulHour", "Monarch", "Revolt", "Blessing", "EnduringStory", "DayTime");

    /** What the opponent's turn does to one condition: FORCE is met (it can happen there), BOARD is read off the end board, UNKNOWN is unpriced. */
    private enum Gate { FORCE, BOARD, UNKNOWN }

    /**
     * Events and counts the opponent's turn can produce: attackers and blockers, a creature that died or left, life
     * gained or lost, a life total, a graveyard count (either player's), what the opponent cast or drew.
     */
    private static final Pattern PRODUCIBLE = Pattern.compile("attacking|blocking|blocked"
            + "|Count\\$(Morbid|LeftBattlefieldThisTurn|ThisTurnEntered_Graveyard|YourLifeTotal|Life\\w*ThisTurn)|LifeTotal"
            + "|ValidGraveyard|CardsInGraveyard|PlayerCountOpponents\\$[\\w ]*(CardsDrawn|SpellsCastThisTurn)");

    /** The expert's own attackers (and raid) can't exist on the opponent's turn: read off the end board, where they are gone. */
    private static boolean ownAttack(String t) {
        return t.contains("Count$AttackersDeclared") || own(t) && Pattern.compile("attacking(?![A-Za-z])").matcher(t).find();
    }

    /**
     * R47: only a recognised condition is forced as met, so anything else (the opponent's board, hand size, what the
     * expert drew) leaves the play unpriced instead of held on a guess. Conditions on the expert's own battlefield
     * (R43), the turn and the day are not forced: the end board, and {@link OpponentsTurn}, answer them.
     */
    private static Gate gate(StaticAbility st, String key) {
        String v = st.getParam(key);
        return switch (key) {
            case "ValidTarget", "LifeTotal" -> Gate.FORCE;
            case "Condition" -> switch (v) {
                case "PlayerTurn", "NotPlayerTurn", "Night", "Day", "Metalcraft", "Ferocious" -> Gate.BOARD;
                case "Delirium", "Threshold" -> Gate.FORCE;
                default -> Gate.UNKNOWN;
            };
            case "IsPresent", "IsPresent2" -> {
                String zone = st.getParamOrDefault(key.equals("IsPresent") ? "PresentZone" : "PresentZone2", "Battlefield");
                yield zone.equals("Graveyard") ? Gate.FORCE : !zone.equals("Battlefield") ? Gate.UNKNOWN
                        : ownAttack(v) ? Gate.BOARD : PRODUCIBLE.matcher(v).find() ? Gate.FORCE : own(v) ? Gate.BOARD : Gate.UNKNOWN;
            }
            // An inline count (Of One Mind) is its own text.
            case "CheckSVar" -> {
                String t = st.hasSVar(v) ? st.getSVar(v) : v;
                yield ownAttack(t) ? Gate.BOARD : PRODUCIBLE.matcher(t).find() ? Gate.FORCE
                        : t.startsWith("Count$ThisTurnCast") || (t.startsWith("Count$Valid ") || t.startsWith("Count$MostProminentCreatureType")) && own(t)
                        ? Gate.BOARD : Gate.UNKNOWN;
            }
            default -> Gate.UNKNOWN;
        };
    }

    private static Verdict price(SpellAbility sa, Player expert, EnumeratingController controller) {
        Card host = sa.getHostCard();
        // A reduction on the spell's own card that waits for a target ("costs {3} less if it targets a tapped
        // creature") is held at its reduced price: the expert held the option, and a target is not checked. So is
        // one that waits for a condition ("costs {2} less if you gained life this turn").
        Map<StaticAbility, Map<String, String>> forced = new HashMap<>();
        try {
            for (StaticAbility st : host.getStaticAbilities()) {
                if (!st.checkMode(StaticAbilityMode.ReduceCost) || !"Card.Self".equals(st.getParam("ValidCard"))) continue;
                // Its amount is a count (attackers, graveyard cards, affinity, harmonize) that the opponent's turn sets.
                boolean applies = st.matchesValidParam("ValidSpell", sa) && (sa.isSpell() || !"Spell".equals(st.getParam("Type")));
                if (!constant(st.getParam("Amount")) && applies) throw new Unsupported("held_up:scaled_reduction");
                List<String> keys = new ArrayList<>(GATES);
                if (!st.hasParam("UnlessValidTarget")) keys.add("ValidTarget");
                Map<String, String> saved = new HashMap<>();
                forced.put(st, saved);
                for (String k : keys) {
                    if (!st.hasParam(k)) continue;
                    Gate g = gate(st, k);
                    if (g == Gate.UNKNOWN && applies) throw new Unsupported("held_up:unrecognised_condition");
                    if (g != Gate.FORCE) continue;
                    saved.put(k, st.getParam(k));
                    st.removeParam(k);
                }
            }
            if (raisedUnlessTarget(sa, expert)) throw new Unsupported("held_up:raise_unless_target");
            Search search = new Search(sa, expert, controller);
            if (!sa.costHasManaX()) return search.affordable(0) ? new Verdict(Kind.HELD, null) : NOT_HELD;
            int best = 0;
            for (int x = 1; x <= MAX_X && search.affordable(x); x++) best = x;
            return best > 0 ? new Verdict(Kind.HELD, best) : NOT_HELD;
        } finally {
            forced.forEach((st, saved) -> saved.forEach(st::putParam));
        }
    }

    private static boolean constant(String amount) {
        return amount == null || amount.matches("\\d+") || amount.equals("Undaunted");
    }

    private static boolean own(String filter) {
        return filter.contains("YouCtrl") || filter.contains("YouOwn") || filter.contains("Self");
    }

    /** An SVar's text; a condition may hold the count itself (Of One Mind). */
    private static String svarText(StaticAbility st, String v) {
        return st.hasSVar(v) ? st.getSVar(v) : v;
    }

    /**
     * Whether it is night on the opponent's turn: Forge turns day to night when the turn's player cast no spell and
     * night to day when a player cast two or more; null before either has happened.
     */
    static Boolean nightOnTheirTurn(Player expert) {
        Game game = expert.getGame();
        if (game.isNeitherDayNorNight()) return null;
        int cast = expert.getSpellsCastThisTurn();
        return game.isNight() ? cast < 2 : cast == 0;
    }

    /**
     * The pricing statics (cost changes, flash grants and the locks on casting and activating, on any card) as the
     * opponent's turn will see them, while the expert's end is judged: "during your turn" off and "not your turn" on
     * for the expert's cards (the other way for the opponent's), night or day as predicted, a spells-cast-this-turn
     * count at 0 for the expert's casts and met for the opponent's, "first spell" limits met, and the flash grants
     * that wait for an event (an attacker, a blocker, the opponent casting a spell, an opponent's end step) taken as
     * met. A static that must be off is given a game stage that never holds. The expert's "during your turn" grants
     * of play (MayPlay, which hangs on each card it reaches) are withdrawn from those cards; a granted flashback is
     * a keyword Forge can't take back, so the plays it alone enables are left unpriced. Closing puts everything back.
     */
    private static final class OpponentsTurn implements AutoCloseable {
        private final Map<StaticAbility, Map<String, String>> saved = new HashMap<>();
        private final Map<Card, Map<StaticAbility, CardPlayOption>> mayPlay = new HashMap<>();
        /** Flash grants waiting on a condition nothing here can judge; the sorceries they might allow are unpriced. */
        private final List<StaticAbility> unknownFlash = new ArrayList<>();
        private final List<StaticAbility> flashbackGrants = new ArrayList<>();
        /** Cards with their own flash static on a condition nothing here judges: the keyword is on or off by the end board, so the spell is unpriced. */
        private final Set<Card> selfFlash = new HashSet<>();
        private final Boolean night;

        OpponentsTurn(Player expert) {
            night = nightOnTheirTurn(expert);
            Player opponent = expert.getSingleOpponent();
            try {
                for (Card c : expert.getGame().getCardsInGame()) {
                    for (StaticAbility st : c.getStaticAbilities()) {
                        if (grantsFlashToSelf(st) && GATES.stream().anyMatch(k -> st.hasParam(k) && gate(st, k) == Gate.UNKNOWN)) selfFlash.add(c);
                        if (st.checkMode(StaticAbilityMode.ReduceCost) || st.checkMode(StaticAbilityMode.RaiseCost)
                                || st.checkMode(StaticAbilityMode.CastWithFlash) || st.checkMode(StaticAbilityMode.CantBeCast)
                                || st.checkMode(StaticAbilityMode.CantBeActivated) || grantsPlay(st)) {
                            view(st, expert, opponent);
                            if (viewFault != null) viewFault.accept(st);
                        }
                    }
                }
            } catch (Throwable t) {
                // A static changed before the failure would stay changed for every later step on this game.
                close();
                throw t;
            }
        }

        private static boolean grantsFlashToSelf(StaticAbility st) {
            return st.checkMode(StaticAbilityMode.Continuous) && (st.hasParam("CharacteristicDefining") || "Card.Self".equals(st.getParam("Affected")))
                    && List.of(st.getParamOrDefault("AddKeyword", "").split(" & ")).contains("Flash");
        }

        private static boolean grantsPlay(StaticAbility st) {
            return st.checkMode(StaticAbilityMode.Continuous) && (st.hasParam("MayPlay") || st.getParamOrDefault("AddKeyword", "").contains("Flashback"));
        }

        private void set(StaticAbility st, String key, String value) {
            Map<String, String> m = saved.computeIfAbsent(st, k -> new HashMap<>());
            if (!m.containsKey(key)) m.put(key, st.getParam(key));
            if (value == null) st.removeParam(key);
            else st.putParam(key, value);
        }

        private void unset(StaticAbility st, String... keys) {
            for (String k : keys) if (st.hasParam(k)) set(st, k, null);
        }

        private void view(StaticAbility st, Player expert, Player opponent) {
            Card host = st.getHostCard();
            // A card the expert may play from a zone it isn't controlled in (the opponent's exile) is the expert's to cast.
            boolean mine = host.getController().equals(expert) || !host.isInPlay() && !host.mayPlay(expert).isEmpty();
            boolean on = true;
            String condition = st.getParam("Condition");
            if ("PlayerTurn".equals(condition)) on = !mine;
            else if ("NotPlayerTurn".equals(condition)) on = mine;
            else if ("Night".equals(condition) || "Day".equals(condition)) on = night != null && night == "Night".equals(condition);
            if (st.hasParam("PlayerTurn")) on &= AbilityUtils.getDefinedPlayers(host, st.getParam("PlayerTurn"), st).contains(opponent);
            String count = st.getParam("CheckSVar");
            if (count != null && svarText(st, count).startsWith("Count$ThisTurnCast")) {
                // Spells the opponent cast this turn are an event to take as met; the expert's own start at 0.
                String t = svarText(st, count);
                if (t.contains(mine ? "YouCtrl" : "OppCtrl") && !t.contains(mine ? "OppCtrl" : "YouCtrl")) {
                    String compare = st.getParamOrDefault("SVarCompare", "GE1");
                    on &= Expressions.compare(0, compare.substring(0, 2), AbilityUtils.calculateAmount(host, compare.substring(2), st));
                }
                unset(st, "CheckSVar", "SVarCompare");
            }
            // A lock is not a grant: unsetting its limit would make it bind all turn. One that can't bind a single play
            // on the opponent's turn (a per-turn cast limit, a combat-only lock, a count of casts) is switched off instead.
            if ((st.checkMode(StaticAbilityMode.CantBeCast) || st.checkMode(StaticAbilityMode.CantBeActivated))
                    && (st.hasParam("NumLimitEachTurn") || st.hasParam("Phases") || count != null && svarText(st, count).startsWith("Count$ThisTurnCast"))) on = false;
            if (!on) {
                set(st, "GameStage", "BeforeMulligan");
                if (grantsPlay(st)) withdraw(st, expert.getGame());
                return;
            }
            if (condition != null && List.of("PlayerTurn", "NotPlayerTurn", "Night", "Day").contains(condition)) unset(st, "Condition");
            unset(st, "PlayerTurn", "Phases");
            if (st.checkMode(StaticAbilityMode.ReduceCost) || st.checkMode(StaticAbilityMode.RaiseCost)) unset(st, "OnlyFirstSpell");
            if (st.checkMode(StaticAbilityMode.CastWithFlash)) {
                for (String k : List.of("IsPresent", "IsPresent2", "CheckSVar", "Condition")) {
                    if (!st.hasParam(k)) continue;
                    Gate g = gate(st, k);
                    if (g == Gate.UNKNOWN) {
                        // Off while plays are timed, so a sorcery it might free is found out and left unpriced.
                        unknownFlash.add(st);
                        set(st, "GameStage", "BeforeMulligan");
                    }
                    else if (g == Gate.FORCE) unset(st, k, k.equals("CheckSVar") ? "SVarCompare" : k);
                }
            }
        }

        /** Takes the static's permission to play off every card it reached, keeping each card's own map to put back. */
        private void withdraw(StaticAbility st, Game game) {
            if (st.hasParam("MayPlay")) {
                for (Card c : game.getCardsInGame()) {
                    if (!c.getMayPlay().containsKey(st)) continue;
                    mayPlay.putIfAbsent(c, c.getMayPlay());
                    c.removeMayPlay(st);
                }
            }
            if (st.getParamOrDefault("AddKeyword", "").contains("Flashback")) flashbackGrants.add(st);
        }

        /** Whether a flash grant that can't be judged might be what lets this spell be cast. */
        boolean maybeFlashed(SpellAbility sa, Card from, Player expert) {
            return sa.isSpell() && unknownFlash.stream().anyMatch(st -> st.zonesCheck() && StaticAbilityCastWithFlash.applyWithFlashAbility(st, sa, from, expert));
        }

        /** Whether this is a flashback the card has only from a withdrawn grant. */
        boolean grantedFlashback(SpellAbility sa) {
            Card c = sa.getHostCard();
            return sa.isFlashback() && !c.getCurrentState().hasIntrinsicKeyword(Keyword.FLASHBACK)
                    && flashbackGrants.stream().anyMatch(st -> c.isValid(st.getParam("Affected"), st.getHostCard().getController(), st.getHostCard(), st));
        }

        @Override
        public void close() {
            saved.forEach((st, m) -> m.forEach((k, v) -> {
                if (v == null) st.removeParam(k);
                else st.putParam(k, v);
            }));
            mayPlay.forEach(Card::setMayPlay);
        }
    }

    /** Mavinda's "costs more unless it targets": a target the expert never chose decides the price, so it is left unpriced. */
    private static boolean raisedUnlessTarget(SpellAbility sa, Player expert) {
        boolean targets = false;
        for (SpellAbility s = sa; s != null; s = s.getSubAbility()) targets |= s.usesTargeting();
        if (!targets) return false;
        Set<Card> scanned = new HashSet<>(expert.getGame().getCardsIn(List.of(ZoneType.Battlefield, ZoneType.Stack, ZoneType.Command)));
        scanned.add(sa.getHostCard());
        for (Card c : scanned) {
            for (StaticAbility st : c.getStaticAbilities()) {
                if (st.checkMode(StaticAbilityMode.RaiseCost) && st.hasParam("UnlessValidTarget")) return true;
            }
        }
        return false;
    }

    /** The ways of committing cards to one play's own cost, each priced against the expert's live untapped sources. */
    private static final class Search {
        final SpellAbility sa;
        final Player expert;
        final EnumeratingController controller;
        final Cost cost;
        final boolean viaTarget;
        final List<Plan> plans;
        final Map<String, Boolean> memo = new HashMap<>();

        Search(SpellAbility sa, Player expert, EnumeratingController controller) {
            this.sa = sa;
            this.expert = expert;
            this.controller = controller;
            this.cost = sa.getPayCosts();
            this.viaTarget = controller.targetCanLowerCost(sa);
            this.plans = plans();
        }

        boolean affordable(int x) {
            controller.pricing = Set.of();
            try {
                for (Plan plan : plans) {
                    controller.pricing = plan.used();
                    // The price with no target is what a play with no reducer pays; a reducer's target can only lower it.
                    boolean ok = pays(plan, x) || viaTarget && controller.withATarget(sa, () -> pays(plan, x));
                    if (ok) return true;
                }
                return false;
            } finally {
                controller.pricing = null;
            }
        }

        /** The same option set as {@code EnumeratingController.canPay}, so restrictions are checked against the real spell. */
        boolean pays(Plan plan, int x) {
            ManaCostBeingPaid price = ComputerUtilMana.calculateManaCost(cost, sa, expert, true, x, false);
            // Each Phyrexian shard the life total can afford is paid with 2 life instead of mana.
            for (int paid = 1; expert.getLife() > 2 * paid && expert.canPayLife(2 * paid, false, sa) && price.payPhyrexian(); paid++) {}
            String ids = plan.excluded().stream().map(c -> Integer.toString(c.getId())).sorted().collect(Collectors.joining(","));
            return memo.computeIfAbsent(price + "|" + ids, k -> ManaPayments.payable(expert, price, sa, plan.excluded()));
        }

        /**
         * A card committed to the cost can't also make mana, so only the sources among the candidates matter:
         * every subset of them is tried, beside all the candidates that make no mana, which cost nothing to
         * use. Cards the cost could take from either kind, or two costs competing for cards, are not modeled.
         */
        List<Plan> plans() {
            Card host = sa.getHostCard();
            boolean creatures = sa.isSpell() && host.hasKeyword(Keyword.CONVOKE) || sa.hasParam("TapCreaturesForMana");
            boolean artifacts = sa.isSpell() && host.hasKeyword(Keyword.IMPROVISE);
            List<CostPart> parts = new ArrayList<>();
            if (cost != null) {
                for (CostPart part : cost.getCostParts()) {
                    if (part instanceof CostTapType t && !t.getType().equals("OriginalHost")
                            || part instanceof CostSacrifice s && !s.payCostFromSource()) {
                        parts.add(part);
                    }
                }
            }
            if ((creatures || artifacts) && !parts.isEmpty() || parts.size() > 1) throw new Unsupported("held_up:cost_choice");
            if (!creatures && !artifacts && parts.isEmpty()) return List.of(new Plan(Set.of(), Set.of()));
            List<Card> candidates = new ArrayList<>();
            int need = 0;
            int power = -1;
            if (parts.isEmpty()) {
                for (Card c : expert.getCardsIn(ZoneType.Battlefield)) {
                    if (c.canTap() && (creatures && c.isCreature() || artifacts && c.isArtifact())) candidates.add(c);
                }
            } else {
                CostPart part = parts.get(0);
                String type = part.getType();
                if (part instanceof CostSacrifice s) {
                    if (!Costs.typedSacrifice(s)) throw new Unsupported("held_up:cost_choice");
                    candidates.addAll(CardLists.filter(CardLists.getValidCards(expert.getCardsIn(ZoneType.Battlefield), type.split(";"),
                            expert, host, sa), CardPredicates.canBeSacrificedBy(sa, false)));
                    need = Integer.parseInt(part.getAmount());
                } else {
                    if (type.contains(".sharesCreatureTypeWith")) throw new Unsupported("held_up:cost_choice");
                    if (type.contains("+withTotalPowerGE")) {
                        power = Integer.parseInt(type.split("withTotalPowerGE")[1]);
                        type = type.replace("+withTotalPowerGE" + power, "");
                    } else if (!part.getAmount().matches("\\d+")) {
                        throw new Unsupported("held_up:cost_choice");
                    } else {
                        need = Integer.parseInt(part.getAmount());
                    }
                    candidates.addAll(CardLists.filter(CardLists.getValidCards(expert.getCardsIn(ZoneType.Battlefield), type.split(";"),
                            expert, host, sa), sa.isCrew() ? CardPredicates.CAN_CREW : CardPredicates.CAN_TAP));
                    candidates.remove(host);
                }
            }
            List<Card> sources = new ArrayList<>(), others = new ArrayList<>();
            for (Card c : candidates) (ManaPayments.makesMana(expert, c) ? sources : others).add(c);
            if (sources.size() > MAX_CANDIDATES) throw new Unsupported("held_up:too_many_candidates");
            List<Plan> out = new ArrayList<>();
            for (int mask = 0; mask < 1 << sources.size(); mask++) {
                Set<Card> chosen = new HashSet<>();
                for (int i = 0; i < sources.size(); i++) if ((mask >> i & 1) == 1) chosen.add(sources.get(i));
                if (!parts.isEmpty()) {
                    boolean enough = power >= 0 ? total(chosen) + total(others) >= power
                            : chosen.size() <= need && others.size() >= need - chosen.size();
                    if (!enough) continue;
                }
                Set<Card> used = new HashSet<>();
                if (parts.isEmpty()) {
                    used.addAll(others);
                    used.addAll(chosen);
                }
                out.add(new Plan(used, chosen));
            }
            return out;
        }

        private int total(Iterable<Card> cards) {
            int sum = 0;
            for (Card c : cards) sum += c.getNetPower();
            return sum;
        }
    }
}
