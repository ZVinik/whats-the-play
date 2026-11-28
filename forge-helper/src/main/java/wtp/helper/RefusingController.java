// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.collect.ListMultimap;
import forge.ai.PlayerControllerAi;
import forge.card.ColorSet;
import forge.card.ICardFace;
import forge.card.mana.ManaCost;
import forge.card.mana.ManaCostShard;
import forge.game.ability.ApiType;
import forge.game.ability.effects.RollDiceEffect;
import forge.game.card.Card;
import forge.game.card.CardCollection;
import forge.game.card.CardCollectionView;
import forge.game.card.CardState;
import forge.game.cost.Cost;
import forge.game.Game;
import forge.game.GameEntity;
import forge.game.GameObject;
import forge.game.keyword.KeywordInterface;
import forge.game.mana.Mana;
import forge.game.mana.ManaConversionMatrix;
import forge.game.mana.ManaCostBeingPaid;
import forge.game.PlanarDice;
import forge.game.player.Player;
import forge.game.player.PlayerActionConfirmMode;
import forge.game.replacement.ReplacementEffect;
import forge.game.replacement.ReplacementType;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityStackInstance;
import forge.game.spellability.TargetChoices;
import forge.game.staticability.StaticAbility;
import forge.LobbyPlayer;
import forge.util.collect.FCollectionView;
import java.util.Collection;
import java.util.function.Predicate;
import java.util.List;
import java.util.Map;
import org.apache.commons.lang3.tuple.Pair;

/**
 * The decisions EnumeratingController doesn't enumerate yet. Each takes its only candidate when Forge offers one,
 * which is no choice, or rejects the run by name; inheriting PlayerControllerAi's answer instead would let the AI
 * decide for the expert. ControllerCoverageTest counts these overrides as classified, like the subclass's own.
 */
abstract class RefusingController extends PlayerControllerAi {
    RefusingController(Game game, Player player, LobbyPlayer lobbyPlayer) {
        super(game, player, lobbyPlayer);
    }

    /**
     * Forge asks these for every replacement event and cost reduction, usually with one candidate; the order
     * of several is a real choice that isn't enumerated yet. The one exception is a card's own "enters tapped"
     * beside its other enters replacement (Room of Refuge): tapping first changes nothing the other one reads,
     * so the order is no choice. Another card's replacer in the mix is not known to commute, so it still refuses.
     */
    @Override
    public ReplacementEffect chooseSingleReplacementEffect(List<ReplacementEffect> possibleReplacers) {
        if (possibleReplacers.size() == 1) return possibleReplacers.get(0);
        List<ReplacementEffect> tapped = possibleReplacers.stream().filter(RefusingController::isOwnEntersTapped).toList();
        if (tapped.size() != 1 || possibleReplacers.stream().anyMatch(r -> r.getHostCard() != tapped.get(0).getHostCard())) {
            throw new Unsupported("chooseSingleReplacementEffect");
        }
        return tapped.get(0);
    }

    /** Read off the parsed ability, not the SVar's text: a card's own {@code Tap Defined$ Self ETB$ True} on a Moved replacement. */
    private static boolean isOwnEntersTapped(ReplacementEffect re) {
        SpellAbility sa = re.ensureAbility();
        return re.getMode() == ReplacementType.Moved && sa != null && sa.getApi() == ApiType.Tap
                && "Card.Self".equals(re.getParam("ValidCard")) && "Self".equals(sa.getParam("Defined"))
                && "True".equals(sa.getParam("ETB"));
    }

    @Override
    public StaticAbility chooseSingleStaticAbility(List<StaticAbility> possibleStatics) {
        if (possibleStatics.size() > 1) throw new Unsupported("chooseSingleStaticAbility");
        return possibleStatics.get(0);
    }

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
