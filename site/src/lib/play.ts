import { blocksStep, decisions, realBlocks } from "./compare";
import { steps as notes } from "./events";
import type { Option, Puzzle, PuzzleNode, RunStep, StackItem, View, ViewCard } from "./puzzle";
import { cardName, find, firingText, phaseStep, possessive, SEATS, STEPS, top, ZONES } from "./text";
import { nodesOf } from "./walk";

export type { Diff, RunStep } from "./puzzle";

// A step's view is the one before it with the diff's keys replaced, so the stored form stays small. A bare ID is a card
// unchanged from `before`, looked up across both players' zones, library included: a node's state keeps named library
// cards. Mirrors pipeline/src/wtp/puzzle.py `apply_step`.
export function applyStep(before: View, s: RunStep): View {
  const known = new Map<number, ViewCard>(SEATS.flatMap((seat) => ZONES.flatMap((zone) => before[seat][zone])).map((c) => [c.id, c]));
  const { expert: _e, opponent: _o, ...top } = s.diff;
  const out: View = { ...before, ...top };
  for (const seat of SEATS) {
    const { hand, battlefield, graveyard, exile, ...whole } = s.diff[seat] ?? {};
    const zones = Object.entries({ hand, battlefield, graveyard, exile }).flatMap(([zone, list]) =>
      list ? [[zone, list.map((c) => (typeof c === "number" ? known.get(c) ?? fail(c) : c))]] : [],
    );
    out[seat] = { ...before[seat], ...whole, ...Object.fromEntries(zones) };
  }
  return out;
}

function fail(id: number): never {
  throw new Error(`a step names card ${id}, which the view before it lacks`);
}

// `edge` is the path position of the option the frame belongs to (-1: the root's own run). `final` is a node's own
// state: a merged node's view may come from another run with other IDs, so it is never derived from the steps. `merged`
// are the steps absorbed into this frame (see `absorbed`), in order: pausesAfter and Board's upNext read them so a
// boundary or an opponent's targeted play that shares a frame still counts.
export type Frame = { view: View; step?: RunStep; edge: number; final: boolean; merged?: RunStep[] };

const optionAt = (n: PuzzleNode, index: number): Option | undefined => n.options.find((o) => o.index === index);

// Boards are compared as JSON, which is safe because applyStep's spreads keep key order and node states are never compared.
// The phase is left out because a step into an empty upkeep changes nothing the player could see.
const sameBoard = (a: View, b: View) => JSON.stringify({ ...a, phase: "" }) === JSON.stringify({ ...b, phase: "" });

// A step with the boards around it. `prev` is the board the step was applied to: the step before it in its edge, else the
// edge's source node.
type Entry = { step: RunStep; view: View; prev: View; edge: number; next?: RunStep };

function entries(p: Puzzle, path: number[]): Entry[] {
  const nodes = nodesOf(p, path);
  const out: Entry[] = [];
  const run = (source: View, steps: RunStep[] = [], edge: number) => {
    let view = source;
    steps.forEach((step, j) => {
      const prev = view;
      out.push({ step, view: (view = applyStep(view, step)), prev, edge, next: steps[j + 1] });
    });
  };
  if (p.root_start) run(p.root_start, p.root_steps, -1);
  for (let i = 0; i < path.length; i++) run(nodes[i].state, optionAt(nodes[i], path[i])?.steps, i);
  return out;
}

// No frame of its own, so no beat: a phase or end-of-combat step that changes nothing else (the ladder moves with the
// next frame), and any step a trigger follows in its edge (a trigger shows with its cause). The log keeps their lines.
const absorbed = ({ step, view, prev, next }: Entry) => next?.kind === "trigger" || ((step.kind === "phase" || step.kind === "combat_end") && sameBoard(view, prev));

// `owner[i]` is the index of the frame entry i shows with: its own if kept, else the next kept one.
function build(p: Puzzle, path: number[]) {
  const list = entries(p, path);
  const fs: Frame[] = p.root_start ? [{ view: p.root_start, edge: -1, final: false }] : [];
  const owner: number[] = [];
  let merged: RunStep[] = [];
  for (const e of list) {
    owner.push(fs.length);
    if (absorbed(e)) {
      merged.push(e.step);
      continue;
    }
    fs.push({ view: e.view, step: e.step, edge: e.edge, final: false, ...(merged.length && { merged }) });
    merged = [];
  }
  fs.push({ view: nodesOf(p, path).at(-1)!.state, edge: path.length - 1, final: true, ...(merged.length && { merged }) });
  return { fs, list, owner };
}

// The frames of path positions `from` on: each edge's step views from that edge's source node, then the last node.
// Always built from the root and cut, so they are exactly the tail of `frames(p, path, 0)`, `merged` included: a step
// merged at the end of an edge before `from` stays with the frame that absorbed it.
// Intermediate nodes (a payment the site chose, a targets node) give none: no player acts there, and the next edge's
// steps start from that node's state anyway. `from` 0 adds the root's run first.
export const frames = (p: Puzzle, path: number[], from: number): Frame[] => build(p, path).fs.filter((f) => !from || f.final || f.edge >= from);

const BOUNDARY = new Set<string>(["phase", "attackers", "blockers", "damage"]);

const opponentPlay = (s: RunStep) => (s.kind === "cast" || s.kind === "trigger") && (s.player ?? s.fired?.player) === "opponent";

// The boundary a frame carries, by a step merged into it (earlier) or its own. A merged phase step counts only when it
// changed something besides the phase (a draw, a beginning-of-combat trigger followed it): that phase keeps its beat. One
// that changed nothing else never does; its diff holds only the phase. Board's Continue names it.
export const boundaryStep = ({ step, merged = [] }: Frame): RunStep | undefined =>
  merged.find((s) => BOUNDARY.has(s.kind) && (s.kind !== "phase" || Object.keys(s.diff).some((k) => k !== "phase"))) ?? (step && BOUNDARY.has(step.kind) ? step : undefined);

// A merged step's own view is gone, so its stack is the diff's.
const opponentTargets = ({ step: s, view, merged = [] }: Frame) =>
  (!!s && opponentPlay(s) && !!top(view)?.targets.length) || merged.some((m) => opponentPlay(m) && !!m.diff.stack?.[0]?.targets.length);

// Whether playback holds on frame k (a node's own pause is not asked here: it always stops). The last stop is found by
// replaying the rule from the first frame. A run that begins with a step starts from a board `fs` doesn't hold (the node
// before it), so `start` is that board; without it the first pause is never skipped. A run from `root_start` begins at its own board.
export function pausesAfter(fs: Frame[], k: number, start?: View): boolean {
  let last = start ?? (fs[0].step ? undefined : fs[0].view);
  for (let j = 0; ; j++) {
    const stop = !!((fs[j + 1] && boundaryStep(fs[j + 1])) || opponentTargets(fs[j])) && !(last && sameBoard(fs[j].view, last));
    if (j === k) return stop;
    if (stop) last = fs[j].view;
  }
}

export type Line = { text: string; heading?: boolean };

const SIMULATED = "Blocks simulated by Forge's AI: the real opponent never faced this board";
const AI_CHOSE = " (simulated by Forge's AI)";

// The host card is on the stack or gone by the step's end, so it is looked up in the view before too.
const hostName = (id: number, ...views: View[]) => views.map((v) => find(v, id)?.card.name).find(Boolean);
const host = (id: number, ...views: View[]) => hostName(id, ...views) ?? `#${id}`;

const phaseName = (phase: string) => STEPS[phaseStep(phase)]?.arena ?? phase;
const END_COMBAT = phaseStep("COMBAT_END");

// "a, b and c": the last target joins with "and".
const joinAnd = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs.join(""));
const onTargets = (names: string[]) => (names.length ? ` on ${joinAnd(names)}` : "");

// A target the cast's cost removed (a sacrificed token, legal: targets are chosen before costs) is gone from the cast
// step's own view, so the names come from the earliest view that still has the card, never as an ID.
const nameIn = (id: number | string, ...views: View[]) => cardName(views.find((v) => find(v, id)) ?? views[0], id);

const targetsOf = (v: View, ...before: View[]) => onTargets((top(v)?.targets ?? []).map((id) => nameIn(id, v, ...before)));

// The stack item a resolve took off: the top-most one of `prev` (the board the step was applied to) that `view` lacks.
// Matched by name and controller, so a duplicate of the same card on the stack removes only one.
function removed(prev: View, view: View): StackItem | undefined {
  const rest = [...view.stack];
  return prev.stack.find((it) => {
    const i = rest.findIndex((r) => r.name === it.name && r.controller === it.controller);
    if (i >= 0) rest.splice(i, 1);
    return i < 0;
  });
}

// `keepEnd`: whether an end-of-combat step has a line (see logLines). A resolve is named by the stack item that left,
// not by its host card: an Adventure's host is already in exile, and a trigger's host may be gone, so the host card is
// only the fallback, and the generic noun the last: the line never shows an ID.
function stepLine(s: RunStep, prev: View, view: View, o: Option | undefined, keepEnd: boolean): Line | undefined {
  // A cast's object is the stack's top: the card has left every zone, and a targets edge's own view may not hold it.
  const name = () => (s.player !== "opponent" && o?.label.action === "cast" && o.label.card === s.card && o.label.face) || top(view)?.name || host(s.card!, prev, view);
  switch (s.kind) {
    case "cast": {
      const opp = s.player === "opponent";
      const what = s.ability ? `${opp ? "activates" : "activate"} ${possessive(name())} ability` : `${opp ? "casts" : "cast"} ${name()}`;
      return { text: `${opp ? "The opponent" : "You"} ${what}${targetsOf(view, prev)}` };
    }
    case "trigger": return { text: firingText(s.fired!) };
    case "resolve": {
      const item = removed(prev, view);
      const n = item?.name ?? hostName(s.card!, prev, view);
      const generic = s.ability ? "An ability" : s.trigger ? "A trigger" : "A spell";
      if (s.countered) return { text: `${n ?? generic} is countered` };
      if (s.fizzled) return { text: `${n ?? generic} doesn't resolve (no legal target${(item?.targets.length ?? 0) > 1 ? "s" : ""})` };
      return { text: `${n ? (s.ability ? `${possessive(n)} ability` : s.trigger ? `${possessive(n)} trigger` : n) : generic} resolves` };
    }
    case "damage": return { text: s.first_strike ? "First-strike damage" : "Combat damage" };
    case "combat_end": return keepEnd ? { text: "End of combat" } : undefined;
    case "phase": return { text: phaseName(s.phase ?? view.phase), heading: true };
  }
}

// Between the cast choice and the spell reaching the stack Forge asks for targets (one node per choice: Meager Meal
// takes a creature, then a player), a sacrificed or tapped cost, and payment.
const asking = (n: PuzzleNode) => ["targets", "cost", "payment"].includes(n.kind);

// A cast's line comes once, on the last edge of the cast: the edge out of the priority node, then one edge per node
// asked. It is left to the cast step when an edge of the cast holds one, which also keeps it before the triggers it caused.
// Targets are the option's own, else those chosen at the targets nodes on the path. They are read from the option on
// the path: an instant's repeat on every priority node that offers the cast.
function castLine(nodes: PuzzleNode[], path: number[], i: number): string[] {
  if (i + 1 < path.length && asking(nodes[i + 1])) return [];
  let from = i;
  while (from > 0 && asking(nodes[from])) from--;
  const o = optionAt(nodes[from], path[from]);
  const chain = path.slice(from, i + 1).map((x, j) => optionAt(nodes[from + j], x));
  if (o?.label.action !== "cast" || chain.some((c) => c?.steps?.[0]?.kind === "cast")) return [];
  const [ids, v] = o.targets ? [o.targets, nodes[from].state] : [chain.slice(1).flatMap((c) => (c?.label.targets as (number | string)[] | undefined) ?? []), nodes[i].state];
  return [`You cast ${o.label.face ?? find(nodes[from].state, o.label.card!)?.card.name}${onTargets(ids.map((id) => nameIn(id, v, nodes[from].state, nodes[i].state)))}`];
}

// An edge with no steps (a choice, a payment) keeps the log 4a built from its two nodes. An attack's triggers go on the
// stack once attackers are declared, before blocks; any other step's fire after it. Forge asks for a cast's targets
// before the spell is on the stack, so the cast step can sit on a targets edge after: then that step says "cast".
function plainEdge(nodes: PuzzleNode[], path: number[], i: number, simulated: number): string[] {
  const o = optionAt(nodes[i], path[i]);
  const { attacks, combat, rest } = notes(nodes[i].state, nodes[i + 1].state, { attackers: o?.label.attackers, blocks: o?.blocks, cast: o?.label.action === "cast" ? o.label.card : undefined, ending: nodes[i + 1].kind === "end" });
  const fired = (o?.fired ?? []).map(firingText);
  const attack = !!o?.label.attackers?.length;
  return [...castLine(nodes, path, i), ...attacks, ...(attack ? fired : []), ...combat, ...(i === simulated ? [SIMULATED] : []), ...rest, ...(attack ? [] : fired)];
}

const lines = (texts: string[]): Line[] => texts.map((text) => ({ text }));

// The log in event order for the whole walk. Each frame owns the lines of its step and of the steps merged into it, so
// playback can reveal them one frame at a time (`cut`: the run from path position `from` is shown up to its frame `i`,
// counted in the frames `frames` returns; what came before it is shown whole). An edge with steps logs from them; one
// without logs as 4a, with the next frame, which is where its result first shows. A step edge's notes between its last
// step and its child node follow that step.
// An end-of-combat line is kept only when something follows it there: a step that is not a phase, or the run stopping
// at a node in that step.
export function logLines(p: Puzzle, path: number[], cut?: { from: number; i: number }): Line[] {
  const nodes = nodesOf(p, path);
  const { fs: all, list, owner } = build(p, path);
  const attack = decisions(p, path).find((d) => d.kind === "attack");
  const simulated = attack && realBlocks(p, path) === false ? blocksStep(nodes, attack) : -1;
  const optionOf = (edge: number) => (edge < 0 ? undefined : optionAt(nodes[edge], path[edge]));
  // The AI's choices read as simulated once the walk has left the expert's line.
  const offLine = (edge: number) => path.slice(0, edge + 1).some((x, j) => x !== p.expert_path[j]);

  const stepLines = ({ step: s, view, prev, edge, next }: Entry): Line[] => {
    const o = optionOf(edge);
    const n = notes(prev, view, {
      attackers: s.kind === "attackers" ? view.combat.map((c) => c.attacker) : [],
      blocks: s.kind === "blockers" ? o?.blocks ?? Object.fromEntries(view.combat.map((c) => [c.attacker, c.blockers])) : {},
      cast: (s.kind === "cast" || s.kind === "resolve") && o?.label.action === "cast" ? o.label.card : undefined,
    });
    const line = stepLine(s, prev, view, o, next ? next.kind !== "phase" : phaseStep(nodes[edge + 1].state.phase) === END_COMBAT);
    const head = s.kind === "attackers" ? lines(n.attacks) : s.kind === "blockers" ? lines(n.combat) : line ? [line] : [];
    if (s.ai_chose && head.length && offLine(edge)) head[0] = { ...head[0], text: head[0].text + AI_CHOSE };
    return [...head, ...(edge === simulated && s.kind === "blockers" ? lines([SIMULATED]) : []), ...lines(n.rest)];
  };

  // Chronological, each segment tagged with the frame it shows with; `edge` marks 4a's lines for an edge without steps.
  const segments: { k: number; lines: Line[]; edge?: number }[] = [];
  for (let e = -1; e < path.length; e++) {
    const mine = list.flatMap((x, i) => (x.edge === e ? [i] : []));
    if (mine.length) {
      mine.forEach((i) => segments.push({ k: owner[i], lines: stepLines(list[i]) }));
      const last = mine[mine.length - 1];
      const rest = notes(list[last].view, nodes[e + 1].state, { ending: nodes[e + 1].kind === "end" }).rest;
      segments.push({ k: e === path.length - 1 ? all.length - 1 : owner[last], lines: lines(rest) });
    } else if (e >= 0) {
      const k = all.findIndex((f) => f.edge > e);
      segments.push({ k: k < 0 ? all.length - 1 : k, lines: lines(plainEdge(nodes, path, e, simulated)), edge: e });
    }
  }

  const from = cut?.from ?? 0;
  const shown = cut ? all.length - frames(p, path, cut.from).length + cut.i : all.length - 1;
  return segments.filter((g) => g.k <= shown || (g.edge ?? from) < from).flatMap((g) => g.lines);
}

// Milliseconds per step. Normal is the default; the choice is session state in App, never stored.
export const SPEEDS = { Slow: 1000, Normal: 500, Fast: 300 };
export type Speed = keyof typeof SPEEDS;
