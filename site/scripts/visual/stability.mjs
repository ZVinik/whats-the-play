// Layout-stability check: for each puzzle, hover every card and start a drag on each hand card; fail when any other
// card or life emblem moves more than 1 px, a blank board, or the preview overlapping the table. Also reports how far
// each life emblem's centre is from the table's centre, and that the centre strip doesn't move between prompts.
// Usage: node stability.mjs [scale] [width] [height] [puzzles: full IDs a,b | a count N | all (default)]
import { launch, sleep, ready, SITE, puzzleIds } from "./cdp.mjs";

const [scale = "1", w = "1600", h = "1000", only] = process.argv.slice(2);
const list = await puzzleIds(only, "all"); // before launch: with no site there is no Edge to clean up
const cdp = await launch({ width: +w, height: +h, scale });
const { send, ev, errors } = cdp;
// Every card and emblem by a stable key (data-card is unique per element; life by seat order).
const SNAP = `() => {
  const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  const o = {};
  document.querySelectorAll('.table [data-card]').forEach((e, i) => o['c' + e.dataset.card + '#' + i] = r(e));
  document.querySelectorAll('.table .life').forEach((e, i) => o['life' + i] = r(e));
  const p = document.querySelector('.preview'), t = document.querySelector('.main');
  return { o, preview: p ? r(p) : null, table: r(t), shown: [...document.querySelectorAll('.main [data-card]')].filter(e => e.checkVisibility()).length };
}`;
const moved = (a, b, skip) => Object.keys(a.o).filter(k => k !== skip && b.o[k] && a.o[k].some((v, i) => Math.abs(v - b.o[k][i]) > 1));
const overlaps = (p, t) => p && p[0] < t[0] + t[2] && p[0] + p[2] > t[0] && p[1] < t[1] + t[3] && p[1] + p[3] > t[1];
const skip = async () => { await ev(`() => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Skip")?.click()`); await sleep(300); };
const undo = () => ev(`() => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Undo")?.click()`);
const mouse = (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
const load = async p => {
  await send("Page.navigate", { url: `${SITE}/#/p/${p}` }); await sleep(800);
  await send("Page.reload"); await sleep(1500);
  await skip();
};
let fails = 0, checks = 0, drags = 0;
const report = (...a) => { fails++; console.log("FAIL", ...a); };
try {
  await send("Runtime.enable"); await send("Page.enable");
  // Headless Edge's inner height shrinks ~34 px a few seconds after launch; pin the labelled size so the first puzzle isn't measured in a taller window.
  await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: +scale, mobile: false });
  await sleep(300);
  for (const p of list) {
    await load(p);
    await mouse(2, 2); await sleep(100);
    // A cold first load still swaps in the web font and card images after the reload, which moves cards: wait for them.
    await ready(ev); await sleep(200);
    for (const stage of ["open", "after one move"]) {
      if (stage !== "open") {
        // One click on the phase button (pass / go to combat / no attack), then Skip to wherever autoplay stopped.
        const clicked = await ev(`() => { const b = [...document.querySelectorAll('.go-btn:not(.attack):not(:disabled), .sub:not(:disabled)')][0]; if (b) b.click(); return !!b; }`);
        if (!clicked) break;
        await sleep(300); await skip();
        await mouse(2, 2); await sleep(100);
        await ready(ev); await sleep(200);
      }
      const base = await ev(SNAP);
      const lifeOff = await ev(`() => { const t = document.querySelector('.main').getBoundingClientRect(); return [...document.querySelectorAll('.table .life')].map(e => { const b = e.getBoundingClientRect(); return Math.round(b.x + b.width / 2 - (t.x + t.width / 2)); }); }`);
      console.log(p, "life centre offsets from the board (.main) centre (px):", lifeOff.join(", "));
      checks++; if (lifeOff.length !== 2 || lifeOff.some(d => Math.abs(d) > 2)) report(p, "life", "", "off centre", lifeOff.join(", "));
      const handOff = await ev(`() => { const t = document.querySelector('.main').getBoundingClientRect(), cs = [...document.querySelectorAll('.expert .hand [data-card]')].map(e => e.getBoundingClientRect()); if (!cs.length) return 0; const l = Math.min(...cs.map(b => b.left)), r = Math.max(...cs.map(b => b.right)); return Math.round((l + r) / 2 - (t.x + t.width / 2)); }`);
      checks++; if (Math.abs(handOff) > 2) report(p, "hand", "", "off centre", handOff);
      const spots = await ev(`() => [...document.querySelectorAll('.table [data-card]')].map((e, i) => { const b = e.getBoundingClientRect(); return { key: 'c' + e.dataset.card + '#' + i, x: b.x + Math.min(b.width / 2, 30), y: b.y + 12, hand: !!e.closest('.hand'), name: e.dataset.name ?? '' }; }).filter(s => s.x > 0 && s.y > 0)`);
      for (const s of spots) {
        await mouse(s.x, s.y); await sleep(120);
        const now = await ev(SNAP); checks++;
        if (!now.shown) report(p, "hover", s.name, "blank board");
        const m = moved(base, now, s.key);
        if (m.length) report(p, "hover", s.name, "moved", m.length, m.slice(0, 4).join(" "));
        if (overlaps(now.preview, now.table)) report(p, "hover", s.name, "preview over the board");
        // Only a draggable card starts a drag in a real browser; on any other the preview rightly stays open.
        if (s.hand && await ev(`() => { const e = document.querySelector('.table [data-card="${s.key.slice(1).split("#")[0]}"] [draggable="true"]'); if (e) e.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() })); return !!e; }`)) {
          await sleep(120);
          const d = await ev(SNAP); checks++; drags++;
          const dm = moved(base, d, s.key);
          if (dm.length) report(p, "drag", s.name, "moved", dm.length, dm.slice(0, 4).join(" "));
          if (d.preview) report(p, "drag", s.name, "preview open while dragging");
          await ev(`() => document.querySelectorAll('[draggable="true"]').forEach(e => e.dispatchEvent(new DragEvent('dragend', { bubbles: true })))`);
        }
        await mouse(2, 2); await sleep(60);
      }
    }
  }

  const STRIP = `() => { const c = document.querySelector('.centre'), r = c.getBoundingClientRect(), o = document.querySelector('.opponent .back, .opponent').getBoundingClientRect(); return { h: Math.round(r.height * 10) / 10, top: Math.round(r.top), hint: c.querySelector('.hint')?.textContent ?? null, opp: Math.round(o.top) }; }`;
  for (const p of list) {
    await load(p);
    const c0 = await ev(STRIP); checks++;
    const same = (c, what) => { checks++; if (Math.abs(c.h - c0.h) > 0.5 || Math.abs(c.top - c0.top) > 1 || Math.abs(c.opp - c0.opp) > 1) report(p, "strip", what, "moved", JSON.stringify(c0), JSON.stringify(c)); };
    // Priority -> attackers: one click on the phase button, as far as the walk goes.
    const went = await ev(`() => { const b = [...document.querySelectorAll('.go-btn:not(.attack):not(:disabled)')][0]; if (b) b.click(); return !!b; }`);
    if (went) {
      await sleep(300); await skip();
      const c1 = await ev(STRIP); same(c1, "after the phase button (" + (c1.hint ?? "no hint") + ")");
      await undo(); await sleep(300); await skip();
    }
    // Priority -> a choice: click each hand card, measure where a prompt shows, then take it back.
    const ids = await ev(`() => [...document.querySelectorAll('.hand [data-card]')].map(e => e.dataset.card)`);
    for (const id of ids.slice(0, 8)) {
      const hit = await ev(`() => { const b = document.querySelector('.table [data-card="${id}"] button'); if (b) b.click(); return !!b; }`);
      if (!hit) continue;
      await sleep(250); await skip();
      const c2 = await ev(STRIP);
      if (c2.hint) same(c2, "choice prompt after card " + id + " (" + c2.hint + ")");
      await undo(); await sleep(250); await skip();
    }
  }
  console.log(`scale ${scale} ${w}x${h}: ${checks} checks (${drags} drags), ${fails} failures${errors.length ? `, ${errors.length} exceptions: ` + errors[0] : ""}`);
  if (fails || errors.length) process.exitCode = 1;
} finally { await cdp.close(); }
