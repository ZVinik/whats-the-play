// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.collect.ListMultimap;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import forge.ai.AiCostDecision;
import forge.ai.ComputerUtilAbility;
import forge.ai.ComputerUtilMana;
import forge.ai.PlayerControllerAi;
import forge.card.CardType;
import forge.card.ColorSet;
import forge.card.ICardFace;
import forge.card.mana.ManaCost;
import forge.card.mana.ManaCostShard;
import forge.game.Game;
import forge.game.CardTraitBase;
import forge.game.GameActionUtil;
import forge.game.GameEntity;
import forge.game.GameObject;
import forge.game.PlanarDice;
import forge.game.ability.ApiType;
import forge.game.ability.effects.RollDiceEffect;
import forge.game.card.Card;
import forge.game.card.CardCollection;
import forge.game.card.CardCollectionView;
import forge.game.card.CardLists;
import forge.game.card.CardPredicates;
import forge.game.card.CardState;
import forge.game.card.CounterType;
import forge.game.combat.Combat;
import forge.game.combat.CombatUtil;
import forge.game.cost.Cost;
import forge.game.cost.CostAdjustment;
import forge.game.cost.CostBehold;
import forge.game.cost.CostBeholdExile;
import forge.game.cost.CostDecisionMakerBase;
import forge.game.cost.CostEnlist;
import forge.game.cost.CostExert;
import forge.game.cost.CostPart;
import forge.game.cost.CostPartMana;
import forge.game.cost.CostPartWithList;
import forge.game.cost.CostPayEnergy;
import forge.game.cost.CostPayLife;
import forge.game.cost.CostPayment;
import forge.game.cost.CostPutCounter;
import forge.game.cost.CostRemoveCounter;
import forge.game.cost.CostReveal;
import forge.game.cost.CostSacrifice;
import forge.game.cost.CostTap;
import forge.game.cost.CostTapType;
import forge.game.cost.CostUntap;
import forge.game.cost.PaymentDecision;
import forge.game.keyword.Keyword;
import forge.game.keyword.KeywordInterface;
import forge.game.mana.Mana;
import forge.game.mana.ManaCostBeingPaid;
import forge.game.mana.ManaConversionMatrix;
import forge.game.phase.PhaseType;
import forge.game.player.DelayedReveal;
import forge.game.player.Player;
import forge.game.player.PlayerActionConfirmMode;
import forge.game.player.PlaySpellAbility;
import forge.game.replacement.ReplacementEffect;
import forge.game.spellability.AbilitySub;
import forge.game.spellability.OptionalCostValue;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityStackInstance;
import forge.game.spellability.TargetChoices;
import forge.game.spellability.TargetRestrictions;
import forge.game.staticability.StaticAbility;
import forge.game.trigger.Trigger;
import forge.game.trigger.WrappedAbility;
import forge.game.zone.ZoneType;
import forge.util.ITriggerEvent;
import forge.util.Localizer;
import forge.util.collect.FCollectionView;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import org.apache.commons.lang3.tuple.ImmutablePair;
import org.apache.commons.lang3.tuple.Pair;

/**
 * A player's controller: the expert's in a puzzle, both players' in replay mode. Every decision Forge asks of
 * its player is either branching (turned into a
 * {@link Choice} and answered by the {@link Chooser}), passed through because it chooses nothing that
 * changes the game, or {@link Unsupported}. ControllerCoverageTest holds every Forge decision method to
 * one of the three, so a Forge upgrade can't hand a decision to the AI unnoticed.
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
public class EnumeratingController extends PlayerControllerAi {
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

    /** Multi-card choices beyond this many options would swamp the graph; they reject rather than truncate. */
    static final int MAX_OPTIONS = 5000;

    /** Label fields whose integers are card IDs; Decision 5 compares labels with those replaced. */
    private static final Set<String> CARD_FIELDS =
            Set.of("card", "targets", "cards", "top", "bottom", "graveyard", "attackers", "assign", "order");

    /** Card lists that are sets, not sequences: {Bears A, Giant} and {Giant, Bears B} are one attack. */
    private static final Set<String> UNORDERED = Set.of("attackers");

    private static final Set<String> PLAYERS = Set.of("expert", "opponent");

    /** Decision 4: with the main phases and the end step, the steps where the expert's priority is a node. */
    private static final Set<PhaseType> COMBAT_STEPS = Set.of(
            PhaseType.COMBAT_DECLARE_ATTACKERS, PhaseType.COMBAT_DECLARE_BLOCKERS, PhaseType.COMBAT_FIRST_STRIKE_DAMAGE);

    private final Chooser chooser;

    /** Whom labels call "expert": players are named absolutely, whichever player this controller decides for. */
    private final Player expert;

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
            if (seen.add(idFree(l, !kind.equals("order")).toString())) {
                options.add(new Choice.Option(l));
                kept.add(v);
            }
        }
        return kept.get(chooser.choose(new Choice(kind, who(), options)));
    }

    /**
     * {@code placed}: whether a library card's place tells two identical cards apart. Taking the top Forest or
     * the third card leaves different libraries; a scry re-places every card it looks at, so there it doesn't.
     */
    private JsonObject idFree(JsonObject label, boolean placed) {
        JsonObject o = new JsonObject();
        label.entrySet().forEach(e -> {
            if (!CARD_FIELDS.contains(e.getKey())) {
                o.add(e.getKey(), e.getValue());
            } else if (e.getValue().isJsonArray()) {
                List<JsonElement> keys = new ArrayList<>();
                e.getValue().getAsJsonArray().forEach(x -> keys.add(cardKey(x, placed)));
                if (UNORDERED.contains(e.getKey())) keys.sort(Comparator.comparing(JsonElement::toString));
                JsonArray a = new JsonArray();
                keys.forEach(a::add);
                o.add(e.getKey(), a);
            } else if (e.getValue().isJsonObject()) {
                // A damage split, card ID (or the defending player) to amount: which of two identical blockers takes what is no difference.
                List<String> parts = new ArrayList<>();
                e.getValue().getAsJsonObject().entrySet().forEach(x -> parts.add(
                        cardKey(PLAYERS.contains(x.getKey()) ? new JsonPrimitive(x.getKey())
                                : new JsonPrimitive(Integer.parseInt(x.getKey())), placed) + "=" + x.getValue()));
                parts.sort(null);
                JsonArray a = new JsonArray();
                parts.forEach(a::add);
                o.add(e.getKey(), a);
            } else {
                o.add(e.getKey(), cardKey(e.getValue(), placed));
            }
        });
        return o;
    }

    /** View.describe has no zone or controller, but the expert's Bears and the opponent's are different targets. */
    private JsonElement cardKey(JsonElement id, boolean placed) {
        if (id.isJsonObject()) {
            // A trigger-order entry: its host card is ID-free, its text stays, so only truly identical triggers collapse.
            JsonObject o = id.getAsJsonObject().deepCopy();
            o.add("card", cardKey(o.get("card"), placed));
            return o;
        }
        if (!id.isJsonPrimitive() || !id.getAsJsonPrimitive().isNumber()) return id;
        Card c = getGame().findById(id.getAsInt());
        JsonObject d = View.describe(c);
        d.addProperty("zone", String.valueOf(c.getZone() == null ? null : c.getZone().getZoneType()));
        d.addProperty("controller", c.getController() == expert ? "expert" : "opponent");
        if (placed && c.isInZone(ZoneType.Library)) d.addProperty("place", c.getZone().getCards().indexOf(c));
        return d;
    }

    private JsonPrimitive entity(GameObject o) {
        if (o instanceof Card c) return new JsonPrimitive(c.getId());
        if (o instanceof Player p) return new JsonPrimitive(p == expert ? "expert" : "opponent");
        throw new Unsupported("entity:" + o.getClass().getSimpleName());
    }

    private <T extends GameObject> JsonArray entities(Collection<T> list) {
        JsonArray a = new JsonArray();
        list.forEach(o -> a.add(entity(o)));
        return a;
    }

    private static JsonObject label(String key, JsonElement value) {
        JsonObject o = new JsonObject();
        o.add(key, value);
        return o;
    }

    /**
     * Every subset of size min..max, smaller first, each in list order. Subsets and permutations are mutable
     * because they go back to Forge, which sorts some in place (CharmEffect.chainAbilities sorts chosen modes).
     */
    static <T> List<List<T>> subsets(List<T> items, int min, int max) {
        max = Math.min(max, items.size());
        long count = 0;
        for (int k = Math.max(min, 0); k <= max; k++) {
            count += binomial(items.size(), k);
            if (count > MAX_OPTIONS) throw new Unsupported("too_many_options");
        }
        List<List<T>> out = new ArrayList<>();
        for (int k = Math.max(min, 0); k <= max; k++) addSubsets(items, k, 0, new ArrayList<>(), out);
        return out;
    }

    private static <T> void addSubsets(List<T> items, int k, int from, List<T> cur, List<List<T>> out) {
        if (cur.size() == k) {
            out.add(new ArrayList<>(cur));
            return;
        }
        for (int i = from; i < items.size(); i++) {
            cur.add(items.get(i));
            addSubsets(items, k, i + 1, cur, out);
            cur.remove(cur.size() - 1);
        }
    }

    /** Saturates just past MAX_OPTIONS, so a huge choice is refused without overflowing. */
    private static long binomial(int n, int k) {
        k = Math.min(k, n - k);
        long r = 1;
        for (int i = 0; i < k && r <= MAX_OPTIONS; i++) r = r * (n - i) / (i + 1);
        return r;
    }

    static <T> List<List<T>> permutations(List<T> items) {
        if (items.size() <= 1) return new ArrayList<>(List.of(new ArrayList<>(items)));
        List<List<T>> out = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            List<T> rest = new ArrayList<>(items);
            T head = rest.remove(i);
            for (List<T> p : permutations(rest)) {
                List<T> l = new ArrayList<>(List.of(head));
                l.addAll(p);
                out.add(l);
            }
        }
        return out;
    }

    private List<Integer> numbers(int min, int max, String what) {
        if ((long) max - min >= 20) throw new Unsupported("number_range:" + what);
        List<Integer> out = new ArrayList<>();
        for (int i = min; i <= max; i++) out.add(i);
        return out;
    }

    /** With nothing legal to pick (an empty list, a minimum above its size), nothing is picked, as Forge's AI does. */
    private <T extends GameObject> List<T> pickSubset(String kind, List<T> items, int min, int max) {
        List<List<T>> options = subsets(items, min, max);
        return options.isEmpty() ? new ArrayList<>() : pick(kind, options, s -> label("cards", entities(s)));
    }

    // ---- branching ----

    @Override
    public List<SpellAbility> chooseSpellAbilityToPlay() {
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
                if (sa.isLandAbility() || canPay(sa) || payableAlternateCost(sa)) playable.add(sa);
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
    private static String playName(SpellAbility sa) {
        Card host = sa.getHostCard();
        return sa.isSpell() || sa.isLandAbility() ? host.getState(sa.getCardStateName()).getName() : host.getName();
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
                && GameActionUtil.getAdditionalCostSpell(sa).stream().anyMatch(this::canPay);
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
        List<Choice.Option> labels = new ArrayList<>();
        options.forEach(o -> labels.add(new Choice.Option(ManaPayments.label(o, sa))));
        ManaPayments.Payment pay = options.get(chooser.choose(new Choice("payment", who(), labels)));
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
        o.addProperty("card", sa.getHostCard().getId());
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
        if (tgt.getZone().contains(ZoneType.Stack)) throw new Unsupported("stack_targets");
        Card host = sa.getHostCard();
        List<GameEntity> candidates = tgt.getAllCandidates(sa);
        List<List<GameEntity>> legal = new ArrayList<>();
        for (List<GameEntity> combo : subsets(candidates, tgt.getMinTargets(host, sa), tgt.getMaxTargets(host, sa))) {
            if (assign(sa, combo)) legal.add(combo);
        }
        sa.resetTargets();
        if (legal.isEmpty()) return false;
        assign(sa, pick("targets", legal, combo -> label("targets", entities(combo))));
        return true;
    }

    /** Adds targets one at a time, as a player would, so per-target restrictions see the earlier picks. */
    private static boolean assign(SpellAbility sa, List<GameEntity> combo) {
        sa.resetTargets();
        for (GameEntity e : combo) {
            if (!sa.canTarget(e)) return false;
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
     * the card the record shows arriving at the library bottom (history._reveal), so the search finds that one;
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
        // Replay mode answers "cancel the search?" (ChangeZoneEffect asks it when a search picks nothing) with
        // yes, never a node. Yes ends the search with the cards picked so far; no only re-asks the identical
        // search, whose outcomes this ask already covers, so branching on it is an endless cycle of same-view
        // decisions that no memo can cut safely (history.replay_turn's memo leaves resolutions alone).
        if (allow != null && mode == PlayerActionConfirmMode.ChangeZoneGeneral && isCancelSearch(message)) {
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

    private int number(List<Integer> values) {
        return pick("number", values, n -> label("n", new JsonPrimitive(n)));
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, int min, int max) {
        return number(numbers(min, max, "chooseNumber"));
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, int min, int max, Map<String, Object> params) {
        return number(numbers(min, max, "chooseNumber"));
    }

    @Override
    public int chooseNumber(SpellAbility sa, String title, List<Integer> values, Player relatedPlayer) {
        return number(values);
    }

    /** X and similar announcements; an unbounded X rejects until payments (Task 5) can bound it by mana. */
    @Override
    public Integer announceRequirements(SpellAbility ability, int min, int max, String announce) {
        return number(numbers(min, max, "announce_" + announce));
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
            JsonObject o = label("top", entities(s.getLeft()));
            o.add(rest, entities(s.getRight()));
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
     * All attack the other player: phase-1 puzzles have no planeswalkers or battles, so where to attack isn't
     * enumerated. The trial sets are cleared before asking, so a stop here shows no attackers.
     */
    @Override
    public void declareAttackers(Player attacker, Combat combat) {
        if (combat.getDefenders().size() != 1) throw new Unsupported("attack_target");
        GameEntity defender = combat.getDefenders().getFirst();
        List<Card> able = new ArrayList<>();
        for (Card c : player.getCreaturesInPlay()) if (CombatUtil.canAttack(c, defender)) able.add(c);
        List<List<Card>> legal = new ArrayList<>();
        for (List<Card> s : subsets(able, 0, able.size())) {
            combat.clearAttackers();
            s.forEach(c -> combat.addAttacker(c, defender));
            if (CombatUtil.validateAttackers(combat)) legal.add(s);
        }
        combat.clearAttackers();
        pick("attackers", legal, s -> label("attackers", entities(s))).forEach(c -> combat.addAttacker(c, defender));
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
        boolean trample = attacker.hasKeyword(Keyword.TRAMPLE) && defender != null;
        List<Card> bs = new ArrayList<>(blockers);
        if (binomial(damageDealt + bs.size(), bs.size()) > MAX_OPTIONS) throw new Unsupported("too_many_options");
        List<int[]> splits = new ArrayList<>();
        addSplits(bs, attacker.hasKeyword(Keyword.DEATHTOUCH), trample, new int[bs.size()], 0, damageDealt, splits);
        int[] split = pick("damage", splits, s -> {
            JsonObject a = new JsonObject();
            for (int i = 0; i < bs.size(); i++) a.addProperty(String.valueOf(bs.get(i).getId()), s[i]);
            if (trample) a.addProperty(entity(defender).getAsString(), damageDealt - Arrays.stream(s).sum());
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
        if (abilities.size() <= 1) return abilities.isEmpty() ? null : abilities.get(0);
        if (!casting) throw new Unsupported("getAbilityToPlay");
        List<SpellAbility> payable = new ArrayList<>(abilities);
        payable.removeIf(sa -> !canPay(sa));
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

    /**
     * Forge asks these for every replacement event and cost reduction, usually with one candidate; the order
     * of several is a real choice that isn't enumerated yet.
     */
    @Override
    public ReplacementEffect chooseSingleReplacementEffect(List<ReplacementEffect> possibleReplacers) {
        if (possibleReplacers.size() > 1) throw new Unsupported("chooseSingleReplacementEffect");
        return possibleReplacers.get(0);
    }

    @Override
    public StaticAbility chooseSingleStaticAbility(List<StaticAbility> possibleStatics) {
        if (possibleStatics.size() > 1) throw new Unsupported("chooseSingleStaticAbility");
        return possibleStatics.get(0);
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
                if (!choiceFree(part)) throw new Unsupported("cost:" + part.getClass().getSimpleName());
            }
        }
        return new Sacrifices(payer, ability, effect);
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
    }

    /** "Sacrifice N <type>", which Sacrifices enumerates; "with different names" and X amounts are other choices. */
    private static boolean typedSacrifice(CostSacrifice s) {
        return !s.payCostFromSource() && !s.getType().equals("OriginalHost") && !s.getType().contains("WithDifferentNames")
                && s.getAmount().matches("\\d+");
    }

    /**
     * The part classes PlaySpellAbility.payCostDuringAbilityResolve pays (its branches at :187-391) that
     * choiceFree can let through; it has no branch for CostTap or CostUntap and throws on them. Exact classes,
     * so a new subclass is refused until its payment is looked at.
     */
    private static final Set<Class<? extends CostPart>> RESOLVE_PAID = Set.of(
            CostPartMana.class, CostPayLife.class, CostPayEnergy.class, CostSacrifice.class, CostPutCounter.class,
            CostRemoveCounter.class, CostExert.class,
            CostReveal.class, CostBehold.class, CostBeholdExile.class);

    /**
     * The first part a resolve-time payment can't pay without leaving a choice to the AI, or null. A reveal's
     * card is a choice that comes back to this controller (chooseCardsForCost), where {@code reveal} allows it.
     */
    static String unpaidPart(Cost cost, boolean reveal) {
        for (CostPart part : cost.getCostParts()) {
            boolean ok = RESOLVE_PAID.contains(part.getClass()) && (choiceFree(part) || reveal && part instanceof CostReveal);
            if (!ok) return part.getClass().getSimpleName();
        }
        return null;
    }

    private static boolean choiceFree(CostPart part) {
        if (part instanceof CostPartMana || part instanceof CostTap || part instanceof CostUntap
                || part instanceof CostPayLife || part instanceof CostPayEnergy) {
            return true;
        }
        // Costs paid with the source itself (sacrifice this, exile this, ...) have nothing to choose; a typed
        // sacrifice's choice comes back to this controller (Sacrifices).
        return "CARDNAME".equals(part.getType()) || "NICKNAME".equals(part.getType())
                || part instanceof CostSacrifice s && typedSacrifice(s);
    }

    // ---- unsupported: each would let the AI decide for the expert ----

    /**
     * Forge often asks with a single candidate (a Saga's lore counter, one replacement effect), which is no
     * choice; several are a choice not enumerated yet.
     */
    private static <T> T only(Collection<T> options, String method) {
        if (options.size() != 1) throw new Unsupported(method);
        return options.iterator().next();
    }

    @Override
    public Map<GameEntity, Integer> divideShield(Card effectSource, Map<GameEntity, Integer> affected, int shieldAmount) {
        throw new Unsupported("divideShield");
    }

    @Override
    public Map<Byte, Integer> specifyManaCombo(SpellAbility sa, ColorSet colorSet, int manaAmount, boolean different) {
        throw new Unsupported("specifyManaCombo");
    }

    @Override
    public TargetChoices chooseNewTargetsFor(SpellAbility ability, Predicate<GameObject> filter, boolean optional) {
        throw new Unsupported("chooseNewTargetsFor");
    }

    @Override
    public Pair<SpellAbilityStackInstance, GameObject> chooseTarget(SpellAbility sa, List<Pair<SpellAbilityStackInstance, GameObject>> allTargets) {
        return only(allTargets, "chooseTarget");
    }

    @Override
    public boolean helpPayForAssistSpell(ManaCostBeingPaid cost, SpellAbility sa, int max, int requested) {
        throw new Unsupported("helpPayForAssistSpell");
    }

    @Override
    public Player choosePlayerToAssistPayment(FCollectionView<Player> optionList, SpellAbility sa, String title, int max) {
        throw new Unsupported("choosePlayerToAssistPayment");
    }

    @Override
    public CardCollection chooseCardsForEffectMultiple(Map<String, CardCollection> validMap, SpellAbility sa, String title, boolean isOptional) {
        throw new Unsupported("chooseCardsForEffectMultiple");
    }

    @Override
    public List<SpellAbility> chooseSpellAbilitiesForEffect(List<SpellAbility> spells, SpellAbility sa, String title, int num, Map<String, Object> params) {
        throw new Unsupported("chooseSpellAbilitiesForEffect");
    }

    @Override
    public SpellAbility chooseSingleSpellForEffect(List<SpellAbility> spells, SpellAbility sa, String title, Map<String, Object> params) {
        return only(spells, "chooseSingleSpellForEffect");
    }

    @Override
    public boolean confirmBidAction(SpellAbility sa, PlayerActionConfirmMode bidlife, String string, int bid, Player winner) {
        throw new Unsupported("confirmBidAction");
    }

    @Override
    public boolean confirmReplacementEffect(ReplacementEffect replacementEffect, SpellAbility effectSA, GameEntity affected, String question) {
        throw new Unsupported("confirmReplacementEffect");
    }

    @Override
    public CardCollection orderBlockers(Card attacker, CardCollection blockers) {
        throw new Unsupported("orderBlockers");
    }

    @Override
    public CardCollection orderBlocker(Card attacker, Card blocker, CardCollection oldBlockers) {
        throw new Unsupported("orderBlocker");
    }

    @Override
    public CardCollection orderAttackers(Card blocker, CardCollection attackers) {
        throw new Unsupported("orderAttackers");
    }

    @Override
    public boolean willPutCardOnTop(Card c) {
        throw new Unsupported("willPutCardOnTop");
    }

    @Override
    public CardCollectionView chooseCardsToDiscardUnlessType(int min, CardCollectionView hand, String[] unlessTypes, SpellAbility sa) {
        throw new Unsupported("chooseCardsToDiscardUnlessType");
    }

    @Override
    public CardCollectionView chooseCardsToDelve(int genericAmount, CardCollection grave) {
        throw new Unsupported("chooseCardsToDelve");
    }

    @Override
    public Map<Card, ManaCostShard> chooseCardsForConvokeOrImprovise(SpellAbility sa, ManaCost manaCost,
            CardCollectionView untappedCards, boolean artifacts, boolean creatures, Integer maxReduction) {
        throw new Unsupported("chooseCardsForConvokeOrImprovise");
    }

    @Override
    public List<Card> chooseCardsForSplice(SpellAbility sa, List<Card> cards) {
        throw new Unsupported("chooseCardsForSplice");
    }

    @Override
    public CardCollectionView chooseCardsToRevealFromHand(int min, int max, CardCollectionView valid) {
        throw new Unsupported("chooseCardsToRevealFromHand");
    }

    @Override
    public Mana chooseManaFromPool(List<Mana> manaChoices) {
        return only(manaChoices, "chooseManaFromPool");
    }

    /**
     * A creature type is a choice only through what it can match: a type some real card shows or a type nothing
     * shows. A card shows the types in its type line and those its rules text names, plural or not; a sampled
     * card is a real decklist card (only its place is a guess), a hidden one has no identity. Types no card shows
     * all act alike, so one stands for them; that is exact while a choice only counts creatures now (Orcrist).
     * A lasting choice (An Unexpected Party's anthem) keeps matching cards no one has seen yet, the opponent's
     * and new tokens, where the stand-in and the type it replaces differ: taking it rejects, so the game is
     * dropped rather than kept with a guessed type. A changeling's "every type" is deliberately ignored: it acts
     * like the unmentioned types the representative already covers, and counting it would make every type an option.
     */
    @Override
    public String chooseSomeType(String kindOfType, SpellAbility sa, Collection<String> validTypes, boolean isOptional) {
        if (isOptional) throw new Unsupported("chooseSomeType");
        List<String> types = new ArrayList<>(new TreeSet<>(validTypes));
        if (!kindOfType.equals("Creature")) {
            if (types.size() > 20) throw new Unsupported("chooseSomeType");
            return pick("type", types, t -> label("type", new JsonPrimitive(t)));
        }
        Set<String> subtypes = new HashSet<>();
        StringBuilder rules = new StringBuilder();
        for (Card c : getGame().getCardsIn(Arrays.asList(ZoneType.values()))) {
            if (hidden.contains(c.getId())) continue;
            subtypes.addAll(c.getType().getSubtypes());
            rules.append(c.getOracleText()).append('\n');
        }
        List<String> options = new ArrayList<>();
        String absent = null;
        for (String t : types) {
            Pattern named = Pattern.compile("\\b(" + Pattern.quote(t) + "|" + Pattern.quote(CardType.getPluralType(t)) + ")\\b");
            if (subtypes.contains(t) || named.matcher(rules).find()) options.add(t);
            else if (absent == null) {
                options.add(t);
                absent = t;
            }
        }
        String chosen = pick("type", options, t -> label("type", new JsonPrimitive(t)));
        if (chosen.equals(absent) && lasting(sa)) throw new Unsupported("chooseSomeType:absent");
        return chosen;
    }

    /**
     * Whether a chosen type is read after the choosing ability finishes. ChooseTypeEffect stores every choice on
     * the host (setChosenType) the same way, Orcrist's and An Unexpected Party's alike, so what tells them apart
     * is the reader: Orcrist's only reader is the choice's own sub-ability (its Treasure count), the Party's is a
     * static ability. Any host trait outside the choosing chain that mentions ChosenType, directly or through
     * its SVars, makes the choice lasting; so does any other way of choosing a creature type (AnnounceType,
     * a text change) and a noted type. A trait wrongly kept in the scan can only over-reject.
     */
    private static boolean lasting(SpellAbility sa) {
        if (sa.getApi() != ApiType.ChooseType || sa.hasParam("Note")) return true;
        Card host = sa.getHostCard();
        List<CardTraitBase> readers = new ArrayList<>(host.getStaticAbilities());
        for (Trigger t : host.getTriggers()) if (t != sa.getTrigger()) readers.add(t);
        for (ReplacementEffect r : host.getReplacementEffects()) if (r != sa.getReplacementEffect()) readers.add(r);
        for (SpellAbility s : host.getSpellAbilities()) if (s != sa.getRootAbility()) readers.add(s);
        Set<String> seen = new HashSet<>();
        for (CardTraitBase r : readers) {
            for (String v : r.getMapParams().values()) if (readsChosenType(host, v, seen)) return true;
        }
        return false;
    }

    private static boolean readsChosenType(Card host, String text, Set<String> seen) {
        if (text.contains("ChosenType")) return true;
        for (String w : text.split("\\W+")) {
            if (host.hasSVar(w) && seen.add(w) && readsChosenType(host, host.getSVar(w), seen)) return true;
        }
        return false;
    }

    @Override
    public String chooseSector(Card assignee, String ai, List<String> sectors) {
        return only(sectors, "chooseSector");
    }

    @Override
    public List<Card> chooseContraptionsToCrank(List<Card> contraptions) {
        throw new Unsupported("chooseContraptionsToCrank");
    }

    @Override
    public int chooseSprocket(Card assignee, List<Integer> sprockets) {
        return only(sprockets, "chooseSprocket");
    }

    @Override
    public PlanarDice choosePDRollToIgnore(List<PlanarDice> rolls) {
        return only(rolls, "choosePDRollToIgnore");
    }

    @Override
    public Integer chooseRollToIgnore(List<Integer> rolls) {
        return only(rolls, "chooseRollToIgnore");
    }

    @Override
    public List<Integer> chooseDiceToReroll(List<Integer> rolls) {
        throw new Unsupported("chooseDiceToReroll");
    }

    /** These three may return null ("leave it"), so even a single roll is a choice; not enumerated yet. */
    @Override
    public Integer chooseRollToModify(List<Integer> rolls) {
        throw new Unsupported("chooseRollToModify");
    }

    @Override
    public RollDiceEffect.DieRollResult chooseRollToSwap(List<RollDiceEffect.DieRollResult> rolls) {
        throw new Unsupported("chooseRollToSwap");
    }

    @Override
    public String chooseRollSwapValue(List<String> swapChoices, Integer currentResult, int power, int toughness) {
        throw new Unsupported("chooseRollSwapValue");
    }

    @Override
    public Object vote(SpellAbility sa, String prompt, List<Object> options, ListMultimap<Object, Player> votes, Player forPlayer, boolean optional) {
        if (optional) throw new Unsupported("vote");
        return only(options, "vote");
    }

    @Override
    public int chooseNumberForCostReduction(SpellAbility sa, int min, int max) {
        throw new Unsupported("chooseNumberForCostReduction");
    }

    @Override
    public int chooseNumberForKeywordCost(SpellAbility sa, Cost cost, KeywordInterface keyword, String prompt, int max) {
        throw new Unsupported("chooseNumberForKeywordCost");
    }

    @Override
    public boolean chooseFlipResult(SpellAbility sa, Player flipper, boolean call) {
        throw new Unsupported("chooseFlipResult");
    }

    @Override
    public byte chooseColor(String message, SpellAbility sa, ColorSet colors) {
        // A chosen payment narrows "any color" mana to the planned color, so Forge offers just that one.
        if (colors.isMonoColor()) return colors.getColor();
        throw new Unsupported("chooseColor");
    }

    @Override
    public byte chooseColorAllowColorless(String message, Card c, ColorSet colors) {
        throw new Unsupported("chooseColorAllowColorless");
    }

    @Override
    public ColorSet chooseColors(String message, SpellAbility sa, int min, int max, ColorSet options) {
        throw new Unsupported("chooseColors");
    }

    @Override
    public ICardFace chooseSingleCardFace(SpellAbility sa, String message, Predicate<ICardFace> cpp, String name) {
        throw new Unsupported("chooseSingleCardFace");
    }

    @Override
    public ICardFace chooseSingleCardFace(SpellAbility sa, List<ICardFace> faces, String message) {
        return only(faces, "chooseSingleCardFace");
    }

    @Override
    public CardState chooseSingleCardState(SpellAbility sa, List<CardState> states, String message, Map<String, Object> params) {
        return only(states, "chooseSingleCardState");
    }

    @Override
    public boolean chooseCardsPile(SpellAbility sa, CardCollectionView pile1, CardCollectionView pile2, String faceUp) {
        throw new Unsupported("chooseCardsPile");
    }

    @Override
    public String chooseKeywordForPump(List<String> options, SpellAbility sa, String prompt, Card tgtCard) {
        return only(options, "chooseKeywordForPump");
    }

    @Override
    public String chooseProtectionType(SpellAbility sa, List<String> choices) {
        return only(choices, "chooseProtectionType");
    }

    @Override
    public boolean payCostDuringRoll(Cost cost, SpellAbility sa) {
        throw new Unsupported("payCostDuringRoll");
    }

    @Override
    public boolean applyManaToCost(ManaCostBeingPaid toPay, SpellAbility ability, String prompt, ManaConversionMatrix matrix, boolean effect) {
        throw new Unsupported("applyManaToCost");
    }

    @Override
    public String chooseCardName(SpellAbility sa, Predicate<ICardFace> cpp, String valid, String message) {
        throw new Unsupported("chooseCardName");
    }

    @Override
    public String chooseCardName(SpellAbility sa, List<ICardFace> faces, String message) {
        return only(faces, "chooseCardName").getName();
    }
}
