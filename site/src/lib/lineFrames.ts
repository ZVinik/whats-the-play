import { boundaryStep, frames, logLines, pausesAfter, type Frame } from "./play";
import type { Puzzle, PuzzleNode } from "./puzzle";
import { cap, phaseStep, STEPS } from "./text";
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
export function groups(fs: LineFrame[]): Group[] {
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
