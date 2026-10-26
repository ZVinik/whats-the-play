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
import forge.game.card.Card;
import forge.game.card.CardCollectionView;
import forge.game.player.Player;
import forge.game.player.RegisteredPlayer;
import forge.game.zone.ZoneType;
import forge.util.MyRandom;
import java.util.HashSet;
import java.util.List;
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

    public record Loaded(Game game, Player expert, Player opponent, Set<Integer> hiddenIds) {}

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
            if (!(c.token() ? isKnownToken(c.name()) : isKnown(c.name()))) throw new UnknownCard(c.name());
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
        // Placeholders sit after the listed cards, so they are the last N of each zone.
        Set<Integer> hidden = new HashSet<>();
        tail(opponent, ZoneType.Hand, p.opponent().handCount(), hidden);
        tail(opponent, ZoneType.Library, p.opponent().libraryCount(), hidden);
        return new Loaded(game, expert, opponent, hidden);
    }

    private static void tail(Player pl, ZoneType zone, int n, Set<Integer> out) {
        CardCollectionView cards = pl.getCardsIn(zone);
        for (Card c : Lists.reverse(Lists.newArrayList(cards)).subList(0, n)) out.add(c.getId());
    }
}
