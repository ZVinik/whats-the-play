// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.collect.Lists;
import forge.StaticData;
import forge.ai.LobbyPlayerAi;
import forge.deck.Deck;
import forge.game.Game;
import forge.game.GameRules;
import forge.game.GameStage;
import forge.game.GameState;
import forge.game.GameType;
import forge.game.Match;
import forge.game.ability.AbilityFactory;
import forge.game.ability.AbilityUtils;
import forge.game.ability.SpellAbilityEffect;
import forge.game.card.Card;
import forge.game.card.CardZoneTable;
import forge.game.player.Player;
import forge.game.player.RegisteredPlayer;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import forge.util.MyRandom;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/** Builds a live two-player Forge game from a Position. */
public final class Games {
    private Games() {}

    /** The state-file loader skips unknown cards with only a stderr line, so names are checked first. */
    public static final class UnknownCard extends RuntimeException {
        public UnknownCard(String name) {
            super(name);
        }
    }

    /**
     * GameState.applyToGame only queues the work on Forge's game-thread pool and returns, so a view taken
     * right after would race it. The protected synchronous body runs on the caller's thread instead.
     */
    private static final class SyncState extends GameState {
        void applyNow(Game game) {
            applyGameOnThread(game);
        }
    }

    /**
     * {@code active} is whose turn the position is; the run ends at that player's cleanup. The ID sets hold
     * Forge card IDs, which a card keeps across zones, so a flag follows its card through a run.
     */
    public record Loaded(Game game, Player expert, Player opponent, Player active, Set<Integer> hiddenIds, Set<Integer> sampledIds) {}

    static boolean isKnown(String name) {
        StaticData data = StaticData.instance();
        if (data.getCommonCards().getCard(name) == null) data.attemptToLoadCard(name);
        return data.getCommonCards().getCard(name) != null;
    }

    static boolean isKnownToken(String script) {
        return StaticData.instance().getAllTokens().getToken(script) != null;
    }

    public static Loaded load(Position p, long seed) {
        if (!isKnown(Position.PLACEHOLDER)) throw new UnknownCard(Position.PLACEHOLDER);
        for (Position.CardPos c : p.allCards()) {
            if (!c.hidden() && !(c.token() ? isKnownToken(c.name()) : isKnown(c.name()))) throw new UnknownCard(c.name());
        }
        // Forge draws its randomness from one global; seeding it here is what makes a position replayable.
        MyRandom.setRandom(new Random(seed));

        List<RegisteredPlayer> players = Lists.newArrayList();
        for (String name : List.of("expert", "opponent")) {
            LobbyPlayerAi lobby = new LobbyPlayerAi(name, null);
            lobby.setAiProfile("Default");
            players.add(new RegisteredPlayer(new Deck()).setPlayer(lobby));
        }
        GameRules rules = new GameRules(GameType.Constructed);
        Game game = new Game(players, rules, new Match(rules, players, "wtp"));
        game.setAge(GameStage.Play);

        SyncState state = new SyncState();
        state.parse(p.toStateLines());
        state.applyNow(game);

        Player expert = game.getPlayers().get(0);
        Player opponent = game.getPlayers().get(1);
        // GameState doesn't save the Storied story (an effect with no card behind it), so it is set here.
        expert.setEnduringStory(p.expert().enduringStory(), null);
        opponent.setEnduringStory(p.opponent().enduringStory(), null);
        Set<Integer> hidden = new HashSet<>();
        Set<Integer> sampled = new HashSet<>();
        List<Card> untilLeaves = new ArrayList<>();
        List<Card> prepared = new ArrayList<>();
        Map<Card, String> empowered = new LinkedHashMap<>();
        flag(expert, p.expert(), hidden, sampled, untilLeaves, prepared, empowered);
        flag(opponent, p.opponent(), hidden, sampled, untilLeaves, prepared, empowered);
        empowered.forEach(Games::empower);
        registerReturns(untilLeaves);
        // GameState puts each battlefield card in play with its enter-the-battlefield replacements, so a creature that
        // "enters prepared" loads prepared whatever the position says, and its copy is lost when the exile zone is then
        // filled. Prepare is rebuilt from the flag alone: unprepared here, then prepared again, after flag, whose count
        // of each zone the new copy in exile must not meet.
        for (Player pl : List.of(expert, opponent)) for (Card c : pl.getCardsIn(ZoneType.Battlefield)) if (c.isPrepared()) c.setPrepared(null);
        prepared.forEach(Games::prepare);
        return new Loaded(game, expert, opponent, p.active().equals("expert") ? expert : opponent, hidden, sampled);
    }

    /**
     * Forge numbers cards itself (a position's ids only link attachments), so the flags are moved onto Forge's
     * cards by place: every zone keeps the listed order, the count placeholders after it, except that the
     * loader puts a battlefield's tokens first. A size mismatch means that no longer holds, and the flags
     * would land on the wrong cards.
     */
    private static void flag(Player pl, Position.PlayerPos pp, Set<Integer> hidden, Set<Integer> sampled, List<Card> untilLeaves,
            List<Card> prepared, Map<Card, String> empowered) {
        List<Position.CardPos> bf = new ArrayList<>(pp.battlefield());
        bf.sort(Comparator.comparing(c -> !(c.token() && !c.hidden())));
        Map<ZoneType, List<Position.CardPos>> listed = Map.of(
                ZoneType.Hand, pp.hand(), ZoneType.Battlefield, bf, ZoneType.Graveyard, pp.graveyard(),
                ZoneType.Exile, pp.exile(), ZoneType.Library, pp.library());
        for (var e : listed.entrySet()) {
            List<Card> cards = Lists.newArrayList(pl.getCardsIn(e.getKey()));
            List<Position.CardPos> pos = e.getValue();
            int placeholders = e.getKey() == ZoneType.Hand ? pp.handCount() : e.getKey() == ZoneType.Library ? pp.libraryCount() : 0;
            if (cards.size() != pos.size() + placeholders) throw new IllegalStateException("loaded " + e.getKey() + " differs from the position");
            for (int i = 0; i < cards.size(); i++) {
                Position.CardPos c = i < pos.size() ? pos.get(i) : null;
                if (c == null || c.hidden()) hidden.add(cards.get(i).getId());
                else if (c.sampled()) sampled.add(cards.get(i).getId());
                if (c != null && c.untilLeaves()) untilLeaves.add(cards.get(i));
                if (c != null && c.prepared()) prepared.add(cards.get(i));
                if (c != null && c.empower() != null) empowered.put(cards.get(i), c.empower());
            }
        }
    }

    /**
     * GameState restores an "exile until this leaves" card's ExiledWith link but not its return, which Forge keeps
     * as a leaves-play command on the host. Each host's return is rebuilt by Forge's own
     * SpellAbilityEffect.changeZoneUntilCommand, given the effect's script and a table of the cards it exiled, rather
     * than reimplemented: the return then stays Forge's, its timestamp check and ChangesZoneAll trigger included. With
     * the host on the battlefield and no ReturnAbility, that method reads only the Duration, the host and the table.
     * Two cards on one host return in exile-list order, which may not be their original timestamp order; it is
     * deterministic.
     */
    private static void registerReturns(List<Card> untilLeaves) {
        Map<Card, CardZoneTable> byHost = new LinkedHashMap<>();
        for (Card c : untilLeaves) {
            Card host = c.getExiledWith();
            if (host == null || !host.isInZone(ZoneType.Battlefield)) throw new BadRequest("until_leaves host of card " + c.getId() + " is not on the battlefield");
            byHost.computeIfAbsent(host, h -> new CardZoneTable()).put(ZoneType.Battlefield, ZoneType.Exile, c);
        }
        for (var e : byHost.entrySet()) {
            SpellAbility sa = AbilityFactory.getAbility(
                    "DB$ ChangeZone | Origin$ Battlefield | Destination$ Exile | Duration$ UntilHostLeavesPlay", e.getKey());
            sa.setActivatingPlayer(e.getKey().getController());
            try {
                Method m = SpellAbilityEffect.class.getDeclaredMethod("changeZoneUntilCommand", CardZoneTable.class, SpellAbility.class);
                m.setAccessible(true);
                m.invoke(null, e.getValue(), sa);
            } catch (ReflectiveOperationException x) {
                throw new IllegalStateException(x);
            }
        }
    }

    /**
     * Prepares {@code c} through Forge's own AlterAttribute, so the copy, the effect that lets its controller cast it and
     * the leaves-play command are Forge's, and a creature prepared twice stays a no-op as in a real game. Forge skips a
     * card with no prepared-spell state without a word, so a card that ends up unprepared is an error here.
     */
    /**
     * An Empower token loads from its generic script, which names it "Token" and lacks the empowered type, so the
     * next empower would make a second token and the record's name would never match. This redoes what EmpowerEffect
     * does to the prototype, and keeps the spawning ability so a re-export writes the flag again.
     */
    static void empower(Card c, String type) {
        String loaded = c.getName();
        c.addType(type);
        c.setName(type + " Token");
        // A permanent spell's text is the card's name, fixed when the card is built: EmpowerEffect copies the renamed
        // prototype, so its token's spell reads the new name, and the export's round trip compares it.
        for (SpellAbility sa : c.getSpellAbilities()) if (sa.isSpell() && sa.getDescription().equals(loaded)) sa.setDescription(c.getName());
        c.setTokenSpawningAbility(AbilityFactory.getAbility("DB$ Empower | Type$ " + type, c));
    }

    static void prepare(Card c) {
        SpellAbility sa = AbilityFactory.getAbility("DB$ AlterAttribute | Defined$ Self | Attributes$ Prepared", c);
        sa.setActivatingPlayer(c.getController());
        AbilityUtils.resolve(sa);
        if (!c.isPrepared()) throw new IllegalStateException(c + " has no prepared spell");
    }
}
