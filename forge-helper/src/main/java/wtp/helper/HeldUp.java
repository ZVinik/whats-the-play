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
import forge.game.GameActionUtil;
import forge.game.card.Card;
import forge.game.card.CardLists;
import forge.game.card.CardPredicates;
import forge.game.cost.Cost;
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
import java.util.Set;
import java.util.TreeSet;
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

    private enum Kind { NOT_HELD, HELD, UNPRICED }

    private record Verdict(Kind kind, Integer x) {}

    private static final Verdict NOT_HELD = new Verdict(Kind.NOT_HELD, null);
    private static final Verdict UNPRICED = new Verdict(Kind.UNPRICED, null);

    /** Test hook: runs before each play is judged. */
    static Consumer<SpellAbility> fault;

    /** {@code {"plays":[...],"unpriced":[...]}}, or "unsupported_source" when a mana source can't be modeled. */
    public static JsonElement of(Games.Loaded l) {
        Player expert = l.expert();
        EnumeratingController controller = (EnumeratingController) expert.getController();
        Set<Play> held = new TreeSet<>(ORDER);
        Set<Play> unpriced = new TreeSet<>(ORDER);
        try {
            for (Card c : cards(l.game(), expert)) {
                for (SpellAbility sa : abilities(c, expert)) {
                    if (fault != null) fault.accept(sa);
                    Verdict v = judge(sa, expert, controller);
                    if (v.kind() == Kind.NOT_HELD) continue;
                    String ability = sa.isSpell() ? null : sa.toString();
                    (v.kind() == Kind.HELD ? held : unpriced).add(new Play(EnumeratingController.playName(sa), ability, v.x()));
                }
            }
        } catch (Unsupported u) {
            // Every play that costs mana enumerates the same sources, so one it can't model fails all of them.
            if (u.reason.startsWith("mana_source")) return new JsonPrimitive("unsupported_source");
            throw u;
        } catch (VirtualMachineError e) {
            throw e;
        } catch (Throwable t) {
            // A bug in pricing one end must not cost the step its reply; the grade for that end is a name.
            return new JsonPrimitive("held_up_error:" + t.getClass().getSimpleName());
        }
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
        return out;
    }

    private static Verdict judge(SpellAbility sa, Player expert, EnumeratingController controller) {
        if (sa.isManaAbility() || sa.isLandAbility() || !(sa.isSpell() || sa.isActivatedAbility())) return NOT_HELD;
        sa.setActivatingPlayer(expert);
        SpellAbilityRestriction r = sa.getRestrictions();
        // Neither survives to the opponent's turn: "only during your turn", and anything at sorcery speed.
        if (r.isPlayerTurn() || !sa.canCastTiming(expert)) return NOT_HELD;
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
            if (!sa.canPlay()) return stateDependent(r) ? UNPRICED : NOT_HELD;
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

    /** Restrictions on the board or life that the opponent's turn could change; one failing can't be told from one that will hold. */
    private static boolean stateDependent(SpellAbilityRestriction r) {
        return r.getIsPresent() != null || r.getsVarToCheck() != null || r.getLifeTotal() != null || r.isThreshold()
                || r.isMetalcraft() || r.isDelirium() || r.isHellbent() || r.isBlessing();
    }

    private static Verdict price(SpellAbility sa, Player expert, EnumeratingController controller) {
        Card host = sa.getHostCard();
        // A reduction on the spell's own card that waits for a target ("costs {3} less if it targets a tapped
        // creature") is held at its reduced price: the expert held the option, and a target is not checked.
        Map<StaticAbility, String> targeted = new HashMap<>();
        for (StaticAbility st : host.getStaticAbilities()) {
            if (st.checkMode(StaticAbilityMode.ReduceCost) && st.hasParam("ValidTarget") && !st.hasParam("UnlessValidTarget")
                    && "Card.Self".equals(st.getParam("ValidCard"))) {
                targeted.put(st, st.getParam("ValidTarget"));
            }
        }
        try {
            targeted.keySet().forEach(st -> st.removeParam("ValidTarget"));
            if (raisedUnlessTarget(sa, expert)) throw new Unsupported("held_up:raise_unless_target");
            Search search = new Search(sa, expert, controller);
            if (!sa.costHasManaX()) return search.affordable(0) ? new Verdict(Kind.HELD, null) : NOT_HELD;
            int best = 0;
            for (int x = 1; x <= MAX_X && search.affordable(x); x++) best = x;
            return best > 0 ? new Verdict(Kind.HELD, best) : NOT_HELD;
        } finally {
            targeted.forEach((st, v) -> st.putParam("ValidTarget", v));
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
                    boolean ok = viaTarget ? controller.withATarget(sa, () -> pays(plan, x)) : pays(plan, x);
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
