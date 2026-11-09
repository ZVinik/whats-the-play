import { compare, decisions, endKey, type Row } from "./compare";
import { boundaryStep, frames, logLines, pausesAfter, type Frame } from "./play";
import type { Puzzle, PuzzleNode } from "./puzzle";
import { describe, describeKey, phaseStep, slotOf, SLOT_ORDER, STEPS } from "./text";
import { forced, nodesOf } from "./walk";

export type Pause = "step" | "hold" | "stop";
// `at`: on the board of a node where the line decides, that node's path position. `decision`: the path position of
// the decision whose run this frame plays (undefined in the opening). `caption`: "What happened" lines new at this frame.
export type LineFrame = Frame & { at?: number; decision?: number; pause: Pause; caption: string[] };

const texts = (ls: { text: string; heading?: boolean }[]) => ls.filter((l) => !l.heading).map((l) => l.text);

// Forge takes a spell's targets and costs (and a trigger's target) before it stacks the spell, so those nodes show a board
// with the card gone from the hand and the stack no taller than the node before it had: a limbo no player saw. They end no
// run; the cast frame answers them. Compared with the node before, not with empty, because a trigger's target can be
// chosen while another item waits on the stack.
const casting = (nodes: PuzzleNode[], i: number) => (nodes[i].kind === "targets" || nodes[i].kind === "cost") && nodes[i].state.stack.length <= (nodes[i - 1]?.state.stack.length ?? 0);

// A line is the runs play showed the player, one after another: Board's `take` plays the frames from the last decision
// to the next, so the Reveal draws the boards play drew (bar the one a decision repeats, below), with the same pauses and the same log. A position the site
// takes by itself (a payment, a lone pass) is inside a run; every other position ends one.
export function lineFrames(p: Puzzle, path: number[]): LineFrame[] {
  const nodes = nodesOf(p, path);
  const decisions = path.map((_, i) => i).filter((i) => nodes[i].kind !== "payment" && !forced(nodes[i]) && !casting(nodes, i));
  const ends = [...decisions, path.length];
  const rootLead = frames(p, [], 0).length - 1;
  const out: LineFrame[] = [];
  let before: string[] = [];
  let prior: string[] = []; // the previous frame's caption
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
      const log = texts(last ? logLines(p, prefix) : logLines(p, prefix, { from, i: j + lead }));
      let shared = 0;
      while (shared < before.length && before[shared] === log[shared]) shared++;
      before = log;
      // A decision made mid-resolution regroups the step's lines under "X resolves", so the log after the common prefix can
      // repeat lines the frame before already captioned; the new choice would then fold away under "+N more".
      const caption = log.slice(shared).filter((l) => !prior.includes(l));
      prior = caption;
      const at = last && k < decisions.length ? end : answers.get(j);
      const pause: Pause = last || answers.has(j) ? "stop" : !pausesAfter(run, j, k ? nodes[from].state : undefined) ? "step" : watched ? "hold" : "stop";
      out.push({
        ...f,
        ...(at !== undefined && { at }),
        ...(k && { decision: decisions[k - 1] }),
        pause,
        caption,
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
// `captions`: extra caption lines for a board that waits (a step it skips).
export type Beat = { you: number; expert: number; split: boolean; pause: Pause; notes: string[]; tags: Record<Side, string[]>; captions: Record<Side, string[]> };
export type Timeline = { you: LineFrame[]; expert: LineFrame[]; beats: Beat[]; rows: Row[] };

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

// What a frame did, in its own caption's words: the cast or resolve line when it has one (a draw merged into the frame may
// speak first), else its first line. The "This line skips" captions belong to the beat, never to the frame.
const DID = /^(You|The opponent) (cast|casts|activate|activates) | resolves$/;
// A life line ("You: 20 → 16") is what a play did, never the play.
const LIFE = /^(You|The opponent): \d/;
const action = (f: LineFrame) => f.caption.find((l) => DID.test(l)) ?? f.caption.find((l) => !LIFE.test(l));
const unvoiced = (l: string) => cap(l.replace(/^Your? /, ""));
const cap = (l: string) => l.charAt(0).toUpperCase() + l.slice(1);

// What each side did at beat `i`, for a stop no rule spoke for and a step row's tooltip. Captions are in the player's
// voice, so on a split beat, where "You:" and "The expert:" already name who, the leading "You "/"Your " is cut.
export function says(t: Timeline, i: number): string {
  const b = t.beats[i];
  const did = SIDES.map((side) => (i && b[side] === t.beats[i - 1][side] ? undefined : action(t[side][b[side]])));
  const [u, e] = did.map((d) => d && unvoiced(d));
  const said = !b.split ? [did[0]] : u && u === e ? [`Both lines: ${u}`] : [u && `You: ${u}`, e && `The expert: ${e}`];
  return said.filter(Boolean).join(". ");
}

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
  const beat = (u: number, e: number, split: boolean, pause: Pause): Beat => ({ you: u, expert: e, split, pause, notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } });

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
  const placed = new Set<Row>(); // rows whose note the split beat already carries
  if (s === common && userPath.length === expertPath.length) {
    beats = you.map((f, k) => beat(k, Math.min(k, expert.length - 1), false, f.pause));
    add(beats.at(-1)!, MATCHED);
  } else {
    const [uS, eS] = [frameOf(you, s), frameOf(expert, s)];
    beats = Array.from({ length: uS }, (_, k) => beat(k, Math.min(k, eS), false, you[k].pause));
    const pairs = inStep(you.slice(uS), expert.slice(eS)).map((x) => ({ ...x, you: x.you + uS, expert: x.expert + eS }));

    // The lines meet again at two decision boards with the same board, and every play left on each path reads alike.
    const meets = ({ you: iu, expert: ie }: { you: number; expert: number }) => {
      const [a, b] = [you[iu].at, expert[ie].at];
      if (a === undefined || b === undefined || endKey(p, you[iu].view) !== endKey(p, expert[ie].view)) return false;
      return userPath.length - a === expertPath.length - b && Array.from({ length: userPath.length - a }, (_, i) => agree(a + i, b + i)).every(Boolean);
    };
    const merge = pairs.findIndex(meets);
    const ranks = [you.slice(uS), expert.slice(eS)].map((fs) => new Set(groups(fs).map((g) => g.rank)));

    const said = (nodes: PuzzleNode[], path: number[]) => (path[s] === undefined ? "locked in" : describe(optionAt(nodes[s], path[s])!, nodes[s], p));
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
        // The row notes that name both moves say what the fallback would, so the fallback is for a split no row spoke of.
        const spoken = rows.filter((r) => r.note && ((lu && r.you?.step === lu.step) || (le && r.expert?.step === le.step)));
        if (!spoken.some((r) => r.you && r.expert)) add(b, `You: ${said(uNodes, userPath)}. The expert: ${said(eNodes, expertPath)}`);
        for (const r of spoken) {
          add(b, r.note);
          placed.add(r);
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
  if (!blocksReal && firstBlocks >= 0) beats.filter((b) => b.you >= firstBlocks).forEach((b) => tag(b, "you", SIMULATED));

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

  const t: Timeline = { you, expert, beats, rows };
  const split = Math.max(0, beats.findIndex((b) => b.split));
  for (const r of rows) {
    if (r.status === "same" || !r.note || placed.has(r)) continue;
    // The note lands where the move shows (the first frame of the decision's run: the cast on the stack), not on the
    // decision board before it, which the lines may still share. A decision with no frames of its own keeps the board.
    // A no-attack decision's run starts in main 2 or the end, past the combat its board is in: the move shows on the board.
    // The sides may reach the move on different beats; the row's note shows once, on the earlier. Never before the split:
    // a first run frame both lines share is joined, and the split beat names the moves.
    const at = SIDES.flatMap((side) => {
      const d = r[side];
      if (!d) return [];
      const f = t[side].findIndex((x) => x.decision === d.step);
      const [nodes, path] = side === "you" ? [uNodes, userPath] : [eNodes, expertPath];
      const late = f >= 0 && optionAt(nodes[d.step], path[d.step])?.label.attackers?.length === 0;
      const i = f < 0 || late ? beatOf(t, side, d.step) : beats.findIndex((x) => x[side] >= f);
      return [Math.max(i < 0 ? beats.length - 1 : i, split)];
    });
    if (!at.length) continue;
    const b = beats[Math.min(...at)];
    add(b, r.note);
    b.pause = "stop";
  }
  beats.at(-1)!.pause = "stop";
  // A stop never shows a blank note: one that no rule above spoke for says what each side did there, else names its step.
  beats.forEach((b, i) => {
    if (b.pause !== "stop" || b.notes.length) return;
    const [u, e] = [you[b.you], expert[b.expert]];
    add(b, says(t, i) || stepOf(b.split ? [u, e] : [u]).name || u.view.phase);
  });
  return t;
}
