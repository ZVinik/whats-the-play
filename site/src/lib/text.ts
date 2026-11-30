import type { Firing, Label, Option, Puzzle, PuzzleNode, StackItem, View, ViewCard } from "./puzzle";

// The site holds no rules: this only words what the puzzle file says. Display and comparison read the same
// words, so a change here changes what counts as "the same play" (see cardKey and describeKey).

export const ZONES = ["hand", "battlefield", "graveyard", "exile", "library"] as const;
export const SEATS = ["expert", "opponent"] as const;
export type Seat = (typeof SEATS)[number];
export type Zone = (typeof ZONES)[number];
type Id = number | string;
type Found = { card: ViewCard; seat: Seat; zone: Zone };

export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// IDs are unique within one view only, so every lookup goes through the view it came from.
const indexes = new WeakMap<View, Map<number, Found>>();

// Forge pushes onto the front of its stack, so `stack[0]` is the top (the item that resolves next). Never read `.at(-1)`.
export const top = (v: View) => v.stack[0];

// What a stack item is, when it isn't a plain spell: the long form heads play's stack list and the lane's tooltip, the
// short one fits the split boards' narrow lane. A copied ability (Strionic Resonator) is still an ability, so its kind
// wins and only the long form adds "(copy)".
export function stackKind(item: StackItem): { long: string; short: string } | null {
  if (item.trigger) return { long: "Triggered ability", short: "Trigger" };
  if (item.ability) return { long: "Activated ability", short: "Activated" };
  return item.copy ? { long: "Copy", short: "Copy" } : null;
}

export const stackName = (item: StackItem) => {
  const kind = stackKind(item);
  const name = noToken(item.name);
  if (!kind) return name;
  return kind.long === "Copy" ? `Copy of ${name}` : `${kind.long}${item.copy ? " (copy)" : ""}: ${name}`;
};

export function find(view: View, id: Id): Found | undefined {
  let byId = indexes.get(view);
  if (!byId) {
    byId = new Map();
    for (const seat of SEATS) for (const zone of ZONES) for (const card of view[seat][zone]) byId.set(card.id, { card, seat, zone });
    indexes.set(view, byId);
  }
  return typeof id === "number" ? byId.get(id) : undefined;
}

// Forge names an unnamed token "<Type> Token"; the card on the table is just the type, so one token is named one way
// everywhere (cardKey builds on this, so both sides of a comparison strip alike).
const NO_TOKEN = / Token$/;
export const noToken = (name: string) => name.replace(NO_TOKEN, "");

// A planeswalker's ability as the player reads it: "-3: Draw a card." is "−3, draw a card". The cost is a loyalty change the
// views also show as a counter, so the activation's line says this instead. Reminder text is dropped; null for any other cost.
export function loyaltyText(ability: string): string | null {
  const m = /^([+\-−]?(?:\d+|X)): (.+)$/.exec(ability);
  if (!m) return null;
  const effect = m[2].replace(/\s*\([^)]*\)/g, "").trim().replace(/\.$/, "");
  if (!effect) return null;
  return `${m[1].replace("-", "−")}, ${effect[0].toLowerCase()}${effect.slice(1)}`;
}

// An unknown ID stays visible as #id, so a bad label is noticed rather than hidden. `seatless` is the Reveal's voice, which
// names the player's own cards plainly and the player "yourself" (the table says who by its You and Expert columns); it is a
// flag, not a rewrite of finished text, so a card named "Your Hoard" keeps its name.
export function cardName(view: View, id: Id, seatless = false): string {
  if (id === "expert") return seatless ? "yourself" : "you";
  if (id === "opponent") return "the opponent";
  const f = find(view, id);
  if (!f) return `#${id}`;
  if (f.card.hidden || !f.card.name) return "a hidden card";
  const name = f.card.token ? noToken(f.card.name) : f.card.name;
  return f.seat === "expert" ? (seatless ? name : `your ${name}`) : `the opponent's ${name}`;
}

// A name ending in s takes a bare apostrophe ("Sentries' trigger"). Every log and prompt possessive of a card name goes through here.
export const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

export const firingText = (f: Firing, seatless = false) => `${f.player === "expert" ? (seatless ? "" : "Your ") : "The opponent's "}${possessive(noToken(f.card))} trigger`;

const plain = (view: View, id: Id) => { const c = find(view, id)?.card; return c?.name ? (c.token ? noToken(c.name) : c.name) : cardName(view, id); };

export function printedPT(p: Puzzle, card: ViewCard): [string, string] | null {
  const info = card.name ? p.cards[card.name] : undefined;
  const face = info ? info.names.indexOf(card.name!) : -1;
  return info && face >= 0 && info.power[face] ? [info.power[face], info.toughness[face]] : null;
}

// A land's chosen color as the card's mark says it. The view shows the color of any Room in play, to both players; color_given
// (docs/puzzle-format.md) adds that the record may not have shown it, and names the Rooms played on the puzzle turn, which
// the root view lacks: there the solver is given the color, never asked, so it isn't graded.
export function colorMark(p: Puzzle, card: ViewCard): string | null {
  const given = p.color_given?.find((g) => g.card === card.id);
  const color = card.chosen_colors?.length ? card.chosen_colors.map(cap).join(", ") : given && cap(given.color);
  if (!color) return null;
  const start = p.nodes.find((n) => n.id === p.root)?.state.expert.battlefield.some((c) => c.id === card.id);
  if (given && !start) return `Color set for you: ${color} (not graded)`;
  return `Chosen color: ${color}${given && !given.recorded ? " (not recorded)" : ""}`;
}

// The view gives every non-creature power 0 and toughness 0 (never null), so "has a power" can't mean "is a creature".
export const isCreature = (c: ViewCard) => (c.power ?? 0) !== 0 || (c.toughness ?? 0) !== 0;

// Forge's counter kinds (P1P1, M1M1, LORE) as printed. cardKey uses this too, so both sides of a comparison change alike.
function counterName(kind: string): string {
  const pt = /^([PM])(\d+)\1(\d+)$/.exec(kind);
  const sign = pt?.[1] === "P" ? "+" : "-";
  return pt ? `${sign}${pt[2]}/${sign}${pt[3]}` : kind.toLowerCase();
}

export const counterText = (kind: string, n: number) => (n === 1 ? `${counterName(kind)} counter` : `${n} ${counterName(kind)} counters`);

// Forge-internal keywords that are no printed ability of the card.
const HIDDEN = new Set(["Chapter", "ETBReplacement", "AlternateAdditionalCost", "etbCounter"]);

// Keywords whose argument is a mana cost; any other `Name:N` (Annihilator:2, Toxic:1, Crew:2) takes a plain number.
const COST_KEYWORDS = new Set([
  "Equip", "Flashback", "Ward", "Kicker", "Multikicker", "Cycling", "Madness", "Plot", "Buyback", "Echo", "Evoke", "Morph",
  "Disguise", "Ninjutsu", "Unearth", "Dash", "Bestow", "Embalm", "Eternalize", "Blitz", "Disturb", "Foretell", "Reconfigure",
  "Offspring", "Escape", "Prowl", "Mutate", "Emerge", "Surge", "Spectacle", "Replicate", "Entwine", "Transmute", "Megamorph",
  "Outlast", "Scavenge", "Encore", "Craft",
]);

const symbols = (cost: string) => cost.split(" ").map((s) => `{${s}}`).join("");

// A Forge keyword ("Equip:1", "TypeCycling:Halfling:4") as printed, or null when it is never shown.
export function keywordText(raw: string, cardName: string): string | null {
  const [head, ...args] = raw.split(":");
  if (HIDDEN.has(head)) return null;
  const arg = args.join(":");
  const quality = (a: string) => (a === "CARDNAME" ? cardName : a.toLowerCase());
  const text =
    head === "TypeCycling" && args.length === 2 ? `${args[0]}cycling ${symbols(args[1])}`
    : head === "Enchant" && arg ? `Enchant ${arg.toLowerCase()}`
    : (head === "Protection" || head === "Hexproof") && arg ? `${head} from ${quality(arg)}`
    : COST_KEYWORDS.has(head) && /^[\dWUBRGCX/ ]+$/.test(arg) ? `${head} ${symbols(arg)}`
    : /^\d+$/.test(arg) ? `${head} ${arg}`
    : head;
  return text.replaceAll("CARDNAME", cardName);
}

// The keywords on a card that its printing lacks (granted ones). The oracle names a keyword by Forge's name
// (TypeCycling) or as shown (Halflingcycling), so either matches. A token, or a file written before the oracle listed
// keywords, has nothing to compare with and shows them all.
export function grantedKeywords(p: Puzzle, card: ViewCard): string[] {
  const printed = new Set((card.name ? p.cards[card.name]?.keywords : undefined)?.map((k) => k.toLowerCase()));
  return (card.keywords ?? []).flatMap((raw) => {
    const text = keywordText(raw, card.name ?? "");
    const names = [raw.split(":")[0], text?.split(" ")[0]].map((n) => n?.toLowerCase());
    return text && !names.some((n) => n && printed.has(n)) ? [text] : [];
  });
}

const wrap = (base: string, bits: string[]) => (bits.length ? `${base} (${bits.join(", ")})` : base);

// What a card keeps for the whole turn; cardText and cardKey both start from it.
function lasting(view: View, c: ViewCard, plusOnes = true): string[] {
  const counters = Object.entries(c.counters ?? {})
    .filter(([k, n]) => n > 0 && (plusOnes || counterName(k) !== "+1/+1"))
    .sort()
    .map(([k, n]) => counterText(k, n));
  const attached = SEATS.flatMap((s) => ZONES.flatMap((z) => view[s][z])).filter((x) => x.attached_to === c.id);
  return [...counters, ...attached.map((x) => `attached: ${cardName(view, x.id)}`).sort()];
}

// Also lists keywords the card doesn't print: the view can't tell them from printed ones, and attack matching
// (Task 6a) relies on seeing a granted Flying. Only a permanent has a state worth naming: a card in hand, a graveyard
// or exile is its bare name, so the shared callers (interact.ts, mana.ts, Board's stack key) match it by name there.
export function cardText(p: Puzzle, view: View, id: Id, seatless = false): string {
  const base = cardName(view, id, seatless);
  const found = find(view, id);
  const c = found?.card;
  if (!c || c.hidden || found.zone !== "battlefield") return base;
  const printed = printedPT(p, c);
  const differs = isCreature(c) && (!printed || printed[0] !== String(c.power) || printed[1] !== String(c.toughness));
  return wrap(base, [
    ...(c.tapped ? ["tapped"] : []),
    ...lasting(view, c),
    ...(c.damage ? [`${c.damage} damage`] : []),
    ...(differs ? [`${c.power}/${c.toughness}`] : []),
    ...(c.keywords ?? []).flatMap((k) => keywordText(k, c.name ?? "") ?? []),
  ]);
}

// The planeswalkers an attack can name: the opponent's permanents holding a loyalty counter, in board order.
export const planeswalkers = (v: View): number[] => v.opponent.battlefield.filter((c) => c.counters?.LOYALTY !== undefined).map((c) => c.id);

// An attack option has a planeswalker to name only where the pipeline offered one (`at` on some option of the node), so a board
// without one keeps every text it had before.
export const hasAt = (n: PuzzleNode) => n.options.some((o) => !!o.label.at);

// A planeswalker as the player tells it apart: "Jace (3)". `peers` are the planeswalkers it could be mistaken for. Without
// loyalty a bare name is used unless a peer shares it; two with the same name and loyalty are told by position (#1, #2).
export function defenderName(v: View, id: number, peers: number[], loyalty = true): string {
  const label = (x: number, withLoyalty: boolean) => {
    const c = find(v, x)?.card;
    const name = c?.name ? (c.token ? noToken(c.name) : c.name) : `#${x}`;
    return withLoyalty && c?.counters?.LOYALTY !== undefined ? `${name} (${c.counters.LOYALTY})` : name;
  };
  const withLoyalty = loyalty || peers.some((x) => x !== id && label(x, false) === label(id, false));
  const alike = peers.filter((x) => label(x, withLoyalty) === label(id, withLoyalty));
  return alike.length > 1 ? `${label(id, withLoyalty)} #${alike.indexOf(id) + 1}` : label(id, withLoyalty);
}

// Tapped, damage, P/T and keywords change within a turn (a pump before or after combat), so keying on them would
// grade timing, which 4a never grades.
// `plusOnes` false drops +1/+1 counters, for a board where the real game never recorded which creature got one.
export function cardKey(view: View, id: Id, plusOnes = true): string {
  const c = find(view, id)?.card;
  return !c || c.hidden ? cardName(view, id) : wrap(cardName(view, id), lasting(view, c, plusOnes));
}

// Every step of a turn in order: `bar` labels the board's phase bar, `arena` names the step in the comparison, as
// Arena does. The patterns match Forge's names (COMBAT_DECLARE_ATTACKERS) and the fixture's shorter ones; End combat
// comes before End so COMBAT_END is never read as the end step.
export const STEPS = [
  ["Untap", "Untap", /UNTAP/],
  ["Upkeep", "Upkeep", /UPKEEP/],
  ["Draw", "Draw", /DRAW/],
  ["Main 1", "Main 1", /MAIN1/],
  ["Begin combat", "Beginning of combat", /BEGIN_COMBAT|COMBAT_BEGIN/],
  ["Attackers", "Declare attackers", /DECLARE_ATTACKERS/],
  ["Blockers", "Declare blockers", /DECLARE_BLOCKERS/],
  ["Damage", "Combat damage", /DAMAGE/],
  ["End combat", "End of combat", /COMBAT_END|END_COMBAT/],
  ["Main 2", "Main 2", /MAIN2/],
  ["End", "End step", /END_OF_TURN/],
  ["Cleanup", "Cleanup", /CLEANUP/],
].map(([bar, arena, re]) => ({ bar: bar as string, arena: arena as string, re: re as RegExp }));

export const phaseStep = (phase: string) => STEPS.findIndex((s) => s.re.test(phase));

// The pipeline's timing slots (docs/puzzle-format.md): a play fits a slot, and the order here is turn order. First
// match wins, so first-strike damage is read before plain damage. The patterns accept the same long and short phase
// names as STEPS.
// Must agree with SLOTS in pipeline/src/wtp/matching.py. The texts are joined into lists ("main 1, combat before
// blocks or main 2"), so they hold no commas.
const SLOTS = [
  ["main1", "main 1", /MAIN1/],
  ["before_blocks", "combat before blocks", /BEGIN_COMBAT|COMBAT_BEGIN|DECLARE_ATTACKERS/],
  ["blocks", "combat between blocks and damage", /DECLARE_BLOCKERS/],
  ["first_strike", "combat after first-strike damage", /FIRST_STRIKE/],
  ["after_damage", "combat after damage", /DAMAGE|COMBAT_END|END_COMBAT/],
  ["main2", "main 2", /MAIN2/],
  ["end", "end step", /END_OF_TURN/],
] as const;

export const SLOT_ORDER = SLOTS.map(([slot]) => slot);
export const SLOT_TEXT: Record<string, string> = Object.fromEntries(SLOTS.map(([slot, text]) => [slot, text]));

const COMBAT = ["before_blocks", "blocks", "first_strike", "after_damage"];
const FROM: Record<string, string> = { blocks: " after blocks", first_strike: " after first-strike damage", after_damage: " after damage" };
const UNTIL: Record<string, string> = { before_blocks: " before blocks", blocks: " before damage", first_strike: " before regular damage" };

// Slots in turn order as a list for a note. Adjacent combat slots read as one span named by its bounds ("combat before
// damage"), so a list never repeats "combat". A turn without a first-strike step has no first_strike slot, so its
// absence only splits a span when the step exists.
export function slotList(slots: string[], firstStrike: boolean): string {
  const combat = COMBAT.filter((s) => firstStrike || s !== "first_strike");
  const runs: string[][] = [];
  for (const s of slots) {
    const run = runs.at(-1);
    const i = combat.indexOf(s);
    if (run && i > 0 && combat[i - 1] === run.at(-1)) run.push(s);
    else runs.push([s]);
  }
  const words = runs.map((r) => (r.length === 1 ? SLOT_TEXT[r[0]] : `combat${FROM[r[0]] ?? ""}${UNTIL[r.at(-1)!] ?? ""}`));
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : words[0];
}
// Upkeep and draw have no slot: a play there gets no timing rule.
export const slotOf = (phase: string): string | undefined => SLOTS.find(([, , re]) => re.test(phase))?.[0];

type Ref = (view: View, id: Id) => string;

// Forge's step names (COMBAT_DECLARE_BLOCKERS) and the fixture's shorter ones both match once COMBAT_ is stripped.
const NEXT_STEP: Record<string, string> = {
  DECLARE_ATTACKERS: "blocks",
  DECLARE_BLOCKERS: "damage",
  FIRST_STRIKE_DAMAGE: "damage",
  DAMAGE: "main 2",
  END: "main 2",
};

function pass(v: View): string {
  if (v.stack.length) return `Resolve ${noToken(top(v).name)}`;
  if (v.phase === "MAIN1") return "Go to combat";
  if (v.phase === "MAIN2") return "End turn";
  const next = NEXT_STEP[v.phase.replace(/^COMBAT_/, "")];
  return next ? `Go to ${next}` : "Continue";
}

const asId = (k: string): Id => (/^\d+$/.test(k) ? Number(k) : k);

// "Attack Jace (3) with A, B; the opponent with C". Where the node offers a planeswalker every attacker is placed, so an attack
// at the opponent alone says so; elsewhere the text is the plain "Attack with A, B".
function attackText(ids: number[], at: Record<string, number>, v: View, ref: Ref, n?: PuzzleNode): string {
  const names = (xs: number[]) => xs.map((id) => ref(v, id)).join(", ");
  if (!n || !hasAt(n)) return `Attack with ${names(ids)}`;
  const peers = planeswalkers(v);
  const targets = [...new Set(ids.flatMap((id) => at[id] ?? []))];
  const groups = [...targets.map((w) => [defenderName(v, w, peers), ids.filter((id) => at[id] === w)] as const), ...(ids.some((id) => !(id in at)) ? [["the opponent", ids.filter((id) => !(id in at))] as const] : [])];
  return `Attack ${groups.map(([who, xs]) => `${who} with ${names(xs)}`).join("; ")}`;
}

// Labels differ by node kind (forge-helper/README.md), so the shape is read by which key is present.
// `n` is the node the label belongs to: a cost node's cards are sacrificed and a discard node's discarded. `asked`
// puts a yes/no answer beside its question, for text read away from the panel that asks it.
function render(label: Label, v: View, ref: Ref, n?: PuzzleNode, asked = false): string {
  const l = label as Record<string, any>;
  const names = (ids: Id[]) => ids.map((id) => ref(v, id)).join(", ");
  switch (l.action) {
    case "pass":
      return pass(v);
    case "cast":
      return `Cast ${l.face ?? plain(v, l.card)}`;
    case "play_land":
      return `Play ${plain(v, l.card)}`;
    case "activate":
      return `Activate ${plain(v, l.card)}: ${loyaltyText(l.ability) ?? l.ability}`;
  }
  if (l.targets) return l.targets.length ? `Target ${names(l.targets)}` : "No target";
  if (l.modes) return `Choose: ${l.modes.join("; ")}`;
  if (l.use) return `Pay with ${names(l.use.map((u: { card: number }) => u.card))}${l.float ? ` (float ${l.float.join(", ")})` : ""}`;
  if (l.attackers) return l.attackers.length ? attackText(l.attackers, l.at ?? {}, v, ref, n) : "No attack";
  if (l.assign) return Object.entries(l.assign).map(([id, n]) => `${n} to ${ref(v, asId(id))}`).join(", ");
  if (l.cards) return l.cards.length ? `${{ cost: "Sacrifice", discard: "Discard" }[n?.kind ?? ""] ?? "Choose"} ${names(l.cards)}` : "Choose nothing";
  const piles = ["top", "bottom", "graveyard"].filter((k) => k in l);
  if (piles.length) return piles.map((k, i) => `${i ? k : cap(k)}: ${names(l[k]) || "none"}`).join("; ");
  if ("yes" in l) return `${asked && n ? `${prompt(n)} ` : ""}${l.yes ? "Yes" : "No"}`;
  if ("n" in l) return String(l.n);
  if ("type" in l) return `Choose ${l.type}`;
  if (l.face && l.cost) return `Pay ${l.cost}`;
  if (l.order) return `Order: ${l.order.map((t: { text: string }) => t.text).join(", ")}`;
  if ("counter" in l) return String(l.counter);
  return Object.entries(l).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : x}`).join(", ");
}

// describe takes the puzzle only because cardText needs it for the printed P/T.
export const describe = (o: Option, n: PuzzleNode, p: Puzzle, asked = false, seatless = false) => render(o.label, n.state, (v, id) => cardText(p, v, id, seatless), n, asked);

export const describeKey = (o: Option, n: PuzzleNode) => render(o.label, n.state, cardKey, n);

// A trigger's targets are chosen before it reaches the stack, so its choice names it by the node's `source` (the
// pipeline's firing); a spell's choice names the stack top; anything else gets a generic question.
export function prompt(n: PuzzleNode): string {
  const v = n.state;
  const src = n.source && `${n.source.player === "expert" ? "Your" : "The opponent's"} ${possessive(n.source.card)} trigger`;
  const from = src ?? (top(v) && noToken(top(v).name));
  const of = (ask: string) => (from ? `${from}: ${ask}` : cap(ask));
  switch (n.kind) {
    case "targets":
      return of("choose targets");
    case "confirm":
      return of("pay the cost?");
    case "cost":
      return "Sacrifice which?";
    case "modes":
      return "Choose modes";
    case "trigger_order":
      return "Order triggers";
    case "attackers":
      return "Choose attackers";
    case "payment":
      return "Choose how to pay";
    case "damage": {
      const blocker = Number(Object.keys((n.options[0]?.label.assign as object) ?? {})[0]);
      const attacker = v.combat.find((c) => c.blockers.includes(blocker))?.attacker;
      return attacker === undefined ? "Assign damage" : `Assign ${possessive(plain(v, attacker))} damage`;
    }
    default:
      return `Choose (${n.kind})`;
  }
}

// The five marks the Reveal's graph labels a turn with; combat's steps are one mark, and the untap-to-draw steps another.
export const phaseGroup = (step: number) => (step < 3 ? "Beginning" : step === 3 ? "Main 1" : step < 9 ? "Combat" : step === 9 ? "Main 2" : "End");
