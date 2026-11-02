import type { CardInfo, Label, Puzzle, PuzzleNode, View, ViewCard, ViewPlayer } from "../lib/puzzle";

// Builders for per-test puzzles. The main fixture below is shared by tasks 3-7, so a case that needs
// something it lacks builds its own puzzle rather than growing it.

export const card = (id: number, name: string, extra: Partial<ViewCard> = {}): ViewCard => ({
  id,
  name,
  tapped: false,
  sick: false,
  counters: {},
  attached_to: null,
  damage: 0,
  power: 2,
  toughness: 2,
  token: false,
  keywords: [],
  ...extra,
});

export const land = (id: number, name = "Forest", extra: Partial<ViewCard> = {}) =>
  card(id, name, { power: null, toughness: null, ...extra });

export const hidden = (id: number): ViewCard => ({ id, hidden: true });

// Builders take optional fields as undefined, which must not overwrite a default.
const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const player = (p: Partial<ViewPlayer> = {}): ViewPlayer => ({
  life: 20,
  lands_played: 0,
  pool: [],
  hand: [],
  battlefield: [],
  graveyard: [],
  exile: [],
  library_count: 30,
  library: [],
  command: [],
  ...defined(p),
});

type ViewParts = { expert?: Partial<ViewPlayer>; opponent?: Partial<ViewPlayer> } & Partial<
  Omit<View, "expert" | "opponent">
>;

export const view = ({ expert, opponent, ...rest }: ViewParts = {}): View => ({
  turn: 3,
  phase: "MAIN1",
  active: "expert",
  stack: [],
  combat: [],
  ...defined(rest),
  expert: player(expert),
  opponent: player(opponent),
});

type Opt = [index: number, label: Label, child: number];

export const node = (id: number, kind: string, state: View, options: Opt[] = [], extra: Partial<PuzzleNode> = {}) => ({
  id,
  kind,
  phase: state.phase,
  state,
  options: options.map(([index, label, child]) => ({ index, label, child })),
  ...extra,
});

export const info = (name: string, power = "2", toughness = "2"): CardInfo => ({
  names: [name],
  faces: [`https://cards.scryfall.io/normal/front/${name}.jpg`],
  large: [`https://cards.scryfall.io/large/front/${name}.jpg`],
  power: [power],
  toughness: [toughness],
});

export const puzzle = (nodes: PuzzleNode[], extra: Partial<Puzzle> = {}): Puzzle => ({
  format: 1,
  id: "TST-001",
  seed: 1,
  root: nodes[0].id,
  expert_path: [],
  uncompared: [],
  held_up: [],
  held_detail: "determined",
  held_unpriced: [],
  cards: {},
  nodes,
  ...extra,
});

// Card IDs. Expert: Forest A 1, Forest B 2, Shock 3, Bears A 4, Bears B 5, Bears D 6 (+1/+1 counter),
// Elk 7 (sick), Giant 8, the Adventure card 9 (in exile), battlefield Forest 11. Opponent: Bears C 20 (a 2/3, so
// Shock leaves it alive until it blocks Giant), hidden hand 21 and 22, tapped Wolf 23. Library card 41 is
// shown in the trigger node. The Soldier token is 60 or 61 depending on the trigger's target.
const BEARS_A = 4;
const GIANT = 8;
const BEARS_C = 20;

const shockCard = () => card(3, "Shock", { power: null, toughness: null });
const tapped = (id: number) => land(id, "Forest", { tapped: true });
const soldier = (id: number) => card(id, "Soldier", { token: true, power: 1, toughness: 1 });
const onStack = (name: string, targets: number[] = []) => [{ name, controller: "expert" as const, targets }];

type Board = {
  hand?: ViewCard[];
  forests?: ViewCard[];
  stack?: View["stack"];
  extra?: ViewCard[];
  combat?: View["combat"];
  phase?: string;
  library?: ViewCard[];
  bearsC?: "alive" | "shocked" | "dead";
  adventureResolved?: boolean;
  oppLife?: number;
};

function board(b: Board = {}): View {
  const forests = b.forests ?? [land(11)];
  const resolved = b.adventureResolved;
  const bearsC = b.bearsC ?? "alive";
  return view({
    phase: b.phase,
    stack: b.stack,
    combat: b.combat,
    expert: {
      lands_played: forests.length - 1,
      hand: b.hand ?? [land(1), land(2), shockCard()],
      battlefield: [
        ...forests,
        card(BEARS_A, "Grizzly Bears"),
        card(5, "Grizzly Bears"),
        card(6, "Grizzly Bears", { counters: { "+1/+1": 1 }, power: 3, toughness: 3 }),
        card(7, "Elk", { sick: true }),
        card(GIANT, "Giant", { power: 4, toughness: 4 }),
        ...(resolved ? [card(9, "Fae Adventurer", { power: 3, toughness: 3, sick: true })] : []),
        ...(b.extra ?? []),
      ],
      exile: resolved ? [] : [card(9, "Fae Adventurer", { on_adventure: true })],
      library: b.library,
    },
    opponent: {
      life: b.oppLife,
      hand: [hidden(21), hidden(22)],
      battlefield: [
        ...(bearsC === "dead" ? [] : [card(BEARS_C, "Grizzly Bears", { power: 2, toughness: 3, damage: bearsC === "shocked" ? 2 : 0 })]),
        card(23, "Wolf", { tapped: true, power: 3, toughness: 2 }),
      ],
    },
  });
}

const pass: Label = { action: "pass" };
const cast = (id: number, face: string): Label => ({ action: "cast", card: id, face });
const targets = (...t: number[]): Label => ({ targets: t });
const pickTarget = (next: number): Opt[] => [
  [0, targets(BEARS_A), next],
  [1, targets(5), next],
  [2, targets(BEARS_C), next],
];

const afterShock: Board = { forests: [tapped(11), land(1)], hand: [land(2)], bearsC: "shocked" };
const endTurn: Board = {
  phase: "CLEANUP",
  forests: [tapped(11), land(1)],
  hand: [land(2)],
  bearsC: "dead",
  adventureResolved: true,
  oppLife: 18,
  extra: [soldier(60)],
};

export const fixture: Puzzle = puzzle(
  [
    node(0, "priority", board(), [
      [0, cast(3, "Shock"), 1],
      [1, { action: "play_land", card: 1 }, 2],
      [2, cast(9, "Fae Adventurer"), 3],
      [4, pass, 4],
    ]),
    // Shock first: the lone Forest pays, so there is no payment node.
    node(1, "targets", board({ hand: [land(1), land(2)] }), pickTarget(5)),
    // Forest first.
    node(2, "priority", board({ forests: [land(11), land(1)], hand: [land(2), shockCard()] }), [
      [0, cast(3, "Shock"), 6],
      [1, pass, 4],
    ]),
    node(3, "priority", board({ stack: onStack("Fae Adventurer") }), [[0, pass, 4]]),
    node(4, "attackers", board({ phase: "BEGIN_COMBAT" }), [
      [0, { attackers: [] }, 16],
      [1, { attackers: [BEARS_A] }, 16],
      [2, { attackers: [BEARS_A, GIANT] }, 14],
    ]),
    node(5, "priority", board({ forests: [tapped(11)], hand: [land(1), land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 7]]),
    node(6, "targets", board({ forests: [land(11), land(1)], hand: [land(2)] }), pickTarget(8)),
    node(7, "priority", board({ forests: [tapped(11)], hand: [land(1), land(2)], bearsC: "shocked" }), [
      [0, { action: "play_land", card: 1 }, 9],
    ]),
    node(8, "payment", board({ forests: [land(11), land(1)], hand: [land(2)] }), [
      [0, { pay: [11] }, 10],
      [1, { pay: [1] }, 11],
    ]),
    // Both orders (Shock then Forest, Forest then Shock) merge here.
    node(9, "priority", board(afterShock), [
      [0, cast(9, "Fae Adventurer"), 12],
      [1, pass, 4],
    ]),
    node(10, "priority", board({ forests: [tapped(11), land(1)], hand: [land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 9]]),
    // The other Forest paid. This jumps straight to its end, which differs from the expert's only in the tapped Forest.
    node(11, "priority", board({ forests: [land(11), tapped(1)], hand: [land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 15]]),
    node(12, "priority", board({ ...afterShock, stack: onStack("Fae Adventurer") }), [[0, pass, 13]]),
    // The enters trigger's target is a resolution choice, and shows the expert's library card 41.
    node(
      13,
      "targets",
      board({ ...afterShock, adventureResolved: true, library: [card(41, "Island", { power: null, toughness: null })] }),
      [
        [0, targets(BEARS_C), 17],
        [1, targets(23), 18],
      ],
    ),
    // The opponent's Bears C blocks Giant.
    node(
      14,
      "damage",
      board({
        ...afterShock,
        phase: "DECLARE_BLOCKERS",
        adventureResolved: true,
        extra: [soldier(60)],
        combat: [
          { attacker: GIANT, blockers: [BEARS_C] },
          { attacker: BEARS_A, blockers: [] },
        ],
      }),
      [
        [0, { assign: { [BEARS_C]: 4 } }, 19],
        [1, { assign: { [BEARS_C]: 3 } }, 19],
      ],
    ),
    node(15, "end", board({ ...endTurn, forests: [land(11), tapped(1)] })),
    node(16, "end", board({ ...endTurn, bearsC: "alive", oppLife: 20 })),
    // Two triggers' targets, two Soldier IDs, one merged node (4) after.
    node(17, "priority", board({ ...afterShock, adventureResolved: true, extra: [soldier(60)] }), [[0, pass, 4]]),
    node(18, "priority", board({ ...afterShock, adventureResolved: true, extra: [soldier(61)] }), [[0, pass, 4]]),
    node(19, "priority", board({ ...endTurn, phase: "MAIN2" }), [[0, pass, 20]]),
    node(20, "end", board(endTurn)),
  ],
  {
    // Forest A, Shock at Bears C, pay with Forest 11, resolve, cast the Adventure creature, resolve, its trigger
    // at Bears C, attack with Bears A and Giant, Giant's 4 damage to Bears C, end turn.
    expert_path: [1, 0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0],
    held_up: ["Shock"],
    cards: {
      "Grizzly Bears": info("Grizzly Bears"),
      Giant: info("Giant", "4", "4"),
      Elk: info("Elk"),
      Shock: { ...info("Shock"), power: [""], toughness: [""] },
      Forest: info("Forest"),
      "Fae Adventurer": { ...info("Fae Adventurer", "3", "3"), names: ["Fae Adventurer", "Unexpected Visit"] },
      Soldier: info("Soldier", "1", "1"),
      // Two faces, each with its own image.
      "Day Scout": {
        names: ["Day Scout", "Night Stalker"],
        faces: ["https://cards.scryfall.io/normal/front/day.jpg", "https://cards.scryfall.io/normal/back/night.jpg"],
        large: ["https://cards.scryfall.io/large/front/day.jpg", "https://cards.scryfall.io/large/back/night.jpg"],
        power: ["1", "3"],
        toughness: ["1", "3"],
      },
    },
  },
);
