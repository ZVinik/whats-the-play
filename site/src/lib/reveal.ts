import { compare, decisions, endKey, type Row } from "./compare";
import { boundaryStep, frames, logLines, pausesAfter, type Frame } from "./play";
import type { Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { cardName, cardText, describe, describeKey, isCreature, phaseStep, SEATS, slotOf, SLOT_ORDER, STEPS } from "./text";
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

export type Side = "you" | "expert";
// A board difference is a row of three (your value, the fact, the expert's value) for the note's grid; everything else a
// beat says (a decision's note, MATCHED, "And N more differences") is one line of text.
export type Diff = { fact: string; you: string; expert: string };
export type Note = string | Diff;
const SIDES: Side[] = ["you", "expert"];
// `captions`: extra caption lines for a board that waits (a step it skips).
export type Beat = { you: number; expert: number; split: boolean; pause: Pause; notes: Note[]; tags: Record<Side, string[]>; captions: Record<Side, string[]> };
export type Timeline = { you: LineFrame[]; expert: LineFrame[]; beats: Beat[]; rows: Row[] };

export const MATCHED = "You and the expert made the same plays all turn";
export const MERGED = "Your line and the expert's meet again here";
export const ELSEWHERE = "The boards also differ in the library or mana pool";
export const SPLIT = "Lines split here";
export const SAME = "The boards are the same here";
export const LOCKED = "You locked in here", SIMULATED = "Blocks simulated", UNTIMED = "Timing not recorded";

// Step frames carry no `at`, so only a decision board answers a path position. A decision that has no board of its own
// (a forced empty attack) is answered by the next one.
export const frameOf = (fs: LineFrame[], step: number): number => {
  const i = fs.findIndex((f) => f.at !== undefined && f.at >= step);
  return i < 0 ? fs.length - 1 : i;
};

export function beatOf(t: Timeline, side: Side, step: number): number {
  const i = t.beats.findIndex((b) => b[side] >= frameOf(t[side], step));
  return i < 0 ? t.beats.length - 1 : i;
}

const isLand = (p: Puzzle, c: ViewCard) => !isCreature(c) && !!c.name && !!p.cards[c.name]?.land;
const untappedLands = (p: Puzzle, v: View) => v.expert.battlefield.filter((c) => !c.tapped && isLand(p, c)).length;
const ABSENT = "—", PRESENT = "on the board";
const versus = (fact: string, you: string | number, expert: string | number): Diff => ({ fact, you: String(you), expert: String(expert) });
const landsLine = (p: Puzzle, you: View, expert: View) => {
  const [a, b] = [untappedLands(p, you), untappedLands(p, expert)];
  return a === b ? [] : [versus("Untapped lands", a, b)];
};

// A land is read untapped on both seats, as endKey reads it: which land paid is payment, and your count has its own line.
const settle = (p: Puzzle, v: View): View => ({ ...v, ...Object.fromEntries(SEATS.map((s) => [s, { ...v[s], battlefield: v[s].battlefield.map((c) => (isLand(p, c) ? { ...c, tapped: false } : c)) }])) });

const SHOWN = ["battlefield", "hand", "graveyard", "exile"] as const;
const IN_ZONE = { battlefield: "", hand: ", in hand", graveyard: ", in the graveyard", exile: ", in exile" };
type Copy = { seat: (typeof SEATS)[number]; zone: (typeof SHOWN)[number]; name: string; detail: string; tapped: boolean };

// Sampled and hidden cards are the site's stand-ins for what the real game never showed, so they are no difference.
const copies = (p: Puzzle, v: View): Copy[] =>
  SEATS.flatMap((seat) =>
    SHOWN.flatMap((zone) =>
      v[seat][zone].filter((c) => !c.hidden && !c.sampled).map((c) => {
        const [text, full] = [cardText(p, v, c.id), cardName(v, c.id)];
        return { seat, zone, name: full.replace(/^(your|the opponent's) /, ""), detail: text.slice(full.length + 2, -1), tapped: !!c.tapped };
      }),
    ),
  );

// The two boards' differences as facts, never a reason. The seat `expert` is the player in both games.
export function boardNotes(p: Puzzle, you: View, expert: View): Note[] {
  const lines: Diff[] = [];
  const differ = (label: string, a: number, b: number) => a === b || lines.push(versus(label, a, b));
  differ("Life", you.expert.life, expert.expert.life);
  differ("The opponent's life", you.opponent.life, expert.opponent.life);
  lines.push(...landsLine(p, you, expert));
  differ("The opponent's cards in hand", you.opponent.hand.length, expert.opponent.hand.length);

  const [mine, theirs] = [copies(p, settle(p, you)), copies(p, settle(p, expert))];
  // Your seat then the opponent's, names sorted, zones in table order: the NUL keeps a name before the names it prefixes.
  const sortKey = (c: Copy) => `${SEATS.indexOf(c.seat)}\0${c.name}\0${SHOWN.indexOf(c.zone)}`;
  const kinds = new Map([...mine, ...theirs].map((c) => [sortKey(c), c]));
  for (const [key, c] of [...kinds].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [a, b] = [mine, theirs].map((side) => side.filter((x) => sortKey(x) === key));
    const label = `${c.seat === "opponent" ? "The opponent's " : ""}${c.name}${IN_ZONE[c.zone]}`;
    const tapped = [...a, ...b].some((x) => x.tapped);
    const state = (xs: Copy[]) => xs.map((x) => x.detail || (tapped ? "untapped" : "as printed")).sort().join(" and ");
    if (!a.length) lines.push(versus(label, ABSENT, PRESENT));
    else if (!b.length) lines.push(versus(label, PRESENT, ABSENT));
    else if (a.length !== b.length) lines.push(versus(label, a.length, b.length));
    else if (c.zone === "battlefield" && state(a) !== state(b)) lines.push(versus(label, state(a), state(b)));
  }
  return lines.length > 4 ? [...lines.slice(0, 4), `And ${lines.length - 4} more differences`] : lines;
}

const optionAt = (n: PuzzleNode, index: number) => n.options.find((o) => o.index === index);
const add = (b: Beat, ...notes: Note[]) => notes.forEach((n) => b.notes.some((m) => JSON.stringify(m) === JSON.stringify(n)) || b.notes.push(n));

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
  if (s === common && userPath.length === expertPath.length) {
    beats = you.map((f, k) => beat(k, Math.min(k, expert.length - 1), false, f.pause));
    add(beats.at(-1)!, MATCHED, ...landsLine(p, you.at(-1)!.view, expert.at(-1)!.view));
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
    let lastStop = "";
    (merge < 0 ? pairs : pairs.slice(0, merge)).forEach((x, k) => {
      const b = beat(x.you, x.expert, true, x.pause);
      beats.push(b);
      const name = STEPS[rankStep(x.rank)]?.arena; // a phase the table lacks has no name to give
      SIDES.forEach((side, i) => name === undefined || ranks[i].has(x.rank) || b.captions[side].push(`This line skips ${name}`));
      if (!k) {
        b.pause = "stop";
        add(b, `You: ${said(uNodes, userPath)}. The expert: ${said(eNodes, expertPath)}`);
        for (const r of rows) if (r.note && ((lu && r.you?.step === lu.step) || (le && r.expert?.step === le.step))) add(b, r.note);
      } else if (x.end && endKey(p, you[x.you].view) !== endKey(p, expert[x.expert].view)) {
        // The user's ruling: stop where the list of differences changes, not at every step it persists.
        const diff = boardNotes(p, you[x.you].view, expert[x.expert].view);
        const list = diff.length ? diff : [ELSEWHERE];
        if (JSON.stringify(list) !== lastStop) {
          lastStop = JSON.stringify(list);
          b.pause = "stop";
          add(b, ...list);
        }
      }
    });

    if (merge >= 0) {
      const { you: iu, expert: ie } = pairs[merge];
      const first = beats.length;
      for (let j = 0; j < Math.max(you.length - iu, expert.length - ie); j++) {
        const [u, e] = [Math.min(iu + j, you.length - 1), Math.min(ie + j, expert.length - 1)];
        beats.push(beat(u, e, false, j ? (iu + j < you.length ? you[u] : expert[e]).pause : "stop"));
      }
      add(beats[first], MERGED);
    }
  }

  if (uNodes.at(-1)!.kind !== "end") beats.filter((b) => b.you === you.length - 1).forEach((b) => b.tags.you.push(LOCKED));
  const firstBlocks = you.findIndex((f) => [f.step, ...(f.merged ?? [])].some((st) => st?.kind === "blockers"));
  if (!blocksReal && firstBlocks >= 0) beats.filter((b) => b.you >= firstBlocks).forEach((b) => b.tags.you.push(SIMULATED));

  // A play whose timing the real game left open: the expert's beats from the play until the last slot it fits has passed.
  const slots: readonly string[] = SLOT_ORDER;
  for (const d of theirs.filter((x) => (x.kind === "cast" || x.kind === "activate") && (x.fits?.length ?? 0) >= 2)) {
    const folded = new Set([d.step]); // the targets it takes before the next priority choice
    for (let i = d.step + 1; i < expertPath.length && eNodes[i].kind !== "priority"; i++) folded.add(i);
    const from = expert.findIndex((f) => f.decision !== undefined && folded.has(f.decision));
    const last = Math.max(...d.fits!.map((f) => slots.indexOf(f)));
    const after = (f: LineFrame) => slots.indexOf(slotOf(f.view.phase) ?? "") > last || slotOf(f.view.phase) === undefined;
    const to = expert.findIndex((f, i) => i > from && after(f));
    if (from >= 0) beats.filter((b) => b.expert >= from && (to < 0 || b.expert < to)).forEach((b) => b.tags.expert.push(UNTIMED));
  }

  const t: Timeline = { you, expert, beats, rows };
  for (const r of rows)
    for (const side of SIDES) {
      const d = r[side];
      if (!d || r.status === "same" || !r.note) continue;
      const b = beats[beatOf(t, side, d.step)];
      add(b, r.note);
      b.pause = "stop";
    }
  beats.at(-1)!.pause = "stop";
  // A stop never shows a blank note: one that no rule above spoke for states where the two boards stand.
  for (const b of beats) {
    if (b.pause !== "stop" || b.notes.length) continue;
    const [u, e] = [you[b.you].view, expert[b.expert].view];
    const diff = boardNotes(p, u, e);
    add(b, ...(diff.length ? diff : [endKey(p, u) !== endKey(p, e) ? ELSEWHERE : SAME]));
  }
  return t;
}

// Whether the two lines' plays differed at beat `i`: the beat where they part, or one a differing decision's row lands on
// (matched to beats as the notes above are). It says nothing of the boards, which differ almost everywhere after a split.
export function playDiffers(t: Timeline, i: number): boolean {
  if (t.beats[i].split && !t.beats[i - 1]?.split) return true;
  return t.rows.some((r) => (r.status === "different" || r.status === "only_you" || r.status === "only_expert") && SIDES.some((side) => r[side] && beatOf(t, side, r[side].step) === i));
}
