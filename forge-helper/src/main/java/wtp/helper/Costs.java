// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import forge.game.cost.Cost;
import forge.game.cost.CostBehold;
import forge.game.cost.CostBeholdExile;
import forge.game.cost.CostDiscard;
import forge.game.cost.CostExert;
import forge.game.cost.CostPart;
import forge.game.cost.CostPartMana;
import forge.game.cost.CostPayEnergy;
import forge.game.cost.CostPayLife;
import forge.game.cost.CostPutCounter;
import forge.game.cost.CostRemoveCounter;
import forge.game.cost.CostReveal;
import forge.game.cost.CostSacrifice;
import forge.game.cost.CostTap;
import forge.game.cost.CostUntap;
import java.util.Set;

/**
 * Which cost parts the controller lets Forge pay. Forge pays the rest through the AI's cost decider, which
 * picks cards by its own judgment, so a part these rules don't allow rejects the run by name.
 */
final class Costs {
    private Costs() {}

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
     * card is a choice that comes back to the controller (chooseCardsForCost), where {@code reveal} allows it.
     */
    static String unpaidPart(Cost cost, boolean reveal) {
        for (CostPart part : cost.getCostParts()) {
            boolean ok = RESOLVE_PAID.contains(part.getClass()) && (choiceFree(part) || reveal && part instanceof CostReveal);
            if (!ok) return part.getClass().getSimpleName();
        }
        return null;
    }

    static boolean choiceFree(CostPart part) {
        if (part instanceof CostPartMana || part instanceof CostTap || part instanceof CostUntap
                || part instanceof CostPayLife || part instanceof CostPayEnergy) {
            return true;
        }
        // Costs paid with the source itself (sacrifice this, exile this, ...) have nothing to choose; a typed
        // sacrifice's choice comes back to the controller (EnumeratingController.Sacrifices).
        return "CARDNAME".equals(part.getType()) || "NICKNAME".equals(part.getType())
                || part instanceof CostSacrifice s && typedSacrifice(s);
    }

    /** "Sacrifice N <type>", which Sacrifices enumerates; "with different names" and X amounts are other choices. */
    static boolean typedSacrifice(CostSacrifice s) {
        return !s.payCostFromSource() && !s.getType().equals("OriginalHost") && !s.getType().contains("WithDifferentNames")
                && s.getAmount().matches("\\d+");
    }

    /**
     * "Discard N <type>", which Sacrifices enumerates at cast. Not offered at resolution: unpaidPart still
     * refuses CostDiscard there, and getCostDecisionMaker takes these two parts only when the cost is no effect's.
     * This card, the hand, random cards and X of them have no choice or a different one.
     */
    static boolean typedDiscard(CostDiscard d) {
        return !d.payCostFromSource() && !Set.of("Hand", "Random", "LastDrawn").contains(d.getType())
                && !d.getType().contains("With") && d.getAmount().matches("\\d+");
    }

    /** A behold the payer chooses: exactly CostBehold (the exile variant and "chosen type" are other choices) with a number. */
    static boolean typedBehold(CostPart part) {
        return part.getClass() == CostBehold.class && !part.getType().contains("Chosen") && part.getAmount().matches("\\d+");
    }
}
