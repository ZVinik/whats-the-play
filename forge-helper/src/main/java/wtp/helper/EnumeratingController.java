// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static wtp.helper.Combinations.MAX_OPTIONS;
import static wtp.helper.Combinations.numbers;
import static wtp.helper.Combinations.permutations;
import static wtp.helper.Combinations.subsets;
import static wtp.helper.Costs.choiceFree;
import static wtp.helper.Costs.typedBehold;
import static wtp.helper.Costs.typedDiscard;
import static wtp.helper.Costs.typedSacrifice;
import static wtp.helper.Costs.unpaidPart;
import static wtp.helper.Labels.label;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import forge.ai.AiCostDecision;
import forge.ai.ComputerUtilAbility;
import forge.ai.ComputerUtilMana;
import forge.card.ColorSet;
import forge.card.MagicColor;
import forge.card.mana.ManaCost;
import forge.card.mana.ManaCostShard;
import forge.game.card.Card;
import forge.game.card.CardCollection;
import forge.game.card.CardCollectionView;
import forge.game.card.CardLists;
import forge.game.card.CardPredicates;
import forge.game.card.CounterType;
import forge.game.combat.AttackConstraints;
import forge.game.combat.Combat;
import forge.game.combat.CombatUtil;
import forge.game.cost.Cost;
import forge.game.cost.CostAdjustment;
import forge.game.cost.CostBehold;
import forge.game.cost.CostDecisionMakerBase;
import forge.game.cost.CostDiscard;
import forge.game.cost.CostEnlist;
import forge.game.cost.CostPart;
import forge.game.cost.CostPartMana;
import forge.game.cost.CostPartWithList;
import forge.game.cost.CostPayment;
import forge.game.cost.CostReveal;
import forge.game.cost.CostSacrifice;
import forge.game.cost.CostTapType;
import forge.game.cost.PaymentDecision;
import forge.game.Game;
import forge.game.GameActionUtil;
import forge.game.GameEntity;
import forge.game.GameObject;
import forge.game.keyword.Keyword;
import forge.game.keyword.KeywordInterface;
import forge.game.mana.ManaConversionMatrix;
import forge.game.mana.ManaCostBeingPaid;
import forge.game.phase.PhaseType;
import forge.game.replacement.ReplacementEffect;
import forge.game.replacement.ReplacementType;
import forge.game.player.DelayedReveal;
import forge.game.player.Player;
import forge.game.player.PlayerActionConfirmMode;
import forge.game.player.PlaySpellAbility;
import forge.game.spellability.AbilitySub;
import forge.game.spellability.OptionalCostValue;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityStackInstance;
import forge.game.spellability.TargetRestrictions;
import forge.game.staticability.StaticAbility;
import forge.game.staticability.StaticAbilityMode;
import forge.game.trigger.WrappedAbility;
import forge.game.zone.ZoneType;
import forge.util.collect.FCollectionView;
import forge.util.ITriggerEvent;
import forge.util.Localizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.Set;
import java.util.TreeSet;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.ImmutablePair;

/**
 * A player's controller: the expert's in a puzzle, both players' in replay mode. Every decision Forge asks of
 * its player is either branching (turned into a {@link Choice} and answered by the {@link Chooser}), passed
 * through because it chooses nothing that changes the game, or {@link Unsupported} (mostly in
 * {@link RefusingController}). ControllerCoverageTest holds every Forge decision method to one of the three,
 * so a Forge upgrade can't hand a decision to the AI unnoticed.
 *
 * Spells and abilities are played through Forge's controller-neutral {@link PlaySpellAbility} rather than
 * the AI's own path, because the AI's path picks targets, modes and costs inside its planning instead of
 * asking the controller.
 *
 * Replay mode (an allow-list, plan 3b) gives both players this controller on one Chooser, to rebuild a
 * recorded turn. A player is offered only the plays its list still holds, and its priority is a node in
 * every step where it gets it, not only in the steps Decision 4 keeps. A puzzle's phase rules say where the
 * expert's choices are interesting; in a replay, the record says what happened, and a recorded instant can
 * have been cast in any step. The list bounds the branching instead: once it is used up, pass is the only
 * option, which is no node.
 */
public class EnumeratingController extends RefusingController {
    /** Decisions that choose nothing for either player: notifications, UI pacing, and pre-game setup. */
    public static final Set<String> PASSTHROUGH = Set.of(
            "reveal", "notifyOfValue", "autoPassCancel", "awaitNextInput", "cancelAwaitNextInput",
            "revealAnte", "revealAISkipCards", "revealUnsupported",
            "sideboard", "chooseCardsYouWonToAddToDeck", "complainCardsCantPlayWell",
            "mulliganKeepHand", "tuckCardsViaMulligan", "chooseSaToActivateFromOpeningHand",
            "chooseStartingPlayer", "chooseStartingHand",
            // Bookkeeping, not choices.
            "isAI", "resetAtEndOfTurn",
            // The AI keeps the printed order; the order costs are paid in doesn't change the resulting position.
            "orderCosts");

    /** Decision 4: with the main phases and the end step, the steps where the expert's priority is a node. */
    private static final Set<PhaseType> COMBAT_STEPS = Set.of(
            PhaseType.COMBAT_DECLARE_ATTACKERS, PhaseType.COMBAT_DECLARE_BLOCKERS, PhaseType.COMBAT_FIRST_STRIKE_DAMAGE);

    private final Chooser chooser;

    /** In replay mode not always the player decided for; labels and who() name players relative to it. */
    private final Player expert;

    private final Labels labels;

    /** Replay mode's allow-list, a multiset of play names (one copy used per play); null in 3a mode. */
    private final List<String> allow;

    /** Unseen cards (Wastes placeholders) are never a recorded play, whatever the list holds. */
    private final Set<Integer> hidden;

    /**
     * Replay mode's {@code no_mana} for this player: the run's roots were merged over which of their lands are
     * tapped (View.mergeKey), so a payment by them could draw on mana that only some merged histories have.
     */
    private final boolean noMana;

    /** Set while a chosen payment activates a filter: the colors its own mana cost is to be paid with. */
    private List<Byte> filterPayment;

    /**
     * Non-null only while HeldUp prices one play: the cards convoke and improvise tap for it, and the sign to
     * delve what the graveyard has. A real game never sets it, so graph runs and pins still refuse these
     * decisions (RefusingController).
     */
    Set<Card> pricing;

    /** The run's step recorder, if one was asked for: state-based actions have run by each priority, so its pending damage and deaths are due. */
    TurnRunner.StepLog steps;

    /** The request's {@code choice_overrides} (Main.choiceOverrides); set by TurnRunner like {@code steps}. */
    Map<String, String> choices = Map.of();

    public EnumeratingController(Game game, Player expert, Chooser chooser) {
        this(game, expert, expert, chooser, null, Set.of(), false);
    }

    /** The expert alone, with the position's hidden cards known (they have no identity). */
    public EnumeratingController(Games.Loaded l, Chooser chooser) {
        this(l.game(), l.expert(), l.expert(), chooser, null, l.hiddenIds(), false);
    }

    /** Replay mode: decides for {@code self}, offering only the plays {@code allow} still holds. */
    public EnumeratingController(Games.Loaded l, Player self, Chooser chooser, List<String> allow, boolean noMana) {
        this(l.game(), self, l.expert(), chooser, new ArrayList<>(allow), l.hiddenIds(), noMana);
    }

    private EnumeratingController(Game game, Player self, Player expert, Chooser chooser, List<String> allow,
                                  Set<Integer> hidden, boolean noMana) {
        super(game, self, self.getController().getLobbyPlayer());
        this.chooser = chooser;
        this.expert = expert;
        this.labels = new Labels(game, expert);
        this.allow = allow;
        this.hidden = hidden;
        this.noMana = noMana;
    }

    private String who() {
        return player == expert ? "expert" : "opponent";
    }

    // ---- choice plumbing ----

    /** Builds a Choice from {@code values}, drops options whose ID-free label repeats (Decision 5), asks the Chooser. */
    private <T> T pick(String kind, List<T> values, Function<T, JsonObject> label) {
        List<Choice.Option> options = new ArrayList<>();
        List<T> kept = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (T v : values) {
            JsonObject l = label.apply(v);
            if (seen.add(labels.idFree(l, !kind.equals("order")).toString())) {
                options.add(new Choice.Option(l));
                kept.add(v);
            }
        }
        return kept.get(chooser.choose(new Choice(kind, who(), options)));
    }

    /** With nothing legal to pick (an empty list, a minimum above its size), nothing is picked, as Forge's AI does. */
    private <T extends GameObject> List<T> pickSubset(String kind, List<T> items, int min, int max) {
        List<List<T>> options = subsets(items, min, max);
        return options.isEmpty() ? new ArrayList<>() : pick(kind, options, s -> label("cards", labels.entities(s)));
    }

    // ---- branching ----

    @Override
    public List<SpellAbility> chooseSpellAbilityToPlay() {
        if (steps != null) steps.flush(false);
        Game game = getGame();
        boolean own = false;
        for (SpellAbilityStackInstance si : game.getStack()) own |= si.getActivatingPlayer() == player;
        PhaseType phase = game.getPhaseHandler().getPhase();
        // Forge gives priority in the declare-attackers step even when nobody attacked; with no attack it
        // reaches nothing the main phases don't, so only a real combat keeps its steps.
        boolean attack = game.getCombat() != null && !game.getCombat().getAttackers().isEmpty();
        boolean kept = allow != null || phase.isMain() || phase == PhaseType.END_OF_TURN || (attack && COMBAT_STEPS.contains(phase));
        if (own || !kept || (allow != null && allow.isEmpty())) return null;
        List<SpellAbility> playable = new ArrayList<>();
        Map<SpellAbility, String> texts = new HashMap<>();
        for (Card c : ComputerUtilAbility.getAvailableCards(game, player)) {
            if (allow != null && hidden.contains(c.getId())) continue;
            List<SpellAbility> abilities = c.getAllPossibleAbilities(player, true);
            List<String> text = abilityTexts(abilities);
            for (int i = 0; i < abilities.size(); i++) {
                SpellAbility sa = abilities.get(i);
                texts.put(sa, text.get(i));
                if (sa.isManaAbility() || (allow != null && !allow.contains(playName(sa)))) continue;
                if (sa.isLandAbility() || affordable(sa) || payableAlternateCost(sa)) playable.add(sa);
            }
        }
        playable.add(null);
        SpellAbility sa = pick("priority", playable, a -> priorityLabel(a, texts.get(a)));
        if (sa == null) return null;
        if (allow != null) allow.remove(playName(sa));
        return new ArrayList<>(List.of(sa));
    }

    /**
     * The name a record gives a play: a cast's face (as the label's {@code face}), a land's face played, or
     * the card an activated ability belongs to.
     */
    static String playName(SpellAbility sa) {
        Card host = sa.getHostCard();
        if (sa.isSpell() || sa.isLandAbility()) return host.getState(sa.getCardStateName()).getName();
        // Forge names a token "<name> Token" where 17Lands, whose names the allow-list holds, logs "<name>"
        // (matching.view_name drops the same suffix): an Empower Jace's abilities were otherwise never offered.
        return host.isToken() ? host.getName().replaceFirst(" Token$", "") : host.getName();
    }

    /**
     * Offered iff it can be paid: the non-mana costs by the rules check ComputerUtilCost.canPayCost ends with
     * (without its AI judgment before it, which declines a planeswalker's last loyalty and other plays it
     * dislikes), and the mana by the same enumeration payManaCost offers, so every play offered has a payment.
     */
    private boolean canPay(SpellAbility sa) {
        return canPay(sa.getPayCosts(), sa, false);
    }

    /**
     * An activated ability's AlternateCost ("{3},{T} or {U},{T}") is a variant getAbilityToPlay prices only
     * once the play starts; judged by its base cost alone, the play would vanish when only the alternative is
     * affordable.
     */
    private boolean payableAlternateCost(SpellAbility sa) {
        return sa.isActivatedAbility() && sa.hasParam("AlternateCost")
                && GameActionUtil.getAdditionalCostSpell(sa).stream().anyMatch(this::affordable);
    }

    /**
     * canPay, or payable for some target. Forge prices a target-conditioned reduction (Magnificent End's "costs
     * {3} less if it targets a tapped creature") only once targets exist, but a player chooses targets before
     * the cost is locked (CR 601.2c-f), so the untargeted price alone would hide a play Arena allows. Used
     * wherever a cost is priced before targets: the priority filter, an alternative cost and an additional one.
     */
    private boolean affordable(SpellAbility sa) {
        return canPay(sa) || targetCanLowerCost(sa) && payableWithATarget(sa);
    }

    /**
     * Whether a target can lower this play's price: a ReduceCost static with a ValidTarget (or a RaiseCost
     * that a target lifts) in the zones CostAdjustment scans, or an ability-level ReduceCost in the chain.
     * A plain RaiseCost with a ValidTarget is left out: untargeted pricing under-charges it, so the play is
     * offered anyway, and the real cast rolls back if the chosen target can't be paid for.
     */
    boolean targetCanLowerCost(SpellAbility sa) {
        boolean targets = false;
        for (SpellAbility s = sa; s != null; s = s.getSubAbility()) {
            if (s.hasParam("ReduceCost")) return true;
            targets |= s.usesTargeting();
        }
        if (!targets) return false;
        CardCollection scanned = new CardCollection(getGame().getCardsIn(List.of(ZoneType.Battlefield, ZoneType.Stack, ZoneType.Command)));
        scanned.add(sa.getHostCard());
        for (Card c : scanned) {
            for (StaticAbility st : c.getStaticAbilities()) {
                if (!st.hasParam("ValidTarget")) continue;
                if (st.checkMode(StaticAbilityMode.ReduceCost) && !st.hasParam("UnlessValidTarget")) return true;
                if (st.checkMode(StaticAbilityMode.RaiseCost) && st.hasParam("UnlessValidTarget")) return true;
            }
        }
        return false;
    }

    /**
     * One candidate at a time in each targeting slot, with chooseTargetsFor's legality (canTarget), stopping at
     * the first that makes the play payable. One is enough: a reduction applies when any target matches and
     * every amount is a constant. Candidates that no full legal target set contains (a spell needing two
     * targets) can over-offer, which is safe: the real cast rolls back and the graph drops the option. Slots
     * that chooseTargetsFor rejects by name (divided, stack) keep the untargeted price. A second reducer
     * that a target brings in throws Unsupported from chooseSingleStaticAbility, rejecting the run by name.
     */
    private boolean payableWithATarget(SpellAbility sa) {
        Cost cost = sa.getPayCosts();
        if (!CostPayment.canPayAdditionalCosts(cost, sa, false, player)) return false;
        Map<String, Boolean> priced = new HashMap<>();
        return withATarget(sa, () -> {
            ManaCostBeingPaid price = ComputerUtilMana.calculateManaCost(cost, sa, player, true, 0, false);
            return priced.computeIfAbsent(price.toString(), k -> !ManaPayments.options(player, price, sa).isEmpty());
        });
    }

    /** True if {@code payable}, asked with each candidate target set in turn, holds for one; HeldUp prices through it too. */
    boolean withATarget(SpellAbility sa, BooleanSupplier payable) {
        for (SpellAbility slot = sa; slot != null; slot = slot.getSubAbility()) {
            if (!slot.usesTargeting() || slot.isDividedAsYouChoose()
                    || slot.getTargetRestrictions().getZone().contains(ZoneType.Stack)) continue;
            // The priority objects are the card's own and go straight into the real cast: leave no target behind.
            try {
                for (GameEntity e : slot.getTargetRestrictions().getAllCandidates(slot)) {
                    slot.resetTargets();
                    if (!slot.canTarget(e)) continue;
                    slot.getTargets().add(e);
                    if (payable.getAsBoolean()) return true;
                }
            } finally {
                slot.resetTargets();
            }
        }
        return false;
    }

    private boolean canPay(Cost cost, SpellAbility sa, boolean effect) {
        return CostPayment.canPayAdditionalCosts(cost, sa, effect, player)
                && !ManaPayments.options(player, ComputerUtilMana.calculateManaCost(cost, sa, player, true, 0, effect), sa).isEmpty();
    }

    /**
     * Decision 6: which sources pay is the expert's choice. The cost is built as PlayerControllerAi does
     * (X and cost adjustments join here). The chosen sources are activated through PlaySpellAbility, as a
     * human's are; a filter's own mana cost comes back to this method and is paid with the planned colors.
     * Anything Forge does differently from the plan (an unmodeled trigger adding mana, a conversion effect)
     * rejects the run rather than leave a different position than the option promised.
     */
    @Override
    public boolean payManaCost(ManaCost toPay, CostPartMana costPartMana, SpellAbility sa, String prompt,
            ManaConversionMatrix matrix, boolean effect) {
        ManaCostBeingPaid cost = ComputerUtilMana.calculateManaCost(new Cost(toPay, effect), sa, player, false, 0, effect);
        if (noMana && !cost.isPaid()) throw new Unsupported("land_profile_payment");
        List<Byte> planned = filterPayment;
        filterPayment = null;
        if (planned != null) {
            if (!ManaPayments.payFromPool(player, cost, sa, planned)) throw new Unsupported("mana_mismatch");
            return true;
        }
        List<ManaPayments.Payment> options = ManaPayments.options(player, cost, sa);
        if (options.isEmpty()) return false;
        List<Choice.Option> offered = new ArrayList<>();
        options.forEach(o -> offered.add(new Choice.Option(ManaPayments.label(o, sa))));
        ManaPayments.Payment pay = options.get(chooser.choose(new Choice("payment", who(), offered)));
        for (int i = 0; i < pay.acts().size(); i++) {
            ManaPayments.Act a = pay.acts().get(i);
            if (a.express() != null) a.ability().getManaPart().setExpressChoice(a.express());
            filterPayment = a.cost().isEmpty() ? null : pay.paidWith().get(i);
            boolean played = play(a.ability());
            if (!played || filterPayment != null) throw new Unsupported("mana_mismatch");
        }
        if (!ManaPayments.payFromPool(player, cost, sa, pay.spend()) || !ManaPayments.pool(player).equals(pay.left())) {
            throw new Unsupported("mana_mismatch");
        }
        CostPayment.handleOfferings(sa, false, true);
        return true;
    }

    private JsonObject priorityLabel(SpellAbility sa, String text) {
        JsonObject o = new JsonObject();
        if (sa == null) {
            o.addProperty("action", "pass");
            return o;
        }
        o.addProperty("action", sa.isLandAbility() ? "play_land" : sa.isSpell() ? "cast" : "activate");
        o.addProperty("card", Labels.castHost(sa));
        // 17Lands names a cast by the face cast (an Adventure's creature or its adventure), and the pipeline
        // matches casts on this.
        if (sa.isSpell()) o.addProperty("face", playName(sa));
        o.addProperty("ability", text);
        return o;
    }

    /**
     * Each ability's text, which tells a card's abilities apart in labels (Decision 5). An ability with no text
     * (suppressed, or scripted without a description) is named by its place in the card's list instead, so two
     * such abilities can't collapse into one option.
     */
    static List<String> abilityTexts(List<SpellAbility> abilities) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < abilities.size(); i++) {
            String t = abilities.get(i).toString();
            out.add(t.isBlank() ? "ability " + i : t);
        }
        return out;
    }

    /** A play Forge rolled back: an Error for the same reason as {@link NeedChoice}. */
    static final class Rollback extends Error {
        Rollback() {
            super("rolled_back", null, false, false);
        }
    }

    /**
     * Forge rolls a play back when its cost can't be paid after all: the base cost was checked before it was
     * offered (canPay), but an optional cost chosen on the way (kicker) or a cost raised by the chosen target
     * is only known here. Such a play is not a legal action, so the run stops and the graph drops the option
     * that led to it; letting Forge carry on would ask for priority again and show the rollback as a move.
     */
    @Override
    public boolean playChosenSpellAbility(SpellAbility sa) {
        if (!play(sa)) throw new Rollback();
        return true;
    }

    /** Set while this controller plays through PlaySpellAbility.playSpellAbility; see getAbilityToPlay. */
    private boolean casting;

    private boolean play(SpellAbility sa) {
        boolean outer = casting;
        casting = true;
        try {
            return PlaySpellAbility.playSpellAbility(this, player, sa);
        } finally {
            casting = outer;
        }
    }

    @Override
    public boolean chooseTargetsFor(SpellAbility sa) {
        TargetRestrictions tgt = sa.getTargetRestrictions();
        if (sa.isDividedAsYouChoose()) throw new Unsupported("divided_targets");
        boolean stack = tgt.getZone().contains(ZoneType.Stack);
        if (stack && tgt.getZone().size() > 1) throw new Unsupported("stack_targets");
        Card host = sa.getHostCard();
        List<GameObject> candidates = stack ? stackSpells(sa) : new ArrayList<>(tgt.getAllCandidates(sa));
        List<List<GameObject>> legal = new ArrayList<>();
        for (List<GameObject> combo : subsets(candidates, tgt.getMinTargets(host, sa), tgt.getMaxTargets(host, sa))) {
            if (assign(sa, combo)) legal.add(combo);
        }
        sa.resetTargets();
        if (legal.isEmpty()) return false;
        assign(sa, pick("targets", legal, combo -> label("targets", labels.entities(combo))));
        return true;
    }

    /**
     * What a targeting slot restricted to the stack may pick. Forge targets a spell as its SpellAbility, not as
     * the card (TargetSelection.chooseCardFromStack), and checks it with canTargetSpellAbility; a triggered or
     * activated ability fails that check for a spell-only slot, as in Forge.
     */
    private List<GameObject> stackSpells(SpellAbility sa) {
        List<GameObject> out = new ArrayList<>();
        for (SpellAbilityStackInstance si : getGame().getStack()) {
            if (sa.canTargetSpellAbility(si.getSpellAbility())) out.add(si.getSpellAbility());
        }
        return out;
    }

    /** Adds targets one at a time, as a player would, so per-target restrictions see the earlier picks. */
    private static boolean assign(SpellAbility sa, List<GameObject> combo) {
        sa.resetTargets();
        for (GameObject e : combo) {
            if (!(e instanceof SpellAbility s ? sa.canTargetSpellAbility(s) : sa.canTarget(e))) return false;
            sa.getTargets().add(e);
        }
        return sa.isTargetNumberValid();
    }

    @Override
    public List<AbilitySub> chooseModeForAbility(SpellAbility sa, List<AbilitySub> possible, int min, int num, boolean allowRepeat) {
        if (allowRepeat) throw new Unsupported("repeated_modes");
        return pick("modes", subsets(possible, min, num), s -> {
            JsonArray a = new JsonArray();
            s.forEach(m -> a.add(m.toString()));
            return label("modes", a);
        });
    }

    @Override
    public <T extends GameEntity> T chooseSingleEntityForEffect(FCollectionView<T> optionList, DelayedReveal delayedReveal,
            SpellAbility sa, String title, boolean isOptional, Player relatedPlayer, Map<String, Object> params) {
        List<T> one = pickSubset("cards", new ArrayList<>(optionList), isOptional ? 0 : 1, 1);
        return one.isEmpty() ? null : one.get(0);
    }

    @Override
    public <T extends GameEntity> List<T> chooseEntitiesForEffect(FCollectionView<T> optionList, int min, int max,
            DelayedReveal delayedReveal, SpellAbility sa, String title, Player relatedPlayer, Map<String, Object> params) {
        return pickSubset("cards", new ArrayList<>(optionList), min, max);
    }

    @Override
    public CardCollectionView chooseCardsForEffect(CardCollectionView sourceList, SpellAbility sa, String title,
            int min, int max, boolean isOptional, Map<String, Object> params) {
        return new CardCollection(pickSubset("cards", new ArrayList<>(sourceList), isOptional ? 0 : min, max));
    }

    @Override
    public Card chooseSingleCardForZoneChange(ZoneType destination, List<ZoneType> origin, SpellAbility sa,
            CardCollection fetchList, DelayedReveal delayedReveal, String selectPrompt, boolean isOptional, Player decider) {
        List<Card> one = pickSubset("cards", searchable(fetchList), isOptional ? 0 : 1, 1);
        return one.isEmpty() ? null : one.get(0);
    }

    @Override
    public List<Card> chooseCardsForZoneChange(ZoneType destination, List<ZoneType> origin, SpellAbility sa,
            CardCollection fetchList, int min, int max, DelayedReveal delayedReveal, String selectPrompt, Player decider) {
        return pickSubset("cards", searchable(fetchList), min, max);
    }

    /**
     * Replay mode: a search never finds a hidden library card. The opponent's unseen library is Wastes
     * placeholders, a basic land any basic-land search would take, leaving a nameless permanent. Python names
     * the card the record shows arriving at the library bottom (carry._reveal), so the search finds that one;
     * where nothing named it, no option matches the record and the game drops. Only library cards: a hidden
     * hand card is a real unknown card, which an effect may still move (a discard, a put-back).
     */
    private List<Card> searchable(CardCollection fetchList) {
        List<Card> out = new ArrayList<>(fetchList);
        if (allow != null) out.removeIf(c -> hidden.contains(c.getId()) && c.isInZone(ZoneType.Library));
        return out;
    }

    private boolean yesNo() {
        return pick("confirm", List.of(true, false), b -> label("yes", new JsonPrimitive(b)));
    }

    @Override
    public boolean confirmAction(SpellAbility sa, PlayerActionConfirmMode mode, String message, List<String> options,
            Card cardToShow, Map<String, Object> params) {
        // "Cancel the search?" (ChangeZoneEffect asks it when a search picks nothing) is answered yes, never a
        // node. Yes ends the search with the cards picked so far; no only re-asks the identical search, whose
        // outcomes this ask already covers, so branching on it is an endless cycle of same-view decisions that
        // no memo can cut safely: the graph merges only settled kinds, and turn_replay.replay_turn's memo leaves
        // resolutions alone. In the graph that cycle made every basic landcycler's turn too_large.
        if (mode == PlayerActionConfirmMode.ChangeZoneGeneral && isCancelSearch(message)) {
            return true;
        }
        return yesNo();
    }

    /** By the prompt's localization key, whose one argument is a count, so neither language nor count matters. */
    private static boolean isCancelSearch(String message) {
        String[] parts = Localizer.getInstance().getMessage("lblCancelSearchUpToSelectNumCards", "\u0000").split("\u0000", -1);
        return parts.length == 2 && Pattern.compile(Pattern.quote(parts[0]) + "\\d+" + Pattern.quote(parts[1])).matcher(message).matches();
    }

    @Override
    public boolean confirmTrigger(WrappedAbility sa) {
        return yesNo();
    }

    @Override
    public boolean chooseBinary(SpellAbility sa, String question, BinaryChoiceType kindOfChoice, Boolean defaultChoice) {
        return yesNo();
    }

    @Override
    public boolean chooseBinary(SpellAbility sa, String question, BinaryChoiceType kindOfChoice, Map<String, Object> params) {
        return yesNo();
    }

    /** {@code x} marks an announced X in the label, so the pipeline can tell a second X that fits the record (lines.py). */
    private int number(List<Integer> values, boolean x) {
        return pick("number", values, n -> {
            JsonObject l = label("n", new JsonPrimitive(n));
            if (x) l.addProperty("x", true);
            return l;
        });
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, int min, int max) {
        return number(numbers(min, max, "chooseNumber"), false);
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, int min, int max, Map<String, Object> params) {
        return number(numbers(min, max, "chooseNumber"), false);
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, List<Integer> values, Player relatedPlayer) {
        return number(values, false);
    }

    /**
     * X and similar announcements. A mana X is bounded by the most the payer's sources can pay (HeldUp's X loop), so
     * X=0 and the affordable values are the options; any other announcement, or a bound still 20 or more wide,
     * rejects as before. Which lands pay is unknown under a land profile, so what X is affordable is too.
     */
    @Override
    public Integer announceRequirements(SpellAbility ability, int min, int max, String announce) {
        if (announce.equals("X") && ability.costHasManaX()) {
            if (noMana) throw new Unsupported("land_profile_payment");
            int top = min;
            while (top < max && top - min < 20 && ManaPayments.payable(player,
                    ComputerUtilMana.calculateManaCost(ability.getPayCosts(), ability, player, true, top + 1, false), ability, Set.of())) {
                top++;
            }
            max = top;
        }
        return number(numbers(min, max, "announce_" + announce), announce.equals("X"));
    }

    @Override
    public List<OptionalCostValue> chooseOptionalCosts(SpellAbility chosen, List<OptionalCostValue> optionalCostValues) {
        return pick("modes", subsets(optionalCostValues, 0, optionalCostValues.size()), s -> {
            JsonArray a = new JsonArray();
            s.forEach(v -> a.add(v.toString()));
            return label("modes", a);
        });
    }

    @Override
    public ImmutablePair<CardCollection, CardCollection> arrangeForScry(CardCollection topN) {
        return arrange(topN, "bottom");
    }

    @Override
    public ImmutablePair<CardCollection, CardCollection> arrangeForSurveil(CardCollection topN) {
        return arrange(topN, "graveyard");
    }

    /**
     * Every split of the looked-at cards into those kept on top (listed top first, as Forge applies them) and
     * the rest. Bottom-of-library order is part of the position; graveyard order is not (View sorts it).
     */
    private ImmutablePair<CardCollection, CardCollection> arrange(CardCollection topN, String rest) {
        // From 7 cards, the orders of keeping all on top alone (7! = 5040) pass MAX_OPTIONS; refuse before building them.
        if (topN.size() > 6) throw new Unsupported("too_many_options");
        List<ImmutablePair<CardCollection, CardCollection>> splits = new ArrayList<>();
        for (List<Card> away : subsets(new ArrayList<>(topN), 0, topN.size())) {
            List<Card> kept = new ArrayList<>(topN);
            kept.removeAll(away);
            for (List<Card> top : permutations(kept)) {
                for (List<Card> bottom : rest.equals("bottom") ? permutations(away) : List.of(away)) {
                    splits.add(ImmutablePair.of(new CardCollection(top), new CardCollection(bottom)));
                }
            }
        }
        if (splits.size() > MAX_OPTIONS) throw new Unsupported("too_many_options");
        return pick("order", splits, s -> {
            JsonObject o = label("top", labels.entities(s.getLeft()));
            o.add(rest, labels.entities(s.getRight()));
            return o;
        });
    }

    @Override
    public CardCollection chooseCardsToDiscardFrom(Player playerDiscard, SpellAbility sa, CardCollection validCards,
            int min, int max, CardCollectionView visibleToChooser) {
        return new CardCollection(pickSubset("discard", new ArrayList<>(validCards), min, max));
    }

    @Override
    public CardCollectionView chooseCardsToDiscardToMaximumHandSize(int numDiscard) {
        List<Card> hand = new ArrayList<>(player.getCardsIn(ZoneType.Hand));
        return new CardCollection(pickSubset("discard", hand, numDiscard, numDiscard));
    }

    @Override
    public CardCollectionView choosePermanentsToSacrifice(SpellAbility sa, int min, int max, CardCollectionView validTargets, String message) {
        return new CardCollection(pickSubset("cards", new ArrayList<>(validTargets), min, max));
    }

    @Override
    public CardCollectionView choosePermanentsToDestroy(SpellAbility sa, int min, int max, CardCollectionView validTargets, String message) {
        return new CardCollection(pickSubset("cards", new ArrayList<>(validTargets), min, max));
    }

    /** Usually a single option (a Saga's lore counter), which the Chooser takes without a node. */
    @Override
    public CounterType chooseCounterType(List<CounterType> options, SpellAbility sa, String prompt, Map<String, Object> params) {
        return pick("counter", options, ct -> label("counter", new JsonPrimitive(ct.getName())));
    }

    /**
     * Every set of attackers Forge's own validation accepts, so creatures that must attack are in every one.
     * That is {@code CombatUtil.validateAttackers}, read off {@code AttackConstraints} without declaring each
     * set: declaring a set means an {@code addAttacker} per creature, each refreshing the whole GameView, plus a
     * fresh {@code getLegalAttackers}, so the cost per set grows with the board. With one defender they all attack
     * it. A planeswalker defender (an Empower token) adds a choice per attacker, in graph mode too: the pipeline
     * keeps the defender maps that fit the record, and the site's picker reads {@code at}. A battle defender is
     * enumerated in replay mode only: graph mode refuses it, as nothing yet models what its attackers prove.
     * The combat is cleared before asking, so a stop here shows no attackers.
     */
    @Override
    public void declareAttackers(Player attacker, Combat combat) {
        List<GameEntity> defenders = new ArrayList<>(combat.getDefenders());
        if (allow == null && defenders.stream().anyMatch(d -> d instanceof Card c && !c.isPlaneswalker())) throw new Unsupported("attack_target");
        List<List<Map.Entry<Card, GameEntity>>> legal = new ArrayList<>();
        AttackConstraints k = combat.getAttackConstraints();
        int best = k.getLegalAttackers().getRight();
        for (Map<Card, GameEntity> attack : attacks(defenders)) {
            int v = k.countViolations(attack);
            if (v != -1 && v <= best) legal.add(new ArrayList<>(attack.entrySet()));
        }
        combat.clearAttackers();
        pick("attackers", legal, s -> {
            JsonObject l = label("attackers", labels.entities(s.stream().map(Map.Entry::getKey).toList()));
            JsonObject at = new JsonObject();
            s.stream().filter(e -> e.getValue() instanceof Card).forEach(e -> at.add(String.valueOf(e.getKey().getId()), labels.entity(e.getValue())));
            if (at.size() > 0) l.add("at", at); // absent at the player, so a board without planeswalkers labels as before
            return l;
        }).forEach(e -> combat.addAttacker(e.getKey(), e.getValue()));
    }

    /** Each way to send attackers at the defenders; a fresh map each, since the constraint check reads the whole map. */
    private List<Map<Card, GameEntity>> attacks(List<GameEntity> defenders) {
        List<Card> mine = new ArrayList<>(player.getCreaturesInPlay());
        List<Map<Card, GameEntity>> out = new ArrayList<>();
        if (defenders.size() == 1) {
            for (List<Card> s : subsets(mine.stream().filter(c -> CombatUtil.canAttack(c, defenders.get(0))).toList(), 0, mine.size())) {
                Map<Card, GameEntity> m = new LinkedHashMap<>();
                s.forEach(c -> m.put(c, defenders.get(0)));
                out.add(m);
            }
            return out;
        }
        // Each attacker stays home or picks one defender: the product is not a subset count, so cap it before building.
        long count = 1;
        List<List<GameEntity>> where = new ArrayList<>();
        for (Card c : mine) {
            List<GameEntity> can = defenders.stream().filter(d -> CombatUtil.canAttack(c, d)).toList();
            where.add(can);
            count *= can.size() + 1;
            if (count > MAX_OPTIONS) throw new Unsupported("too_many_options");
        }
        spread(mine, where, 0, new LinkedHashMap<>(), out);
        return out;
    }

    private static void spread(List<Card> mine, List<List<GameEntity>> where, int i, Map<Card, GameEntity> cur, List<Map<Card, GameEntity>> out) {
        if (i == mine.size()) {
            out.add(new LinkedHashMap<>(cur));
            return;
        }
        spread(mine, where, i + 1, cur, out);
        for (GameEntity d : where.get(i)) {
            cur.put(mine.get(i), d);
            spread(mine, where, i + 1, cur, out);
            cur.remove(mine.get(i));
        }
    }

    /**
     * Every legal block, labelled as the blocks command lists them. The expert never defends in a puzzle turn,
     * but a replayed turn of the opponent's records the expert's blocks, so they are a choice like any other.
     */
    @Override
    public void declareBlockers(Player defender, Combat combat) {
        Game g = getGame();
        var blocks = pick("blocks", wtp.helper.Combat.legalBlocks(g, defender), wtp.helper.Combat::label);
        wtp.helper.Combat.apply(wtp.helper.Combat.label(blocks), g, defender);
    }

    /**
     * Forge 2.0.15 plays without damage assignment order unless its rules say otherwise (overrideOrder true),
     * as the current rules do: the damage may be divided among the blockers in any way, and a trampler's
     * excess reaches the player only once each blocker has lethal damage. These are the limits Forge's own
     * damage dialog enforces (VAssignCombatDamage, lethal as its getDamageToKill counts it). The legacy
     * ordered rules aren't enumerated.
     */
    @Override
    public Map<Card, Integer> assignCombatDamage(Card attacker, CardCollectionView blockers, CardCollectionView remaining,
            int damageDealt, GameEntity defender, boolean overrideOrder) {
        if (!overrideOrder) throw new Unsupported("damage_order");
        // Forge skips attackers at power 0 or less but not blockers, so a blocker at -3 asks to assign -3.
        if (damageDealt <= 0) return new HashMap<>();
        boolean trample = attacker.hasKeyword(Keyword.TRAMPLE) && defender != null;
        List<Card> bs = new ArrayList<>(blockers);
        List<int[]> splits = wtp.helper.Combat.damageSplits(bs, damageDealt, attacker.hasKeyword(Keyword.DEATHTOUCH), trample);
        int[] split = pick("damage", splits, s -> {
            JsonObject a = new JsonObject();
            for (int i = 0; i < bs.size(); i++) a.addProperty(String.valueOf(bs.get(i).getId()), s[i]);
            if (trample) a.addProperty(labels.entity(defender).getAsString(), damageDealt - Arrays.stream(s).sum());
            return label("assign", a);
        });
        Map<Card, Integer> out = new HashMap<>();
        int rest = damageDealt;
        for (int i = 0; i < bs.size(); i++) {
            if (split[i] > 0) out.put(bs.get(i), split[i]);
            rest -= split[i];
        }
        if (rest > 0) out.put(null, rest); // Forge's key for the defender
        return out;
    }

    /** Forge asks only with a non-empty list; the result must stay mutable (Forge adds the enlisters to it). */
    @Override
    public List<Card> exertAttackers(List<Card> attackers) {
        return pickSubset("exert", attackers, 0, attackers.size());
    }

    /**
     * Forge asks before checking that anyone can pay (PhaseHandler "might want to skip if can't be paid"). Paying
     * goes through AiCostDecision.visit(CostEnlist), which picks the tapped creature by its own judgment, so
     * enlist rejects by name instead of being enumerated; with nothing to tap it is no question, as for any
     * unpayable combat cost.
     */
    @Override
    public List<Card> enlistAttackers(List<Card> attackers) {
        if (CostEnlist.getCardsForEnlisting(player).isEmpty()) return new ArrayList<>();
        throw new Unsupported("cost:" + CostEnlist.class.getSimpleName());
    }

    /**
     * An attack or block tax, or a chosen exert cost. Declining removes the attacker or blocker, and
     * so does a cost that can't be paid, without a question. Paying goes through Forge's controller-neutral
     * payment, so mana comes back to payManaCost and a typed sacrifice's permanents to Sacrifices. No other card
     * choice is allowed here: getCostDecisionMaker checks this cost (Forge sets it as the fake ability's cost),
     * so another typed part would reject after the yes anyway.
     */
    @Override
    public boolean payCombatCost(Card card, Cost cost, SpellAbility sa, String prompt) {
        return payable(cost, sa, false) && yesNo() && payChosen(cost, sa, prompt);
    }

    /**
     * "Do X unless a player pays" and "you may pay; if you do": Forge asks every payer in turn
     * (AbilityUtils.handleUnlessCost) and the answer is whether this one paid, whatever UnlessSwitched makes
     * of it. Offered only when payable, so an unpayable cost is no node. Paying goes through the same
     * resolve-time payment as payCombatCost, whose own choices (which mana, which card to behold or reveal)
     * come back to this controller. Parts it would hand to the AI's cost decider reject by name instead.
     * Whether another payer already paid is ignored: paying again is a legal (if pointless) answer.
     */
    @Override
    public boolean payCostToPreventEffect(Cost cost, SpellAbility sa, boolean alreadyPaid, FCollectionView<Player> allPayers) {
        return payable(cost, sa, true) && yesNo() && payChosen(cost, sa, null);
    }

    /**
     * Whether a resolve-time cost is a question at all. A cost that can't be paid has one answer, so its parts
     * don't matter, unless the player has an unseen card where a reveal looks: a placeholder never fits the
     * reveal's type, but the real card may have, so "can't pay" would be a guess.
     */
    private boolean payable(Cost cost, SpellAbility sa, boolean reveal) {
        // Under no_mana, whether this player can pay depends on which of their lands are untapped, which the
        // merged roots disagree on: judged on the kept root, "can't pay" would silently drop a history that
        // could. Refused before canPay, whatever this root can afford. A tap-type part may tap a land too.
        if (noMana && (!ComputerUtilMana.calculateManaCost(cost, sa, player, true, 0, true).isPaid()
                || cost.getCostParts().stream().anyMatch(p -> p instanceof CostTapType))) {
            throw new Unsupported("land_profile_payment");
        }
        for (CostPart part : cost.getCostParts()) {
            if (part instanceof CostReveal r && player.getCardsIn(r.getRevealFrom()).stream().anyMatch(c -> hidden.contains(c.getId()))) {
                throw new Unsupported("cost:hidden");
            }
        }
        if (!canPay(cost, sa, true)) return false;
        String part = unpaidPart(cost, reveal);
        if (part != null) throw new Unsupported("cost:" + part);
        return true;
    }

    /** Set while a payment the player chose to make runs, so its own "pay this part?" asks are already answered. */
    private boolean paying;

    private boolean payChosen(Cost cost, SpellAbility sa, String prompt) {
        paying = true;
        try {
            return PlaySpellAbility.payCostDuringAbilityResolve(this, player, cost, sa, prompt);
        } finally {
            paying = false;
        }
    }

    /**
     * Which cards pay a cost at resolution (the Elf to behold, a card to reveal). Forge asks for exactly
     * {@code amount}; it lists cards in hand and on the battlefield, which the label's zone tells apart.
     */
    @Override
    public CardCollectionView chooseCardsForCost(CardCollectionView optionList, SpellAbility sa, CostPartWithList cpl,
            int amount, boolean isOptional, String prompt) {
        return new CardCollection(pickSubset("cost", new ArrayList<>(optionList), amount, amount));
    }

    @Override
    public CardCollectionView chooseCardsToDelve(int genericAmount, CardCollection grave) {
        if (pricing == null) return super.chooseCardsToDelve(genericAmount, grave);
        CardCollection out = new CardCollection();
        for (Card c : grave) if (out.size() < genericAmount) out.add(c);
        return out;
    }

    /** Forge's own matching of cards to the shards they pay: a coloured shard of the card's colour first, else generic. */
    @Override
    public Map<Card, ManaCostShard> chooseCardsForConvokeOrImprovise(SpellAbility sa, ManaCost manaCost,
            CardCollectionView untappedCards, boolean artifacts, boolean creatures, Integer maxReduction) {
        if (pricing == null) return super.chooseCardsForConvokeOrImprovise(sa, manaCost, untappedCards, artifacts, creatures, maxReduction);
        return ComputerUtilMana.getConvokeOrImproviseFromList(manaCost, new ArrayList<>(CardLists.filter(untappedCards, pricing::contains)),
                artifacts, creatures);
    }

    /**
     * Forge asks this inside a resolve-time payment the player already chose to make; a part declined there
     * would leave the cost half paid, so yes is the only answer. Outside one it would be a choice of its own.
     */
    @Override
    public boolean confirmPayment(CostPart costPart, String string, SpellAbility sa) {
        if (!paying) throw new Unsupported("confirmPayment");
        return true;
    }

    /** Optional rules such as assigning damage as though unblocked. */
    @Override
    public boolean confirmStaticApplication(Card hostCard, PlayerActionConfirmMode mode, String message, String logic) {
        return yesNo();
    }


    // ---- passed through, but routed so later decisions reach this controller ----

    /**
     * Inside playSpellAbility, several abilities are one play's alternative costs
     * (PlaySpellAbility.chooseOptionalAdditionalCosts via GameActionUtil.getAdditionalCostSpell): a spell's
     * "sacrifice an artifact or creature or pay {4}", or an activated ability's AlternateCost. Which to pay is
     * the player's choice. Forge lists them by canPlay alone, and priority checked only the base cost, so only
     * the payable ones are options; with none, null fails the play, which playChosenSpellAbility rolls back.
     * An effect's cast (PlayEffect, Discover, ChangeZone) asks with every face and alternative cast of the card
     * and replaces the cost only after the answer, so canPay can't judge its options: not enumerated yet.
     */
    @Override
    public SpellAbility getAbilityToPlay(Card hostCard, List<SpellAbility> abilities, ITriggerEvent triggerEvent) {
        // Forge has already dropped a behold variant it saw no card for, so the keyword is read, not the list.
        for (KeywordInterface k : hostCard.getKeywords()) {
            if (!k.getOriginal().startsWith("AlternateAdditionalCost")) continue;
            for (String part : k.getOriginal().split(":", 2)[1].split(":")) {
                new Cost(part, false).getCostParts().forEach(p -> refuseHiddenBehold(player, p));
            }
        }
        if (abilities.size() <= 1) return abilities.isEmpty() ? null : abilities.get(0);
        if (!casting) throw new Unsupported("getAbilityToPlay");
        List<SpellAbility> payable = new ArrayList<>(abilities);
        payable.removeIf(sa -> !affordable(sa));
        return payable.isEmpty() ? null : pick("alt_cost", payable, sa -> {
            JsonObject o = label("face", new JsonPrimitive(playName(sa)));
            o.addProperty("cost", sa.getPayCosts().toSimpleString());
            return o;
        });
    }

    /** Forge's own default: an AI profile may stack the library on a shuffle, which no real shuffle does. */
    @Override
    public CardCollectionView cheatShuffle(CardCollectionView list) {
        return list;
    }


    @Override
    public void playSpellAbilityNoStack(SpellAbility effectSA, boolean mayChoseNewTargets) {
        PlaySpellAbility.playSpellAbilityNoStack(this, player, effectSA, !mayChoseNewTargets);
    }

    @Override
    public boolean playTrigger(Card host, WrappedAbility wrapperAbility, boolean isMandatory) {
        return PlaySpellAbility.playSpellAbilityNoStack(this, player, wrapperAbility, false);
    }

    @Override
    public boolean playSaFromPlayEffect(SpellAbility tgtSA) {
        return play(tgtSA);
    }

    /**
     * Ordering several simultaneous triggers is a real choice: the last one put on the stack resolves first, and
     * that can change the result. Identical triggers (two landfall creatures of one kind) collapse through the
     * ID-free dedup in {@link #pick}, so they add no choice.
     */
    @Override
    public List<SpellAbility> orderSimultaneousSa(List<SpellAbility> activePlayerSAs) {
        if (activePlayerSAs.size() < 2) return activePlayerSAs;
        // 7! = 5040 orders pass MAX_OPTIONS; refuse before building them, as arrange does.
        if (activePlayerSAs.size() > 6) throw new Unsupported("too_many_options");
        return pick("trigger_order", permutations(activePlayerSAs), p -> {
            JsonArray a = new JsonArray();
            p.forEach(sa -> {
                JsonObject o = new JsonObject();
                o.addProperty("card", sa.getHostCard().getId());
                o.addProperty("text", sa.toString());
                a.add(o);
            });
            return label("order", a);
        });
    }

    @Override
    public void orderAndPlaySimultaneousSa(List<SpellAbility> activePlayerSAs) {
        for (SpellAbility sa : orderSimultaneousSa(activePlayerSAs)) {
            if (sa.isCopied()) throw new Unsupported("copy");
            if (sa.isTrigger()) {
                play(sa);
            } else {
                getGame().getStack().add(sa);
            }
        }
    }

    /** Order into a multiset zone can't change the position; into a library it can, and isn't enumerated yet. */
    @Override
    public CardCollectionView orderMoveToZoneList(CardCollectionView cards, ZoneType destinationZone, SpellAbility source) {
        boolean unordered = Set.of(ZoneType.Graveyard, ZoneType.Exile, ZoneType.Hand, ZoneType.Battlefield).contains(destinationZone);
        if (cards.size() > 1 && !unordered) throw new Unsupported("orderMoveToZoneList");
        return cards;
    }

    /**
     * The AI's cost decider picks which permanents to sacrifice, cards to discard, and so on by its own
     * judgment. Only costs with nothing to pick are allowed through, and typed sacrifices, which Sacrifices
     * enumerates; mana goes to payManaCost. The check runs
     * on the cost as CostPayment.payCost will adjust it, because raise-cost effects (Drought's "sacrifice a
     * Swamp") join only there. adjust works on a copy, so calling it here changes nothing.
     */
    @Override
    public CostDecisionMakerBase getCostDecisionMaker(Player payer, SpellAbility ability, boolean effect, String prompt) {
        Cost cost = CostAdjustment.adjust(ability.getPayCosts(), ability, effect);
        if (cost != null) {
            for (CostPart part : cost.getCostParts()) {
                boolean cast = !effect && (part instanceof CostDiscard d && typedDiscard(d) || typedBehold(part));
                if (!choiceFree(part) && !cast) throw new Unsupported("cost:" + part.getClass().getSimpleName());
                if (cast) refuseHiddenBehold(payer, part);
            }
        }
        return new Sacrifices(payer, ability, effect);
    }

    /**
     * An unseen card where a behold looks may be one that fits, but neither the payability check nor
     * Sacrifices.named can see it, so a behold-or-pay payer would pass for one who can't behold, unmarked.
     */
    private void refuseHiddenBehold(Player payer, CostPart part) {
        if (part instanceof CostBehold b && payer.getCardsIn(b.getRevealFrom()).stream().anyMatch(c -> hidden.contains(c.getId()))) {
            throw new Unsupported("cost:hidden");
        }
    }

    /** The AI's cost decider, except that which permanents a typed sacrifice takes is the payer's choice. */
    private final class Sacrifices extends AiCostDecision {
        Sacrifices(Player payer, SpellAbility sa, boolean effect) {
            super(payer, sa, effect);
        }

        /** The permanents HumanCostDecision.visit(CostSacrifice) offers. */
        @Override
        public PaymentDecision visit(CostSacrifice cost) {
            if (!typedSacrifice(cost)) return super.visit(cost);
            CardCollectionView valid = CardLists.getValidCards(
                    CardLists.filter(player.getCardsIn(ZoneType.Battlefield), CardPredicates.canBeSacrificedBy(ability, isEffect())),
                    cost.getType().split(";"), player, source, ability);
            int n = cost.getAbilityAmount(ability);
            return valid.size() < n ? null : PaymentDecision.card(pickSubset("cost", new ArrayList<>(valid), n, n));
        }

        /** HumanCostDecision.visit(CostDiscard)'s cards, less the unseen ones, which have no name to offer. */
        @Override
        public PaymentDecision visit(CostDiscard cost) {
            if (!typedDiscard(cost)) return super.visit(cost);
            return named(cost, player.canDiscardBy(ability, isEffect()) ? player.getCardsIn(ZoneType.Hand) : CardCollection.EMPTY);
        }

        /** HumanCostDecision.visit(CostBehold)'s cards: a hand or battlefield card of the type. */
        @Override
        public PaymentDecision visit(CostBehold cost) {
            return typedBehold(cost) ? named(cost, player.getCardsIn(cost.getRevealFrom())) : super.visit(cost);
        }

        private PaymentDecision named(CostPartWithList cost, CardCollectionView from) {
            List<Card> valid = new ArrayList<>(CardLists.getValidCards(from, cost.getType().split(";"), player, source, ability));
            valid.removeIf(c -> hidden.contains(c.getId()));
            int n = cost.getAbilityAmount(ability);
            return valid.size() < n ? null : PaymentDecision.card(pickSubset("cost", valid, n, n));
        }
    }

    /**
     * Room of Refuge's "as it enters, choose a color" arrives here, as a replacement hosted by the entering card;
     * any other color choice (a spell's, a trigger's) is not enumerated and refuses in the base class. A
     * {@code choice_overrides} color narrows the options, which is how the pipeline pins the color a card's later
     * play shows. Mana payment's {@code chooseColor} is separate and untouched.
     */
    @Override
    public ColorSet chooseColors(String message, SpellAbility sa, int min, int max, ColorSet options) {
        ReplacementEffect re = sa.getReplacementEffect();
        if (min != 1 || max != 1 || re == null || re.getMode() != ReplacementType.Moved
                || !"Battlefield".equals(re.getParam("Destination")) || re.getHostCard() != sa.getHostCard()) {
            return super.chooseColors(message, sa, min, max, options);
        }
        List<MagicColor.Color> offered = options.stream().toList();
        String only = choices.get("color");
        if (only != null) {
            offered = offered.stream().filter(c -> c.getName().equalsIgnoreCase(only)).toList();
            if (offered.isEmpty()) throw new Unsupported("color_override");
        }
        return ColorSet.fromNames(pick("color", offered, c -> label("color", new JsonPrimitive(StringUtils.capitalize(c.getName())))).getName());
    }

    /** Which creature types are distinct options, and when the one standing for unshown types rejects: CreatureTypes. */
    @Override
    public String chooseSomeType(String kindOfType, SpellAbility sa, Collection<String> validTypes, boolean isOptional) {
        if (isOptional) throw new Unsupported("chooseSomeType");
        List<String> types = new ArrayList<>(new TreeSet<>(validTypes));
        if (!kindOfType.equals("Creature")) {
            if (types.size() > 20) throw new Unsupported("chooseSomeType");
            return pick("type", types, t -> label("type", new JsonPrimitive(t)));
        }
        CreatureTypes.Options o = CreatureTypes.options(getGame(), hidden, types);
        String chosen = pick("type", o.types(), t -> label("type", new JsonPrimitive(t)));
        if (chosen.equals(o.absent()) && CreatureTypes.lasting(sa)) throw new Unsupported("chooseSomeType:absent");
        return chosen;
    }
}
