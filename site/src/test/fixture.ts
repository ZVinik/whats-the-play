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

export const land = (id: number, name = "Mountain", extra: Partial<ViewCard> = {}) =>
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

// Card IDs. Expert: Mountain A 1, Mountain B 2, Shock 3, Bears A 4, Bears B 5, Bears D 6 (+1/+1 counter),
// Elk 7 (sick), Giant 8, the Adventure card 9 (in exile), battlefield Mountain 11. Opponent: Bears C 20 (a 2/3, so
// Shock leaves it alive until it blocks Giant), hidden hand 21 and 22, tapped Wolf 23. Library card 41 is
// shown in the trigger node. The Soldier token is 60 or 61 depending on the trigger's target.
const BEARS_A = 4;
const GIANT = 8;
const BEARS_C = 20;

const shockCard = () => card(3, "Shock", { power: null, toughness: null });
const tapped = (id: number) => land(id, "Mountain", { tapped: true });
const soldier = (id: number) => card(id, "Soldier", { token: true, power: 1, toughness: 1 });
const onStack = (name: string, targets: number[] = []) => [{ name, controller: "expert" as const, targets }];

type Board = {
  hand?: ViewCard[];
  mountains?: ViewCard[];
  stack?: View["stack"];
  extra?: ViewCard[];
  combat?: View["combat"];
  phase?: string;
  library?: ViewCard[];
  bearsC?: "alive" | "shocked" | "dead";
  adventureResolved?: boolean;
  oppLife?: number;
  lost?: number[]; // your creatures that died, now in the graveyard
  adventureCast?: boolean; // the Adventure creature is being cast, so it has left exile
};

function board(b: Board = {}): View {
  const mountains = b.mountains ?? [land(11)];
  const resolved = b.adventureResolved;
  const dead = (c: ViewCard) => b.lost?.includes(c.id) ?? false;
  const bearsC = b.bearsC ?? "alive";
  const mine = [
    card(BEARS_A, "Grizzly Bears"),
    card(5, "Grizzly Bears"),
    card(6, "Grizzly Bears", { counters: { "+1/+1": 1 }, power: 3, toughness: 3 }),
    card(7, "Elk", { sick: true }),
    card(GIANT, "Giant", { power: 4, toughness: 4 }),
  ];
  return view({
    phase: b.phase,
    stack: b.stack,
    combat: b.combat,
    expert: {
      lands_played: mountains.length - 1,
      hand: b.hand ?? [land(1), land(2), shockCard()],
      battlefield: [
        ...mountains,
        ...mine.filter((c) => !dead(c)),
        ...(resolved ? [card(9, "Fae Adventurer", { power: 3, toughness: 3, sick: true })] : []),
        ...(b.extra ?? []),
      ],
      graveyard: mine.filter(dead),
      exile: resolved || b.adventureCast ? [] : [card(9, "Fae Adventurer", { on_adventure: true })],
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
const pickTarget = (next: number, onA: number, onB: number): Opt[] => [
  [0, targets(BEARS_A), onA],
  [1, targets(5), onB],
  [2, targets(BEARS_C), next],
];

// Every node's view must agree with each of its parents, as the helper's views would. A board that several lines
// share is built from one description; a line that differs (a Soldier ID, the Mountain tapped) gets its own nodes.
const afterShock: Board = { mountains: [tapped(11), land(1)], hand: [land(2)], bearsC: "shocked" };
const altShock: Board = { mountains: [land(11), tapped(1)], hand: [land(2)], bearsC: "shocked" };
const trigger = (b: Board): Board => ({ ...b, adventureResolved: true });
const withSoldier = (b: Board, id: number): Board => ({ ...trigger(b), extra: [soldier(id)] });
const endOf = (b: Board): Board => ({ ...withSoldier(b, 60), phase: "CLEANUP", bearsC: "dead", oppLife: 18 });
const settled = (b: Board, life: number): Board => ({ ...b, phase: "CLEANUP", oppLife: life });

// The two small attacks end the turn with Bears C alive (the second takes 2 off the opponent); the full attack
// goes to a damage node when the line has one.
function attackers(id: number, b: Board, ends: [number, number], damage?: number): PuzzleNode {
  const options: Opt[] = [
    [0, { attackers: [] }, ends[0]],
    [1, { attackers: [BEARS_A] }, ends[1]],
  ];
  if (damage !== undefined) options.push([2, { attackers: [BEARS_A, GIANT] }, damage]);
  return node(id, "attackers", board({ ...b, phase: "BEGIN_COMBAT" }), options);
}

// Bears C blocks Giant.
const damageNode = (id: number, b: Board, soldierId: number, next: number) =>
  node(
    id,
    "damage",
    board({
      ...withSoldier(b, soldierId),
      phase: "DECLARE_BLOCKERS",
      combat: [
        { attacker: GIANT, blockers: [BEARS_C] },
        { attacker: BEARS_A, blockers: [] },
      ],
    }),
    [
      [0, { assign: { [BEARS_C]: 4 } }, next],
      [1, { assign: { [BEARS_C]: 3 } }, next],
    ],
  );

// Shock on a Bears: the stack node (`id`) and the end after it resolves (`id + 1`, the Bears dead). Skips the
// payment a real line has between the target and the stack.
const shockAt = (id: number, target: number, b: Board) => [
  node(id, "priority", board({ ...b, stack: onStack("Shock", [target]) }), [[0, pass, id + 1]]),
  node(id + 1, "end", board(settled({ ...b, lost: [target] }, 20))),
];

export const fixture: Puzzle = puzzle(
  [
    node(0, "priority", board(), [
      [0, cast(3, "Shock"), 1],
      [1, { action: "play_land", card: 1 }, 2],
      [2, cast(9, "Fae Adventurer"), 3],
      [4, pass, 4],
    ]),
    // Shock first: the lone Mountain pays, so there is no payment node.
    node(1, "targets", board({ hand: [land(1), land(2)] }), pickTarget(5, 48, 50)),
    // Mountain first.
    node(2, "priority", board({ mountains: [land(11), land(1)], hand: [land(2), shockCard()] }), [
      [0, cast(3, "Shock"), 6],
      [1, pass, 45],
    ]),
    node(3, "priority", board({ adventureCast: true, stack: onStack("Fae Adventurer") }), [[0, pass, 22]]),
    // Passing at the root: nothing played.
    attackers(4, {}, [30, 31]),
    node(5, "priority", board({ mountains: [tapped(11)], hand: [land(1), land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 7]]),
    node(6, "targets", board({ mountains: [land(11), land(1)], hand: [land(2)] }), pickTarget(8, 52, 54)),
    node(7, "priority", board({ mountains: [tapped(11)], hand: [land(1), land(2)], bearsC: "shocked" }), [
      [0, { action: "play_land", card: 1 }, 9],
    ]),
    node(8, "payment", board({ mountains: [land(11), land(1)], hand: [land(2)] }), [
      [0, { pay: [11] }, 10],
      [1, { pay: [1] }, 11],
    ]),
    // Both orders (Shock then Mountain, Mountain then Shock) merge here.
    node(9, "priority", board(afterShock), [
      [0, cast(9, "Fae Adventurer"), 12],
      [1, pass, 32],
    ]),
    node(10, "priority", board({ mountains: [tapped(11), land(1)], hand: [land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 9]]),
    // The other Mountain paid: a full parallel line (23 to 29, 15, 16, 44) with the same decisions.
    node(11, "priority", board({ mountains: [land(11), tapped(1)], hand: [land(2)], stack: onStack("Shock", [BEARS_C]) }), [[0, pass, 23]]),
    node(12, "priority", board({ ...afterShock, adventureCast: true, stack: onStack("Fae Adventurer") }), [[0, pass, 13]]),
    // The enters trigger's target is a resolution choice.
    node(
      13,
      "targets",
      board(trigger(afterShock)),
      [
        [0, targets(BEARS_C), 17],
        [1, targets(23), 18],
      ],
      { source: { player: "expert", card: "Fae Adventurer" } },
    ),
    damageNode(14, afterShock, 60, 19),
    damageNode(15, altShock, 60, 16),
    node(16, "priority", board({ ...endOf(altShock), phase: "MAIN2" }), [[0, pass, 44]]),
    // Two trigger targets, two Soldier IDs: each branch has its own attack decision.
    node(17, "priority", board(withSoldier(afterShock, 60)), [[0, pass, 35]]),
    node(18, "priority", board(withSoldier(afterShock, 61)), [[0, pass, 36]]),
    // Both damage nodes merge here; a merged node keeps the first path's view, so the Soldier is 60 though parent 43 has 61.
    node(19, "priority", board({ ...endOf(afterShock), phase: "MAIN2" }), [[0, pass, 20]]),
    node(20, "end", board(endOf(afterShock))),
    // The Adventure creature cast from the root, then the turn passed.
    node(22, "end", board(settled(trigger({}), 20))),
    node(23, "priority", board(altShock), [[0, cast(9, "Fae Adventurer"), 24]]),
    node(24, "priority", board({ ...altShock, adventureCast: true, stack: onStack("Fae Adventurer") }), [[0, pass, 25]]),
    // Off the expert's path: this trigger node also offers a look at the top card (41).
    node(25, "targets", board({ ...trigger(altShock), library: [card(41, "Island", { power: null, toughness: null })] }), [
      [0, targets(BEARS_C), 26],
      [1, targets(23), 26],
      [2, { top: [41] }, 26],
    ]),
    node(26, "priority", board(withSoldier(altShock, 60)), [[0, pass, 27]]),
    attackers(27, withSoldier(altShock, 60), [28, 29], 15),
    node(28, "end", board(settled(withSoldier(altShock, 60), 20))),
    node(29, "end", board(settled(withSoldier(altShock, 60), 18))),
    node(30, "end", board(settled({}, 20))),
    node(31, "end", board(settled({}, 18))),
    attackers(32, afterShock, [33, 34]),
    node(33, "end", board(settled(afterShock, 20))),
    node(34, "end", board(settled(afterShock, 18))),
    attackers(35, withSoldier(afterShock, 60), [37, 38], 14),
    attackers(36, withSoldier(afterShock, 61), [39, 42], 43),
    node(37, "end", board(settled(withSoldier(afterShock, 60), 20))),
    node(38, "end", board(settled(withSoldier(afterShock, 60), 18))),
    node(39, "end", board(settled(withSoldier(afterShock, 61), 20))),
    damageNode(43, afterShock, 61, 19),
    node(42, "end", board(settled(withSoldier(afterShock, 61), 18))),
    // Mountain A played, then pass: Shock never cast.
    attackers(45, { mountains: [land(11), land(1)], hand: [land(2), shockCard()] }, [46, 47]),
    node(46, "end", board(settled({ mountains: [land(11), land(1)], hand: [land(2), shockCard()] }, 20))),
    node(47, "end", board(settled({ mountains: [land(11), land(1)], hand: [land(2), shockCard()] }, 18))),
    // Shock at Bears A or B: just far enough to show the chosen target on the stack and its result.
    ...shockAt(48, BEARS_A, { mountains: [tapped(11)], hand: [land(1), land(2)] }),
    ...shockAt(50, 5, { mountains: [tapped(11)], hand: [land(1), land(2)] }),
    ...shockAt(52, BEARS_A, { mountains: [tapped(11), land(1)], hand: [land(2)] }),
    ...shockAt(54, 5, { mountains: [tapped(11), land(1)], hand: [land(2)] }),
    // The expert's line with the other Mountain tapped: differs from 20 only in which Mountain is tapped.
    node(44, "end", board(endOf(altShock))),
  ],
  {
    // Mountain A, Shock at Bears C, pay with Mountain 11, resolve, cast the Adventure creature, resolve, its trigger
    // at Bears C, pass to combat, attack with Bears A and Giant, Giant's 4 damage to Bears C, end turn.
    expert_path: [1, 0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0],
    held_up: [],
    cards: {
      "Grizzly Bears": info("Grizzly Bears"),
      Giant: info("Giant", "4", "4"),
      Elk: info("Elk"),
      Shock: { ...info("Shock"), power: [""], toughness: [""] },
      Mountain: { ...info("Mountain"), land: true },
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
