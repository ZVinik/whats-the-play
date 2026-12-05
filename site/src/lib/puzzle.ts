// Types mirror docs/puzzle-format.md (format 2). The site holds no rules: it only reads these shapes.

export type ViewCard = {
  id: number;
  name?: string; // absent on a hidden card
  hidden?: boolean;
  tapped?: boolean;
  sick?: boolean;
  counters?: Record<string, number>;
  attached_to?: number | null;
  damage?: number;
  power?: number | null;
  toughness?: number | null;
  token?: boolean;
  keywords?: string[];
  abilities?: string[]; // kept only on cards with no CardInfo entry
  sampled?: boolean;
  on_adventure?: boolean;
  prepared?: boolean; // a battlefield creature whose spell is castable from it (label: `card` the creature, `face` the spell)
  until_leaves?: number;
  chosen_colors?: string[]; // a land's "choose a color", as Forge writes it (lower case)
};

export type CommandEffect = { id: number; name: string; text: string[]; affects: (number | string)[] };

export type ViewPlayer = {
  life: number;
  lands_played: number;
  pool: string[];
  hand: ViewCard[];
  battlefield: ViewCard[];
  graveyard: ViewCard[];
  exile: ViewCard[];
  library_count: number;
  library: ViewCard[]; // only cards some option label of the node names
  command: CommandEffect[];
};

// A spell has none of the flags. A copy keeps its original's name, so `copy` is all that tells it apart.
export type StackItem = {
  name: string;
  controller: "expert" | "opponent";
  targets: (number | string)[];
  trigger?: true;
  ability?: true;
  copy?: true;
};

export type View = {
  turn: number;
  phase: string;
  active: "expert" | "opponent";
  expert: ViewPlayer;
  opponent: ViewPlayer;
  stack: StackItem[];
  combat: { attacker: number; blockers: number[]; at?: number }[]; // `at`: the planeswalker the attacker is at (absent: the player)
};

// Labels differ by node kind (forge-helper/README.md), so the shape is read where it is used.
// `at` on an attack option: each attacker not at the opponent -> the planeswalker it attacks.
export type Label = { action?: string; card?: number; face?: string; attackers?: number[]; at?: Record<string, number>; [key: string]: unknown };

export type Firing = { player: "expert" | "opponent"; card: string; token?: boolean }; // a trigger that fired after a choice

// A stored step's changes against the view before it (docs/puzzle-format.md): the whole new value of each changed
// key, and a card in a zone list is either its bare ID (unchanged, wherever it was) or its full object.
type ZoneDiff = (number | ViewCard)[];
export type PlayerDiff = Partial<Omit<ViewPlayer, "hand" | "battlefield" | "graveyard" | "exile">> & { hand?: ZoneDiff; battlefield?: ZoneDiff; graveyard?: ZoneDiff; exile?: ZoneDiff };
export type Diff = Partial<Omit<View, "expert" | "opponent">> & { expert?: PlayerDiff; opponent?: PlayerDiff };

// One game event of the run after an option's choice, in order. `kind` and the extra fields are the helper's
// (forge-helper/README.md, Steps).
export type RunStep = {
  kind: "cast" | "trigger" | "resolve" | "deaths" | "attackers" | "blockers" | "damage" | "combat_end" | "phase";
  diff: Diff;
  player?: "expert" | "opponent";
  card?: number;
  fired?: Firing;
  ability?: boolean;
  trigger?: boolean;
  countered?: boolean;
  ai_chose?: boolean;
  fizzled?: boolean;
  cards?: number[];
  first_strike?: boolean;
  phase?: string;
};

// `blocks`: the opponent's declaration made on this edge (every attacker a key, [] = unblocked); `targets`: the cast's own
// targets when Forge chose them without a targets node. Both use the source node's view IDs.
export type Option = { index: number; label: Label; child: number; fired?: Firing[]; blocks?: Record<string, number[]>; targets?: (number | string)[]; steps?: RunStep[] };

export type PuzzleNode = {
  id: number;
  kind: string;
  phase?: string;
  state: View;
  options: Option[];
  held?: string[];
  held_unpriced?: string[];
  source?: Firing; // the trigger a resolution choice belongs to
  alike?: number[][]; // groups of option indexes a player may pick between freely (near-identical cards)
};

export type CardInfo = {
  names: string[];
  faces: string[];
  large: string[];
  land?: boolean; // the face shown is a land (the view has no types)
  power: string[];
  toughness: string[];
  // Optional: files written before these were added lack them.
  keywords?: string[]; // as printed, so the site can show only granted ones
  mana?: string[]; // mana ability lines of every face, e.g. "{T}: Add {G}."
  costs?: string[]; // per face
  instant?: boolean[]; // per face: castable at instant speed (Instant type or Flash)
};

export type Puzzle = {
  format: 2;
  id: string;
  seed: number;
  root: number;
  expert_path: number[];
  uncompared: number[];
  held_up: string[] | null;
  held_detail: string;
  held_unpriced: string[];
  guessed?: string[]; // what the expert's end board guesses; "counter_target" (not a Decision's `guessed`)
  attack_at?: Record<string, number | "player">[]; // every defender map the record fits for the expert's attack, in the attack node's IDs; absent: only the expert's own
  color_given?: { card: number; color: string; recorded: boolean }[]; // a land's "choose a color" the pipeline set for the expert's line; never graded
  timing?: Record<string, string[]>; // expert_path position (as a string) of a cast or activation -> the slots it fits, in turn order
  cards: Record<string, CardInfo>;
  nodes: PuzzleNode[];
  root_start?: View; // the view the root's run starts from, with root_steps after it
  root_steps?: RunStep[];
};

export function loadPuzzle(json: unknown): Puzzle {
  if ((json as { format?: unknown } | null)?.format !== 2) throw new Error("unsupported puzzle format");
  return json as Puzzle;
}

// Fetched files are untrusted: ids and puzzles are only ever rendered as text, and an id is checked before use.
export async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
