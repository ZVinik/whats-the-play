import { boundaryStep, frames, logLines, pausesAfter, type Frame } from "./play";
import type { Puzzle } from "./puzzle";
import { phaseStep } from "./text";
import { forced, nodesOf } from "./walk";

export type Pause = "step" | "hold" | "stop";
// `at`: on the board of a node where the line decides, that node's path position. `decision`: the path position of
// the decision whose run this frame plays (undefined in the opening). `caption`: "What happened" lines new at this frame.
export type LineFrame = Frame & { at?: number; decision?: number; pause: Pause; caption: string[] };

const texts = (ls: { text: string; heading?: boolean }[]) => ls.filter((l) => !l.heading).map((l) => l.text);

// A line is the runs play showed the player, one after another: Board's `take` plays the frames from the last decision
// to the next, so the Reveal draws the boards play drew, with the same pauses and the same log. A position the site
// takes by itself (a payment, a lone pass) is inside a run; every other position ends one.
export function lineFrames(p: Puzzle, path: number[]): LineFrame[] {
  const nodes = nodesOf(p, path);
  const decisions = path.map((_, i) => i).filter((i) => nodes[i].kind !== "payment" && !forced(nodes[i]));
  const ends = [...decisions, path.length];
  const rootLead = frames(p, [], 0).length - 1;
  const out: LineFrame[] = [];
  let before: string[] = [];
  ends.forEach((end, k) => {
    const [prefix, from] = [path.slice(0, end), k ? decisions[k - 1] : 0];
    const lead = k && !from ? rootLead : 0;
    const run = frames(p, prefix, from).slice(lead);
    const watched = k === 0 || (end === path.length && nodes.at(-1)!.kind === "end");
    run.forEach((f, j) => {
      const last = j === run.length - 1;
      const log = texts(last ? logLines(p, prefix) : logLines(p, prefix, { from, i: j + lead }));
      let shared = 0;
      while (shared < before.length && before[shared] === log[shared]) shared++;
      before = log;
      const pause: Pause = last ? "stop" : !pausesAfter(run, j, k ? nodes[from].state : undefined) ? "step" : watched ? "hold" : "stop";
      out.push({
        ...f,
        ...(last && k < decisions.length && { at: end }),
        ...(k && { decision: decisions[k - 1] }),
        pause,
        caption: log.slice(shared),
      });
    });
  });
  return out;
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

// The two lines' frames paired step by step, so each step's boards sit side by side. A line's stop before a boundary
// is deferred to its group's last frame and the pair that ends the rank: playback stops once, with both lines at the
// end of the step, rather than one line freezing while the other still has frames of the same step to show.
export function inStep(you: LineFrame[], expert: LineFrame[]): Paired[] {
  const sides = [you, expert].map((fs) => ({ fs, gs: groups(fs), at: 0 }));
  const ranks = [...new Set(sides.flatMap((s) => s.gs.map((g) => g.rank)))].sort((a, b) => a - b);
  const out: Paired[] = [];
  for (const rank of ranks) {
    const mine = sides.map((s) => s.gs.find((g) => g.rank === rank));
    const n = Math.max(...mine.map((g) => (g ? g.to - g.from + 1 : 0)));
    for (let i = 0; i < n; i++) {
      const prev = out.at(-1);
      const idx = sides.map((s, x) => (mine[x] ? Math.min(mine[x]!.from + i, mine[x]!.to) : s.at));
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
