import { blockKey, compare, decisions, endKey, type Decision, type Row } from "./compare";
import { AI_CHOSE, boundaryStep, frames, logLines, pausesAfter, type Frame } from "./play";
import type { Puzzle, PuzzleNode } from "./puzzle";
import { cap, cardKey, describeKey, phaseStep, possessive, slotOf, SLOT_ORDER, STEPS } from "./text";
import { forced, nodesOf } from "./walk";

export type Pause = "step" | "hold" | "stop";
// `at`: on the board of a node where the line decides, that node's path position. `decision`: the path position of
// the decision whose run this frame plays (undefined in the opening). `caption`: "What happened" lines new at this frame.
// `said`: the same lines in the Reveal's seatless voice (built from the source, see cardName), which the table's chips and the
// graph's hover read; the play page's own wording stays in `caption`. `folded`: how many leading `said` lines came from a
// choice's decision board folded into this resolution frame (see `folds`), which `rowSaid` reads the choice's lines from.
export type LineFrame = Frame & { at?: number; decision?: number; pause: Pause; caption: string[]; said: string[]; folded?: number };

const texts = (ls: { text: string; heading?: boolean }[]) => ls.filter((l) => !l.heading).map((l) => l.text);

// The one rewrite the seatless voice needs after the names: a leading "You <verb>" reads as what the side did. The present
// forms of the log's cast and activate lines become past; the rest are past already.
const PAST: Record<string, string> = { activate: "Activated", cast: "Cast", play: "Played" };
export const seatless = (line: string) => line.replace(/^You (\w+)/, (_, verb: string) => PAST[verb] ?? cap(verb));

// Forge takes a spell's targets and costs (and a trigger's target) before it stacks the spell, so those nodes show a board
// with the card gone from the hand and the stack no taller than the node before it had: a limbo no player saw. They end no
// run; the cast frame answers them. Compared with the node before, not with empty, because a trigger's target can be
// chosen while another item waits on the stack.
const casting = (nodes: PuzzleNode[], i: number) => (nodes[i].kind === "targets" || nodes[i].kind === "cost") && nodes[i].state.stack.length <= (nodes[i - 1]?.state.stack.length ?? 0);

// A choice made while an item resolves (a discard, a scry, a "choose" at a node whose stack holds the item) is no moment of its
// own in the Reveal: what the player saw is the draw, the choice and the rest of the resolution as one step. Its decision
// board's frame folds into the resolution frame that follows, which keeps the board's `at` (the row note, the stop) and
// takes its lines first. Only the item on top of the stack resolves next, so the next frame's stack must be the choice's minus its top: a choice made under another item, or as a spell goes on the stack, stays its own beat. A spell's or trigger's targets are `casting`, not a resolution, and stay. Play mode is untouched.
function folds(out: LineFrame[], nodes: PuzzleNode[]): LineFrame[] {
  return out.flatMap((f, j) => {
    const next = out[j + 1];
    const choice = f.at !== undefined && f.folded === undefined && !["priority", "attackers", "damage", "trigger_order", "payment", "cost", "targets", "end"].includes(nodes[f.at].kind);
    const stack = nodes[f.at ?? 0].state.stack;
    const resolves = next?.view.stack.length === stack.length - 1 && next.view.stack.every((it, k) => it.name === stack[k].name);
    if (!choice || !stack.length || casting(nodes, f.at!) || next?.decision !== f.at || !resolves) return [f];
    Object.assign(next, { at: f.at, pause: "stop", caption: [...f.caption, ...next.caption], said: [...f.said, ...next.said], folded: f.said.length });
    return [];
  });
}

// A line is the runs play showed the player, one after another: Board's `take` plays the frames from the last decision
// to the next, so the Reveal draws the boards play drew (bar the one a decision repeats, below), with the same pauses and the same log. A position the site
// takes by itself (a payment, a lone pass) is inside a run; every other position ends one.
export function lineFrames(p: Puzzle, path: number[]): LineFrame[] {
  const nodes = nodesOf(p, path);
  const decisions = path.map((_, i) => i).filter((i) => nodes[i].kind !== "payment" && !forced(nodes[i]) && !casting(nodes, i));
  const ends = [...decisions, path.length];
  const rootLead = frames(p, [], 0).length - 1;
  const out: LineFrame[] = [];
  // Each voice keeps its own running log: `before` the last frame's whole log, `prior` its caption.
  const voices = [false, true].map((seats) => ({ seats, before: [] as string[], prior: [] as string[] }));
  ends.forEach((end, k) => {
    const [prefix, from] = [path.slice(0, end), k ? decisions[k - 1] : 0];
    const lead = k && !from ? rootLead : 0;
    const run = frames(p, prefix, from).slice(lead);
    // A decision board that is exactly the frame before it (phase included, so a declare-attackers board keeps its own)
    // shows nothing new: that frame stands for it and takes its `at` and its stop. Play still ends such a run on the
    // node's board, where the player acts. A frame with steps merged into it, the end-of-turn run and a locked-in line keep theirs.
    const [prev, tail] = run.slice(-2);
    if (run.length > 1 && k < decisions.length && !tail.merged && JSON.stringify(prev.view) === JSON.stringify(tail.view)) run.pop();
    // The casting nodes this run skipped answer to the first frame at or after their edge (the last, when the dropped
    // frame was the only one); a frame two of them land on takes the later, since frameOf reads `at` with >=.
    const answers = new Map<number, number>();
    for (let t = k ? decisions[k - 1] + 1 : 0; t < end; t++) if (casting(nodes, t)) answers.set((i => (i < 0 ? run.length - 1 : i))(run.findIndex((f) => f.edge >= t)), t);
    const watched = k === 0 || (end === path.length && nodes.at(-1)!.kind === "end");
    run.forEach((f, j) => {
      const last = j === run.length - 1;
      const [caption, said] = voices.map((v) => {
        const log = texts(logLines(p, prefix, last ? undefined : { from, i: j + lead }, v.seats)).map((l) => (v.seats ? seatless(l) : l));
        let shared = 0;
        while (shared < v.before.length && v.before[shared] === log[shared]) shared++;
        v.before = log;
        // A decision made mid-resolution regroups the step's lines under "X resolves", so the log after the common prefix can
        // repeat lines the frame before already captioned; the new choice would then fold away under "+N more".
        const fresh = log.slice(shared).filter((l) => !v.prior.includes(l));
        v.prior = fresh;
        return fresh;
      });
      const at = last && k < decisions.length ? end : answers.get(j);
      const pause: Pause = last || answers.has(j) ? "stop" : !pausesAfter(run, j, k ? nodes[from].state : undefined) ? "step" : watched ? "hold" : "stop";
      out.push({
        ...f,
        ...(at !== undefined && { at }),
        ...(k && { decision: decisions[k - 1] }),
        pause,
        caption,
        said,
      });
    });
  });
  return folds(out, nodes);
}

export type Paired = { you: number; expert: number; pause: Pause; end: boolean; rank: number };
export const rankStep = (rank: number) => Math.floor(rank / 4); // the STEPS index a rank is in

type Group = { rank: number; from: number; to: number };

// A frame starts a group at a boundary step or a later phase. A group whose rank doesn't rise joins the one before:
// the ranks are the order steps happen in, so a line's frames are always paired in turn order.
function groups(fs: LineFrame[]): Group[] {
  const out: Group[] = [];
  fs.forEach((f, j) => {
    const b = boundaryStep(f)?.kind;
    if (j && !b && phaseStep(f.view.phase) <= phaseStep(fs[j - 1].view.phase)) return void (out.at(-1)!.to = j);
    const sub = b === "attackers" ? 1 : b === "blockers" || (b === "damage" && f.step?.first_strike) ? 2 : b === "damage" ? 3 : 0;
    const rank = 4 * phaseStep(f.view.phase) + sub;
    if (out.length && rank <= out.at(-1)!.rank) out.at(-1)!.to = j;
    else out.push({ rank, from: j, to: j });
  });
  return out;
}

// A group's frames split where the decision whose run they play changes: the unit two lines are paired in.
function runs(fs: LineFrame[], g?: Group) {
  const out: { from: number; len: number }[] = [];
  if (g) for (let j = g.from; j <= g.to; j++) j > g.from && fs[j].decision === fs[j - 1].decision ? out.at(-1)!.len++ : out.push({ from: j, len: 1 });
  return out;
}

// The two lines' frames paired step by step, so each step's boards sit side by side. Within a step they pair decision by
// decision (run k with run k, frame by frame), so a cast sits beside a cast and a resolve beside a resolve even when one
// line paused for a decision in between; the shorter run holds its last board. A line's stop before a boundary
// is deferred to its group's last frame and the pair that ends the rank: playback stops once, with both lines at the
// end of the step, rather than one line freezing while the other still has frames of the same step to show.
export function inStep(you: LineFrame[], expert: LineFrame[]): Paired[] {
  const sides = [you, expert].map((fs) => ({ fs, gs: groups(fs), at: 0 }));
  const ranks = [...new Set(sides.flatMap((s) => s.gs.map((g) => g.rank)))].sort((a, b) => a - b);
  const out: Paired[] = [];
  for (const rank of ranks) {
    const mine = sides.map((s) => s.gs.find((g) => g.rank === rank));
    const rs = sides.map((s, x) => runs(s.fs, mine[x]));
    const slots = Array.from({ length: Math.max(...rs.map((r) => r.length)) }, (_, k) => Math.max(...rs.map((r) => r[k]?.len ?? 0)));
    const n = slots.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) {
      const prev = out.at(-1);
      let k = 0, off = i;
      while (off >= slots[k]) off -= slots[k++];
      const idx = sides.map((s, x) => (rs[x][k] ? rs[x][k].from + Math.min(off, rs[x][k].len - 1) : s.at));
      const moved = idx.map((j, x) => !prev || j !== sides[x].at);
      const reached = idx.map((j, x) => !!mine[x] && j >= mine[x]!.from);
      idx.forEach((j, x) => (sides[x].at = j));
      const end = i === n - 1;
      const frame = (x: number) => sides[x].fs[idx[x]];
      const stops = (x: number) => frame(x).pause === "stop";
      const decisive = (x: number) => moved[x] && stops(x) && (frame(x).at !== undefined || idx[x] !== sides[x].gs.find((g) => g.from <= idx[x] && idx[x] <= g.to)!.to);
      const pause: Pause =
        sides.some((_, x) => decisive(x)) || (end && sides.some((_, x) => reached[x] && stops(x))) ? "stop" : sides.some((_, x) => moved[x] && frame(x).pause === "hold") ? "hold" : "step";
      out.push({ you: idx[0], expert: idx[1], pause, end, rank });
    }
  }
  if (out.length) out.at(-1)!.pause = "stop";
  return out;
}

export type Side = "you" | "expert";
const SIDES: Side[] = ["you", "expert"];
// A table column: a graded row and the sides it shows. A play made in different phases on the two lines is two columns (a
// "moved" row), each holding its own side's half; every other row is one column with the sides it has.
export type Column = { row: Row; sides: Side[] };
const moved = (r: Row) => !!r.you && !!r.expert && phaseStep(r.you.phase) !== phaseStep(r.expert.phase);

// The table follows the turn: columns sort by the phase they show, a phase the table lacks last, and within a phase by the
// decision's path position, so each line keeps its own order. A both-sides column can't show two in-phase orders; it
// takes the expert's. The held-up row has no decision and ends the table.
export function columns(t: Timeline): Column[] {
  const all = t.rows.flatMap((row): Column[] => (moved(row) ? [{ row, sides: ["expert"] }, { row, sides: ["you"] }] : [{ row, sides: SIDES.filter((s) => row[s]) }]));
  const key = ({ row, sides }: Column) => {
    const d = row[sides.includes("expert") ? "expert" : "you"];
    return d ? [phaseStep(d.phase) < 0 ? Infinity : phaseStep(d.phase), d.step] : [Infinity, Infinity];
  };
  // Infinity minus Infinity is NaN, which falls through to the next key and then to `t.rows` order.
  return all.map((c, i) => ({ c, i, k: key(c) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i).map((x) => x.c);
}

// `captions`: extra caption lines for a board that waits (a step it skips). `rows`: the graded columns whose play shows at this
// beat (a Same row lands on none, a moved one on each half's own beat); `notes` keeps the facts about the boards alone (the split, the merge, a matched turn).
export type Beat = { you: number; expert: number; split: boolean; pause: Pause; rows: Column[]; notes: string[]; tags: Record<Side, string[]>; captions: Record<Side, string[]> };
// `starts`: the path position of each of a side's decisions, in order, which end one another's runs.
export type Timeline = { you: LineFrame[]; expert: LineFrame[]; beats: Beat[]; rows: Row[]; starts: Record<Side, number[]> };

export const MATCHED = "You and the expert made the same plays all turn";
export const MERGED = "Your line and the expert's meet again here";
export const SPLIT = "Lines split here";
export const NO_ATTACKERS = "No attackers";
export const LOCKED = "You locked in here", SIMULATED = "Blocks simulated", UNTIMED = "Timing not recorded";

// Only a decision board or the frame that stacks a cast (see `casting`) carries an `at`; other step frames answer no path
// position. A decision with no board of its own (a forced empty attack) is answered by the next one.
export const frameOf = (fs: LineFrame[], step: number): number => {
  const i = fs.findIndex((f) => f.at !== undefined && f.at >= step);
  return i < 0 ? fs.length - 1 : i;
};

export function beatOf(t: Timeline, side: Side, step: number): number {
  const i = t.beats.findIndex((b) => b[side] >= frameOf(t[side], step));
  return i < 0 ? t.beats.length - 1 : i;
}

// The step two boards are in, as the graph names its rows: the later phase, and first-strike damage by its own name.
export function stepOf(fs: LineFrame[]) {
  const step = Math.max(...fs.map((f) => phaseStep(f.view.phase)));
  return { step, name: step < 0 ? "" : fs.some((f) => f.step?.first_strike) ? "First-strike damage" : STEPS[step].arena };
}

// A line that names the item a frame is about, in the seatless voice: a cast or activation, a firing trigger, a resolution,
// or the combat damage step. They mark where one item's lines end and the next one's begin.
const CAUSE = /^(?:Cast|Activated) |^The opponent (?:casts|activates) | resolves$| trigger$|^(?:Combat|First-strike) damage$/;
const OPENS = /^(?:Cast|Activated) /;
const DEATH_OR_LIFE = / (?:died|left the battlefield)$|: \d+ → \d+$/;
// "Bilbo's trigger resolves" and "Bilbo's trigger" are both "Bilbo's trigger"; a spell's "Shock resolves" is "Shock".
const causeOf = (l: string) => l.replace(/ resolves$/, "");

export type Said = { cause: string; lines: string[] };

const PAST_CHOICE: Record<string, string> = { Discard: "Discarded", Sacrifice: "Sacrificed" };

// Whether a graded choice already shows in the lines: its text, or what it chose (a card, a target) minus the verb.
const shows = (lines: string[], s: string) => {
  const core = s.replace(/^(?:Target|Discard|Sacrifice|Choose|Attack with) /, "").replace(/^the opponent's /, "").replace(/ \(.*\)$/, "");
  return lines.some((l) => l.includes(s) || (core && l.includes(core)));
};

// What one side did at `d`, in the seatless past tense: the cause, then the lines of its event. The event is that side's
// frames from the decision to its next one (a choice also takes the decision board's caption, which holds what came before
// the choice: a draw). It ends at the next cause and at a boundary step (an attack's and damage's own boundary frame is
// theirs), and a choice's at the end of its item's resolution frame, so a later death or life change isn't pulled under
// it. A cast's lines are those after its own line. The chips and the hover both read this, so they can't disagree.
export function rowSaid(t: Timeline, side: Side, d: Decision): Said {
  const fs = t[side];
  const next = t.starts[side].find((x) => x > d.step) ?? Infinity;
  const run = fs.flatMap((f, j) => (f.decision !== undefined && f.decision >= d.step && f.decision < next ? [j] : []));
  const board = d.kind === "choice" ? frameOf(fs, d.step) : -1;
  const [opens, own, outcome] = [d.kind === "cast" || d.kind === "activate", d.kind === "attack" || d.kind === "damage", d.kind === "damage" || d.outcome !== undefined];
  let cause: string | undefined =
    d.kind === "attack" ? (d.told[0] === "no attack" ? "No attack" : `Attacked with ${d.told.join(", ")}`) : d.kind === "land" ? `Played ${d.named}` : d.kind === "damage" ? "Combat damage" : d.outcome !== undefined ? d.name : undefined;
  let lines: string[] = [];
  let counting = !opens;
  // A cast's own trigger that asked for a choice (told is non-empty): the row reads the cast, then that trigger's lines.
  const trigger = opens && d.told.length ? `${possessive(d.named ?? "")} trigger` : undefined;
  let held: string[] | undefined;
  scan: for (const j of board >= 0 && !run.includes(board) ? [board, ...run] : run) {
    const f = fs[j];
    const edge = j !== board && !!boundaryStep(f);
    if (edge && !own) break;
    // The decision board's caption also holds the items before this one (a cast, a resolution): its lines count from the last of
    // them. A board folded into its resolution (`folded`) has only its leading lines to cut that way; the resolution's follow.
    const [head, tail] = j === board ? [f.said.slice(0, f.folded ?? f.said.length), f.said.slice(f.folded ?? f.said.length)] : [[], f.said];
    const said = [...head.slice(head.findLastIndex((l) => OPENS.test(l) || l.endsWith(" resolves")) + 1), ...tail];
    for (const l of said) {
      if (!CAUSE.test(l)) (counting ? lines : held)?.push(l);
      else if (d.kind === "choice") {
        if (OPENS.test(l)) break scan;
        cause ??= causeOf(l);
      }
      else if (trigger && counting && l === `${d.named} resolves`) counting = false;
      else if (trigger && !counting && held === undefined && l === trigger) held = [];
      else if (trigger && held && l === `${trigger} resolves`) [cause, lines, counting] = [`${cause}. ${causeOf(l)}`, held, true];
      else if (opens && !counting && !held && OPENS.test(l)) [cause, counting] = [l, true];
      else break scan;
    }
    if (edge || (d.kind === "choice" && tail.some((l) => l.endsWith(" resolves")) && (j !== board || f.folded !== undefined))) break;
  }
  // The cast's row ends with its trigger's choice; what the trigger does after it is not that choice's.
  if (held && lines === held) lines = lines.slice(0, lines.findLastIndex((l) => d.told.some((s) => shows([l], s))) + 1 || lines.length);
  // The opponent's trigger or spell keeps its controller, as the grade names it.
  if (d.kind === "choice" && !outcome && cause && d.name.startsWith("the opponent's ") && !cause.startsWith("The opponent's")) cause = `The opponent's ${cause}`;
  cause ??= d.kind === "choice" ? cap(d.name.replace(/^your /, "")) : (d.told[0] ?? d.name);
  if (d.kind === "land" || (d.kind === "attack" && d.told[0] === "no attack")) lines = [];
  else if (d.kind === "attack") lines = lines.filter((l) => !/ attacks( .+)?$/.test(l));
  else if (outcome) lines = lines.filter((l) => DEATH_OR_LIFE.test(l));
  else for (const s of d.told) if (!shows([cause, ...lines], s)) lines.push(s.replace(/ \(.*\)$/, "").replace(/^(Discard|Sacrifice) /, (_, v: string) => `${PAST_CHOICE[v]} `));
  return { cause, lines };
}

export const saidText = ({ cause, lines }: Said) => cause + (lines.length ? `: ${lines.join("; ")}` : "");

// What the graph's hover shows for beat `i`: the lines each side newly has on that beat, nothing more (user, 2026-11-09). A row
// describes a whole play and a beat one moment of it, so the hover reads the frames' own lines and never the table's rows or
// their grading. A side with nothing new is blank. Until the lines first part, the joined board is one "Both" column; from
// the merge on, a joined beat still shows what each side newly has, since the sides' frames differ there. Identical lines on
// a split beat are one Both column too; the board stays split.
export type Part = { you: string[]; expert: string[]; both: boolean };

export const AI_BLOCKS = "Forge's AI chose these blocks: the real opponent never faced this board";
export const AI_CHOICE = "Forge's AI made the opponent's choice here";

// The play log's "Blocks simulated by Forge's AI" line is the beat's SIMULATED tag, which grading reads; the hover says it as a footnote.
const fresh = (t: Timeline, i: number, side: Side) => (i && t.beats[i][side] === t.beats[i - 1][side] ? [] : t[side][t.beats[i][side]].said.filter((l) => !l.startsWith(SIMULATED)));

// The heading already says "Combat damage" (user, 2026-11-09); `said` keeps the line because the chips' rows end at it.
const STEP_LINE = /^(?:Combat|First-strike) damage$/;

// A resolution leads with its cause, then its effects in order: the draw a folded choice shows before the resolve line comes
// after it. A cast stays its own line. Every resolve line in the frame starts its own group.
const RESOLVES = / resolves$/;
function led(lines: string[]): string[] {
  const first = lines.findIndex((l) => RESOLVES.test(l));
  if (first < 0) return lines;
  const [before, after] = [lines.slice(0, first), lines.slice(first + 1)];
  const groups = [{ cause: lines[first], effects: before.filter((l) => !OPENS.test(l)) }];
  for (const l of after) RESOLVES.test(l) ? groups.push({ cause: l, effects: [] }) : groups.at(-1)!.effects.push(l);
  return [...before.filter((l) => OPENS.test(l)), ...groups.map((g) => (g.effects.length ? `${g.cause}: ${g.effects.join("; ")}` : g.cause))];
}

export function partsOf(t: Timeline, i: number): Part[] {
  const b = t.beats[i];
  const before = !t.beats.slice(0, i + 1).some((x) => x.split);
  const [you, expert] = SIDES.map((side) => [...led(fresh(t, i, side).filter((l) => !STEP_LINE.test(l)).map((l) => (l.endsWith(AI_CHOSE) ? l.slice(0, -AI_CHOSE.length) : l))), ...b.captions[side].filter((c) => c === NO_ATTACKERS)]);
  if (!you.length && !expert.length) return [];
  return [{ you, expert: before ? you : expert, both: before || JSON.stringify(you) === JSON.stringify(expert) }];
}

const [ATTACKERS, BEGIN] = [phaseStep("DECLARE_ATTACKERS"), phaseStep("BEGIN_COMBAT")];
const HIDDEN = new Set([SIMULATED, UNTIMED, AI_BLOCKS]);
const stepName = (t: Timeline, i: number) => stepOf([t.you[t.beats[i].you], t.expert[t.beats[i].expert]]);

// The hover box: the heading (the beat's step; the board before attackers are declared is the beginning of combat), the beat's
// facts in one grey line, each side's lines, and the footnotes. Grading and timing are the table's, never the hover's.
export function hoverOf(t: Timeline, i: number) {
  const parts = partsOf(t, i);
  const { name } = stepName(t, i);
  const head = name === STEPS[ATTACKERS].arena && !parts.length && (!i || stepName(t, i - 1).name !== name) ? STEPS[BEGIN].arena : name;
  const b = t.beats[i];
  const facts = [...new Set([...b.notes, ...b.tags.you, ...b.tags.expert])].filter((f) => f !== name && f !== head && !HIDDEN.has(f));
  // A footnote explains how a side differs from the other, so a Both column has none (user, 2026-11-09).
  const footnotes = parts.some((p) => p.both) ? [] : [...(b.tags.you.includes(AI_BLOCKS) ? [AI_BLOCKS] : []), ...(SIDES.some((s) => fresh(t, i, s).some((l) => l.endsWith(AI_CHOSE))) ? [AI_CHOICE] : [])];
  return { head, facts, parts, footnotes };
}

// A beat where neither side has a new line and the board is a main phase's entry says nothing the beat before didn't, so it
// goes, with its graph dot (user, 2026-11-09). Kept: the first beat, the last unless it adds nothing (see below), the beat the lines part on, any beat with a
// note or a lock-in, and every other empty step (the board before attackers). Rows that landed on a dropped beat move to the
// next kept one, a stop.
const MAINS = [phaseStep("MAIN1"), phaseStep("MAIN2")];
export function dropEmpty(t: Timeline): Timeline {
  const split = t.beats.findIndex((b) => b.split);
  const kept: Beat[] = [];
  let carried: Column[] = [];
  t.beats.forEach((b, i) => {
    const last = i === t.beats.length - 1;
    // The last beat is kept only when it adds a line, a fact or a row, or is the only beat of its step (user, 2026-11-09).
    // The beat before then ends the playback, so it is the stop.
    if (last && i > 0 && stepName(t, i - 1).step === stepName(t, i).step && !partsOf(t, i).length && !hoverOf(t, i).facts.length && !b.rows.length && !carried.length) return void (kept.at(-1)!.pause = "stop");
    const entry = i > 0 && !last && i !== split && !b.notes.length && !b.tags.you.includes(LOCKED) && MAINS.includes(stepName(t, i).step) && stepName(t, i - 1).step !== stepName(t, i).step && !partsOf(t, i).length;
    if (entry) return void carried.push(...b.rows);
    if (carried.length) [b.rows, b.pause, carried] = [[...carried, ...b.rows], "stop", []];
    kept.push(b);
  });
  t.beats = kept;
  return t;
}

// Who blocked what, by card, as the first blockers step shows it; none when the line has no such step.
const blocksIn = (fs: LineFrame[]) => {
  const v = fs.find((f) => [f.step, ...(f.merged ?? [])].some((s) => s?.kind === "blockers"))?.view;
  return blockKey(v);
};

const optionAt = (n: PuzzleNode, index: number) => n.options.find((o) => o.index === index);
const add = (b: Beat, ...notes: string[]) => notes.forEach((n) => b.notes.includes(n) || b.notes.push(n));

// The Reveal's beats: what the board pair shows at each press of Next. Both lines share the beats until their paths part;
// from there `inStep` pairs their steps, and the beats join again where the lines reach the same board by the same
// remaining plays. `tags` and `notes` are facts about the boards; the site never says why a difference matters.
export function timeline(p: Puzzle, userPath: number[]): Timeline {
  const expertPath = p.expert_path;
  const [you, expert] = [lineFrames(p, userPath), lineFrames(p, expertPath)];
  const { rows, blocksReal } = compare(p, userPath);
  const [uNodes, eNodes] = [nodesOf(p, userPath), nodesOf(p, expertPath)];
  const [mine, theirs] = [decisions(p, userPath), decisions(p, expertPath)];
  const beat = (u: number, e: number, split: boolean, pause: Pause): Beat => ({ you: u, expert: e, split, pause, rows: [], notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } });

  // Two positions are the same play when their options read alike; the payment a player chose is no play. An alike pick
  // reads as its group's first option, as the comparison reads it.
  const read = (nodes: PuzzleNode[], path: number[], i: number) => {
    const group = nodes[i].alike?.find((g) => g.includes(path[i]));
    return describeKey(optionAt(nodes[i], group ? group[0] : path[i])!, nodes[i]);
  };
  const agree = (u: number, e: number) => (uNodes[u].kind === "payment" && eNodes[e].kind === "payment") || read(uNodes, userPath, u) === read(eNodes, expertPath, e);
  const common = Math.min(userPath.length, expertPath.length);
  let s = 0;
  while (s < common && agree(s, s)) s++;

  let beats: Beat[];
  const placed = new Set<string>(); // the row halves (a row index and a side) the split beat already carries
  const slot = (r: Row, side: Side) => `${rows.indexOf(r)}${side}`;
  if (s === common && userPath.length === expertPath.length) {
    beats = you.map((f, k) => beat(k, Math.min(k, expert.length - 1), false, f.pause));
    add(beats.at(-1)!, MATCHED);
  } else {
    const [uS, eS] = [frameOf(you, s), frameOf(expert, s)];
    beats = Array.from({ length: uS }, (_, k) => beat(k, Math.min(k, eS), false, you[k].pause));
    const pairs = inStep(you.slice(uS), expert.slice(eS)).map((x) => ({ ...x, you: x.you + uS, expert: x.expert + eS }));

    // The lines meet again at two frames with the same board, in whatever phases, when each has the same number of plays left
    // and they read alike. A frame's position is its decision board's, else the next decision after its run; the last frame
    // of a line that reaches an end node is at path.length, where nothing is left to agree on. A locked-in line's last board
    // is a decision it never made, not a state that leads on: it meets nothing.
    const posOf = (fs: LineFrame[], nodes: PuzzleNode[], path: number[], j: number) => {
      const last = j === fs.length - 1;
      return last ? (nodes.at(-1)!.kind === "end" ? path.length : NaN) : (fs[j].at ?? (fs[j].decision ?? -1) + 1);
    };
    const meets = ({ you: iu, expert: ie }: { you: number; expert: number }) => {
      const [a, b] = [posOf(you, uNodes, userPath, iu), posOf(expert, eNodes, expertPath, ie)];
      if (Number.isNaN(a + b) || endKey(p, you[iu].view) !== endKey(p, expert[ie].view)) return false;
      return userPath.length - a === expertPath.length - b && Array.from({ length: userPath.length - a }, (_, i) => agree(a + i, b + i)).every(Boolean);
    };
    const merge = pairs.findIndex(meets);
    const ranks = [you.slice(uS), expert.slice(eS)].map((fs) => new Set(groups(fs).map((g) => g.rank)));

    const [lu, le] = [mine.findLast((d) => d.step <= s), theirs.findLast((d) => d.step <= s)];
    // The lines part at the first frame that differs, not at the decision board both lines still show (user, 2026-11-09:
    // a real puzzle split at main 1's start, a beat before the first casts went on the stack). Only leading frames: once apart,
    // two boards that happen to match stay split, so the boards don't join and part again.
    // The split's stop and its note go to that first differing frame, where the two plays show side by side.
    const parted = merge < 0 ? pairs : pairs.slice(0, merge);
    const at = Math.max(0, parted.findIndex((x) => JSON.stringify(you[x.you].view) !== JSON.stringify(expert[x.expert].view)));
    parted.forEach((x, k) => {
      const b = beat(x.you, x.expert, k >= at, x.pause);
      beats.push(b);
      const name = STEPS[rankStep(x.rank)]?.arena; // a phase the table lacks has no name to give
      // A line that has no later step (it locked in, or its turn ended) skips nothing, and a board already in the step
      // skips nothing of it; one at Declare attackers that never declared says so.
      SIDES.forEach((side, i) => {
        if (name === undefined || ranks[i].has(x.rank) || x.rank > Math.max(...ranks[i])) return;
        const here = phaseStep([you, expert][i][x[side]].view.phase);
        if (here === rankStep(x.rank)) x.rank % 4 === 1 && b.captions[side].push(NO_ATTACKERS);
        else if (here < rankStep(x.rank)) b.captions[side].push(`This line skips ${name}`);
      });
      if (k === at) {
        b.pause = "stop";
        for (const r of rows.filter((r) => r.note && ((lu && r.you?.step === lu.step) || (le && r.expert?.step === le.step)))) {
          // A moved row takes only the half whose run starts here; the other half is placed on its own side's beat below.
          const here = moved(r) ? SIDES.filter((side) => r[side]!.step === (side === "you" ? lu : le)?.step) : SIDES.filter((side) => r[side]);
          b.rows.push({ row: r, sides: here });
          here.forEach((side) => placed.add(slot(r, side)));
        }
      }
    });

    if (merge >= 0) {
      const { you: iu, expert: ie } = pairs[merge];
      const first = beats.length;
      for (let j = 0; j < Math.max(you.length - iu, expert.length - ie); j++) {
        const [u, e] = [Math.min(iu + j, you.length - 1), Math.min(ie + j, expert.length - 1)];
        const b = beat(u, e, false, j ? (iu + j < you.length ? you[u] : expert[e]).pause : "stop");
        // The joined board is yours, so the expert's own lines at this beat (a trigger only its play had) join its caption.
        b.captions.you = expert[e].caption.filter((l) => !you[u].caption.includes(l));
        beats.push(b);
      }
      add(beats[first], MERGED);
    }
  }

  // Two untimed plays can cover one beat; a tag shows once.
  const tag = (b: Beat, side: Side, label: string) => b.tags[side].includes(label) || b.tags[side].push(label);
  if (uNodes.at(-1)!.kind !== "end") beats.filter((b) => b.you === you.length - 1).forEach((b) => tag(b, "you", LOCKED));
  const firstBlocks = you.findIndex((f) => [f.step, ...(f.merged ?? [])].some((st) => st?.kind === "blockers"));
  // The simulated blockers matter until combat ends; main 2 and the end are the real game's again (the table's "Not counted"
  // marks the plays that came after different blocks).
  const combatEnd = STEPS.findIndex((st) => st.arena === "End of combat");
  const inCombat = (j: number) => phaseStep(you[j].view.phase) >= 0 && phaseStep(you[j].view.phase) <= combatEnd;
  if (!blocksReal && firstBlocks >= 0) beats.filter((b) => b.you >= firstBlocks && inCombat(b.you)).forEach((b) => tag(b, "you", SIMULATED));
  // Only blocks that differ from the real ones were Forge's AI's choice; the same blocks with a different outcome are graded as simulated, not footnoted.
  // Read from the frames: a line that ends at its attack has no node past the blocks, only the step that shows them.
  if (!blocksReal && firstBlocks >= 0 && blocksIn(you) !== blocksIn(expert)) tag(beats.find((b) => b.you >= firstBlocks)!, "you", AI_BLOCKS);

  // A play whose timing the real game left open: the expert's beats from the play until the last slot it fits has passed.
  const slots: readonly string[] = SLOT_ORDER;
  for (const d of theirs.filter((x) => (x.kind === "cast" || x.kind === "activate") && (x.fits?.length ?? 0) >= 2)) {
    const folded = new Set([d.step]); // the targets it takes before the next priority choice
    for (let i = d.step + 1; i < expertPath.length && eNodes[i].kind !== "priority"; i++) folded.add(i);
    const from = expert.findIndex((f) => f.decision !== undefined && folded.has(f.decision));
    const last = Math.max(...d.fits!.map((f) => slots.indexOf(f)));
    const after = (f: LineFrame) => slots.indexOf(slotOf(f.view.phase) ?? "") > last || slotOf(f.view.phase) === undefined;
    const to = expert.findIndex((f, i) => i > from && after(f));
    if (from >= 0) beats.filter((b) => b.expert >= from && (to < 0 || b.expert < to)).forEach((b) => tag(b, "expert", UNTIMED));
  }

  const t: Timeline = { you, expert, beats, rows, starts: { you: mine.map((d) => d.step), expert: theirs.map((d) => d.step) } };
  const split = Math.max(0, beats.findIndex((b) => b.split));
  for (const r of rows) {
    // A moved half is always placed, even a Same row's or one with no note: it is the only mark of where that side played.
    if (!moved(r) && (r.status === "same" || !r.note || SIDES.some((side) => placed.has(slot(r, side))))) continue;
    // The note lands where the move shows (the first frame of the decision's run: the cast on the stack), not on the
    // decision board before it, which the lines may still share. A decision with no frames of its own keeps the board.
    // A no-attack decision's run starts in main 2 or the end, past the combat its board is in: the move shows on the board.
    // The sides may reach the move on different beats; the row's note shows once, on the earlier. Never before the split:
    // a first run frame both lines share is joined, and the split beat names the moves.
    const at = SIDES.flatMap((side) => {
      const d = r[side];
      if (!d || placed.has(slot(r, side))) return [];
      const f = t[side].findIndex((x) => x.decision === d.step);
      const [nodes, path] = side === "you" ? [uNodes, userPath] : [eNodes, expertPath];
      const late = f >= 0 && optionAt(nodes[d.step], path[d.step])?.label.attackers?.length === 0;
      const i = f < 0 || late ? beatOf(t, side, d.step) : beats.findIndex((x) => x[side] >= f);
      return [{ side, beat: Math.max(i < 0 ? beats.length - 1 : i, split) }];
    });
    if (!at.length) continue;
    // A moved row's halves each go to their own side's beat; any other row goes once, to the earlier.
    for (const { side, beat: i } of moved(r) ? at : [{ side: at[0].side, beat: Math.min(...at.map((x) => x.beat)) }]) {
      const sides = moved(r) ? [side] : SIDES.filter((s) => r[s]);
      beats[i].rows.push({ row: r, sides });
      beats[i].pause = "stop";
    }
  }
  beats.at(-1)!.pause = "stop";
  dropEmpty(t);
  // A stop no rule above spoke for names its step; what each side did there is partsOf's.
  for (const b of t.beats) {
    if (b.pause !== "stop" || b.notes.length || b.rows.length) continue;
    const [u, e] = [you[b.you], expert[b.expert]];
    add(b, stepOf(b.split ? [u, e] : [u]).name || u.view.phase);
  }
  return t;
}
