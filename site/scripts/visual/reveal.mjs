// Card sizes + Reveal stability across beats. Next plays the beats to the next stop, so each Next waits for playback to
// stop (the Play button shows); the speed is set Fast to keep the run short.
// Usage: node reveal.mjs <out dir> <label> <cssW> <cssH> <dsf> <puzzles: full IDs a,b | a count N | all> <shots 0|1>
// One fresh Edge per run; viewport forced with Emulation.setDeviceMetricsOverride (CSS px, deviceScaleFactor dsf).
// Writes <out dir>/result-<label>.json, and with shots=1 <out dir>/shots/*.png.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { SITE, launch, sleep, ready, click, lockIn, puzzleIds } from "./cdp.mjs";

const [outArg, label, W, H, DSF, which, shots] = process.argv.slice(2);
const dir = resolve(outArg), vw = +W, vh = +H;
mkdirSync(`${dir}/shots`, { recursive: true });
const list = await puzzleIds(which, "all"); // before launch: with no site there is no Edge to clean up
const cdp = await launch({ width: vw, height: vh });
const { send, ev, errors } = cdp;
const shot = async name => { await sleep(300); writeFileSync(`${dir}/shots/${name}.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
// Battlefield cards: the back (lands) and front rows of each .side, never hand, piles or the stack lane.
const BF = ".side .back [data-card], .side .front [data-card]";
const SNAP = `() => {
  const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  const boards = [...document.querySelectorAll('.reveal-board')];
  const bs = boards.length ? boards : [document.querySelector('.arena')];
  return {
    n: boards.length,
    stacked: !!document.querySelector('.boards.stacked'),
    heads: boards.map(b => b.querySelector('h2')?.textContent),
    boards: boards.map(r), head: boards.map(b => r(b.querySelector('.board-head'))), caps: boards.map(b => r(b.querySelector('.captions'))),
    side: document.querySelector('.side-col') ? r(document.querySelector('.side-col')) : null,
    boardsH: document.querySelector('.boards') ? Math.round(document.querySelector('.boards').getBoundingClientRect().height) : null,
    table: document.querySelector('.decisions') ? Math.round(document.querySelector('.decisions').getBoundingClientRect().height) : null,
    stage: document.querySelector('.stage')?.clientWidth,
    cards: bs.map(b => { const o = {}; b.querySelectorAll('[data-card]').forEach(e => { let k = (e.matches('${BF}') ? 'bf' : e.closest('.hand') ? 'hand' : e.closest('.backs') ? 'opphand' : e.closest('.lane') ? 'lane' : e.closest('.stack') ? 'stack' : e.closest('.zone-list') ? 'zone' : 'other') + ':' + e.dataset.card, j = 0; while (o[k + '/' + j] !== undefined) j++; o[k + '/' + j] = Math.round(parseFloat(getComputedStyle(e.querySelector(".face") ?? e).width) * 10) / 10; }); return o; }),
    bf: bs.map(b => [...b.querySelectorAll('${BF}')].map(e => Math.round(parseFloat(getComputedStyle(e.querySelector(".face") ?? e).width) * 10) / 10)),
  };
}`;
const settled = async () => { let prev = JSON.stringify(await ev(SNAP)); for (let i = 0; i < 25; i++) { await sleep(120); const cur = JSON.stringify(await ev(SNAP)); if (cur === prev) return JSON.parse(cur); prev = cur; } return JSON.parse(prev); };
const hasButton = t => ev(`() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(t)})`);
const result = { label, vw, vh, dsf: +DSF, puzzles: {}, errors };
const t0 = Date.now();
try {
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: vw, height: vh, deviceScaleFactor: +DSF, mobile: false });
  for (const id of list) {
    const P = result.puzzles[id] = { stops: [], fails: [] };
    await send("Page.navigate", { url: "about:blank" }); await sleep(100);
    await send("Page.navigate", { url: `${SITE}/#/p/${id}` });
    for (let i = 0; i < 100 && !(await ev(`() => !!document.querySelector(".arena .table")`)); i++) await sleep(100);
    // Wait for the opening run to end: Skip disabled or gone, no "Playing…" button.
    for (let i = 0; i < 200; i++) {
      const busy = await ev(`() => { const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip'); return (s && !s.disabled) || [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Playing…'); }`);
      if (!busy) break; await sleep(100);
    }
    await ready(ev); await sleep(200);
    const play = await settled(); P.play = play.bf[0];
    if (shots === "1") await shot(`${id}-${label}-play`);
    if (!(await lockIn(ev))) { P.fails.push("no Lock in button"); continue; }
    await sleep(500); await ev(`() => { const s = document.querySelector('select[aria-label=Speed]'); s.value = 'Fast'; s.dispatchEvent(new Event('change', { bubbles: true })); }`); await click(ev, "Pause"); await sleep(300);
    for (let k = 0; k < 400; k++) {
      const s = await settled(); s.k = k; P.stops.push(s);
      if (shots === "1") {
        if (k === 0) await shot(`${id}-${label}-joined`);
        if (s.n === 2 && !P.splitShot) { P.splitShot = true; await shot(`${id}-${label}-split-${s.stacked ? "stacked" : "side"}`); }
      }
      if (!(await click(ev, "Next"))) break;
      await sleep(150);
      for (let i = 0; i < 600 && !(await hasButton("Play")); i++) await sleep(100);
    }
    // Stability: between two stops with the same board count, nothing may change; the side column never.
    const S = P.stops;
    for (let i = 1; i < S.length; i++) {
      const a = S[i - 1], b = S[i], at = `stop ${i - 1}->${i}`;
      // The side column's x, y and width never change. Its height follows the boards column (the graph runs beside both
      // boards when stacked), so it may change only where the board count does on a stacked layout, and then equals it.
      const grows = a.n !== b.n && (a.stacked || b.stacked);
      const same = a.side && b.side && a.side[0] === b.side[0] && a.side[1] === b.side[1] && a.side[2] === b.side[2] && (a.side[3] === b.side[3] || (grows && b.side[3] === b.boardsH));
      if (!same && JSON.stringify(a.side) !== JSON.stringify(b.side)) P.fails.push(`${at} side column ${JSON.stringify(a.side)} -> ${JSON.stringify(b.side)}`);
      // The decision table's height never changes while the Reveal plays, whether the boards are joined or split.
      if (a.table !== b.table) P.fails.push(`${at} table height ${a.table} -> ${b.table}`);
      if (a.n !== b.n) continue;
      for (const f of ["boards", "head", "caps"])
        if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) P.fails.push(`${at} (${a.n} boards) ${f} ${JSON.stringify(a[f])} -> ${JSON.stringify(b[f])}`);
      b.cards.forEach((c, j) => { for (const key in c) if (a.cards[j]?.[key] !== undefined && Math.abs(a.cards[j][key] - c[key]) > 0.5) P.fails.push(`${at} (${a.n} boards) board ${j} card ${key} ${a.cards[j][key]} -> ${c[key]}`); });
    }
    const first = S.find(s => s.n === 2);
    P.summary = { stops: S.length, joinedHead: S[0]?.heads, joined: median(S[0]?.bf[0] ?? []), splitMode: first ? (first.stacked ? "stacked" : "side") : "none", split: first ? median(first.bf[0]) : null, splitB: first ? median(first.bf[1]) : null, play: median(P.play ?? []), playMax: Math.max(...(P.play ?? [0])), joinedMax: Math.max(...(S[0]?.bf[0] ?? [0])), splitMax: first ? Math.max(...first.bf[0]) : null, stageAtSplit: first?.stage, stage: first?.stage ?? S[0]?.stage };
    console.log(id, JSON.stringify(P.summary), "fails", P.fails.length, ((Date.now() - t0) / 1000).toFixed(0) + "s");
    if (P.fails.length) process.exitCode = 1;
    for (const f of P.fails.slice(0, 3)) console.log("   ", f.slice(0, 300));
  }
} catch (e) { console.log("ERR", e); process.exitCode = 1; } finally {
  result.seconds = (Date.now() - t0) / 1000;
  for (const p of Object.values(result.puzzles)) delete p.stops;
  writeFileSync(`${dir}/result-${label}.json`, JSON.stringify(result));
  await cdp.close();
}
