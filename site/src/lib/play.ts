import { blocksStep, decisions, realBlocks } from "./compare";
import { steps as notes } from "./events";
import type { Option, Puzzle, PuzzleNode, RunStep, View, ViewCard } from "./puzzle";
import { cardName, find, firingText, phaseStep, SEATS, STEPS, ZONES } from "./text";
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
// state: a merged node's view may come from another run with other IDs, so it is never derived from the steps.
export type Frame = { view: View; step?: RunStep; edge: number; final: boolean };

const optionAt = (n: PuzzleNode, index: number): Option | undefined => n.options.find((o) => o.index === index);

// The frames of path positions `from` on: each edge's step views from that edge's source node, then the last node.
// Intermediate nodes (a payment the site chose, a targets node) give none: no player acts there, and the next edge's
// steps start from that node's state anyway. `from` 0 adds the root's run first.
export function frames(p: Puzzle, path: number[], from: number): Frame[] {
  const nodes = nodesOf(p, path);
  const out: Frame[] = [];
  const run = (view: View, steps: RunStep[] = [], edge: number) => {
    for (const step of steps) out.push({ view: (view = applyStep(view, step)), step, edge, final: false });
  };
  if (from === 0 && p.root_start) {
    out.push({ view: p.root_start, edge: -1, final: false });
    run(p.root_start, p.root_steps, -1);
  }
  for (let i = from; i < path.length; i++) run(nodes[i].state, optionAt(nodes[i], path[i])?.steps, i);
  out.push({ view: nodes[nodes.length - 1].state, edge: path.length - 1, final: true });
  return out;
}

const BOUNDARY = new Set<string>(["phase", "attackers", "blockers", "damage"]);

// Key order matters here: applyStep's spreads keep it, and node states are never compared. Phase aside: a step into an empty upkeep changes nothing the player could see on the board.
const sameBoard = (a: View, b: View) => JSON.stringify({ ...a, phase: "" }) === JSON.stringify({ ...b, phase: "" });

const opponentTargets = ({ step: s, view }: Frame) =>
  (s?.kind === "cast" || s?.kind === "trigger") && (s.player ?? s.fired?.player) === "opponent" && !!view.stack.at(-1)?.targets.length;

// Whether playback holds on frame k (a node's own pause is not asked here: it always stops). The last stop is found by
// replaying the rule from the first frame. A run that begins with a step starts
// from a board `fs` doesn't hold (the node before it): `start` is that board, the last stop before the run, and
// without it the first pause is never skipped. A run that begins at `root_start` starts from that board.
export function pausesAfter(fs: Frame[], k: number, start?: View): boolean {
  let last = start ?? (fs[0].step ? undefined : fs[0].view);
  for (let j = 0; ; j++) {
    const next = fs[j + 1]?.step?.kind;
    const stop = !!((next && BOUNDARY.has(next)) || opponentTargets(fs[j])) && !(last && sameBoard(fs[j].view, last));
    if (j === k) return stop;
    if (stop) last = fs[j].view;
  }
}

export type Line = { text: string; heading?: boolean };

const SIMULATED = "Blocks simulated by Forge's AI: the real opponent never faced this board";
const AI_CHOSE = " (simulated by Forge's AI)";

// The host card is on the stack or gone by the step's end, so it is looked up in the view before too.
const host = (id: number, ...views: View[]) => views.map((v) => find(v, id)?.card.name).find(Boolean) ?? `#${id}`;

const phaseName = (phase: string) => STEPS[phaseStep(phase)]?.arena ?? phase;

const targetsOf = (v: View) => {
  const on = (v.stack.at(-1)?.targets ?? []).map((id) => cardName(v, id)).join(", ");
  return on ? ` on ${on}` : "";
};

function stepLine(s: RunStep, prev: View, view: View, o?: Option): Line | undefined {
  // A cast's object is the stack's top: the card has left every zone, and a targets edge's own view may not hold it.
  const name = () => (s.player !== "opponent" && o?.label.action === "cast" && o.label.card === s.card && o.label.face) || view.stack.at(-1)?.name || host(s.card!, prev, view);
  switch (s.kind) {
    case "cast": {
      const opp = s.player === "opponent";
      const what = s.ability ? `${opp ? "activates" : "activate"} ${name()}'s ability` : `${opp ? "casts" : "cast"} ${name()}`;
      return { text: `${opp ? "The opponent" : "You"} ${what}${targetsOf(view)}` };
    }
    case "trigger": return { text: firingText(s.fired!) };
    case "resolve": {
      const n = host(s.card!, prev, view);
      if (s.countered) return { text: `${n} is countered` };
      if (s.fizzled) return { text: `${n} doesn't resolve (no legal target)` };
      return { text: `${n}${s.ability ? "'s ability" : s.trigger ? "'s trigger" : ""} resolves` };
    }
    case "damage": return { text: s.first_strike ? "First-strike damage" : "Combat damage" };
    case "combat_end": return { text: "End of combat" };
    case "phase": return { text: phaseName(s.phase ?? view.phase), heading: true };
  }
}

// A cast's targets are the option's own, else those chosen at the next targets node on the path. They are read from the
// option on the path: an instant's repeat on every priority node that offers the cast.
function castLine(nodes: PuzzleNode[], path: number[], i: number, o?: Option): string[] {
  if (o?.label.action !== "cast") return [];
  const next = nodes[i + 1];
  const chosen = next?.kind === "targets" ? (optionAt(next, path[i + 1])?.label.targets as (number | string)[] | undefined) : undefined;
  const [ids, v] = o.targets ? [o.targets, nodes[i].state] : [chosen ?? [], next?.state ?? nodes[i].state];
  const on = ids.map((id) => cardName(v, id)).join(", ");
  return [`You cast ${o.label.face ?? find(nodes[i].state, o.label.card!)?.card.name}${on ? ` on ${on}` : ""}`];
}

// An edge with no steps (a choice, a payment) keeps the log 4a built from its two nodes. An attack's triggers go on the
// stack once attackers are declared, before blocks; any other step's fire after it. Forge asks for a cast's targets
// before the spell is on the stack, so the cast step can sit on the targets edge after: then that step says "cast".
function plainEdge(nodes: PuzzleNode[], path: number[], i: number, simulated: number): string[] {
  const o = optionAt(nodes[i], path[i]);
  const { attacks, combat, rest } = notes(nodes[i].state, nodes[i + 1].state, { attackers: o?.label.attackers, blocks: o?.blocks, cast: o?.label.action === "cast" ? o.label.card : undefined, ending: nodes[i + 1].kind === "end" });
  const fired = (o?.fired ?? []).map(firingText);
  const attack = !!o?.label.attackers?.length;
  const castStep = optionAt(nodes[i + 1], path[i + 1])?.steps?.[0]?.kind === "cast";
  return [...(castStep ? [] : castLine(nodes, path, i, o)), ...attacks, ...(attack ? fired : []), ...combat, ...(i === simulated ? [SIMULATED] : []), ...rest, ...(attack ? [] : fired)];
}

const lines = (texts: string[]): Line[] => texts.map((text) => ({ text }));

// The log in event order for the whole walk. Each frame owns the lines of its step, so playback can reveal them one
// frame at a time (`cut`: the run from path position `from` is shown up to its frame `i`; what came before it is
// shown whole). An edge with steps logs from them; one without logs as 4a, in the chunk of the next frame, which is
// where its result first shows. A step edge's notes between its last step and its child node follow its last frame.
export function logLines(p: Puzzle, path: number[], cut?: { from: number; i: number }): Line[] {
  const nodes = nodesOf(p, path);
  const all = frames(p, path, 0);
  const attack = decisions(p, path).find((d) => d.kind === "attack");
  const simulated = attack && realBlocks(p, path) === false ? blocksStep(nodes, attack) : -1;
  const chunks = all.map(() => ({ before: [] as { edge: number; lines: Line[] }[], own: [] as Line[] }));
  const source = (edge: number) => (edge < 0 ? p.root_start! : nodes[edge].state);
  const optionOf = (edge: number) => (edge < 0 ? undefined : optionAt(nodes[edge], path[edge]));
  // The AI's choices read as simulated once the walk has left the expert's line.
  const offLine = (edge: number) => path.slice(0, edge + 1).some((x, j) => x !== p.expert_path[j]);

  all.forEach((f, k) => {
    const s = f.step;
    if (!s) return;
    const prev = all[k - 1]?.edge === f.edge ? all[k - 1].view : source(f.edge);
    const o = optionOf(f.edge);
    const n = notes(prev, f.view, {
      attackers: s.kind === "attackers" ? f.view.combat.map((c) => c.attacker) : [],
      blocks: s.kind === "blockers" ? o?.blocks ?? Object.fromEntries(f.view.combat.map((c) => [c.attacker, c.blockers])) : {},
      cast: (s.kind === "cast" || s.kind === "resolve") && o?.label.action === "cast" ? o.label.card : undefined,
    });
    const line = stepLine(s, prev, f.view, o);
    const head = s.kind === "attackers" ? lines(n.attacks) : s.kind === "blockers" ? lines(n.combat) : line ? [line] : [];
    if (s.ai_chose && head.length && offLine(f.edge)) head[0] = { ...head[0], text: head[0].text + AI_CHOSE };
    chunks[k].own.push(...head, ...(f.edge === simulated && s.kind === "blockers" ? lines([SIMULATED]) : []), ...lines(n.rest));
  });

  for (let e = -1; e < path.length; e++) {
    const mine = all.flatMap((f, k) => (f.edge === e && !f.final ? [k] : []));
    if (e < 0 && !mine.length) continue;
    if (mine.length) {
      const last = mine[mine.length - 1];
      const ending = nodes[e + 1].kind === "end";
      chunks[e === path.length - 1 ? all.length - 1 : last].own.push(...lines(notes(all[last].view, nodes[e + 1].state, { ending }).rest));
    } else {
      const k = all.findIndex((f) => f.edge > e);
      chunks[k < 0 ? all.length - 1 : k].before.push({ edge: e, lines: lines(plainEdge(nodes, path, e, simulated)) });
    }
  }

  const from = cut?.from ?? 0;
  const shown = cut ? all.length - frames(p, path, cut.from).length + cut.i : all.length - 1;
  return chunks.flatMap((c, k) => [...c.before.filter((b) => k <= shown || b.edge < from).flatMap((b) => b.lines), ...(k <= shown ? c.own : [])]);
}

// Milliseconds per step. Normal is the default; the choice is session state in App, never stored.
export const SPEEDS = { Slow: 1600, Normal: 1000, Fast: 500 };
export type Speed = keyof typeof SPEEDS;
