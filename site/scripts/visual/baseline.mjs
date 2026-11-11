// Visual baseline. For each size: the puzzle list; per puzzle: play at load, a hand card hovered,
// the phase button focused, then after Lock in (no plays, so the lines differ) the Reveal joined and at its first split,
// each as a full-page shot so the decision and end-state tables are in it.
// Then, for the first puzzle only: combat with an attacker selected, and the end step (the pulsing Lock in).
// Usage: node baseline.mjs <out dir> [puzzles: full IDs a,b,c | a count N for the first N in index.json; default 4]
//   (site served by `vite preview` on PORT, default 4180; see README.md)
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { SITE, launch, sleep, ready, btn, click, lockIn, puzzleIds } from "./cdp.mjs";

const out = resolve(process.argv[2]);
const which = await puzzleIds(process.argv[3], "4");
const SIZES = [[2000, 1064], [1600, 1000], [1280, 720], [1000, 900]];
const cdp = await launch({ width: 2000, height: 1100 });
const { send, ev } = cdp;
const waitFor = async (expr, tries = 200) => { for (let i = 0; i < tries && !(await ev(expr)); i++) await sleep(100); };
let dir;
const shot = async (name, full = false) => {
  await ready(ev); await sleep(400);
  const params = { format: "png" };
  if (full) {
    const { cssContentSize: c } = await send("Page.getLayoutMetrics");
    Object.assign(params, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: c.width, height: c.height, scale: 1 } });
  }
  writeFileSync(`${dir}/${name}.png`, Buffer.from((await send("Page.captureScreenshot", params)).data, "base64"));
};
const open = async id => {
  await send("Page.navigate", { url: "about:blank" }); await sleep(100);
  await send("Page.navigate", { url: `${SITE}/#/p/${id}` });
  await waitFor(`() => !!document.querySelector(".arena .table")`);
};
try {
  await send("Runtime.enable"); await send("Page.enable");
  for (const [w, h] of SIZES) {
    dir = `${out}/${w}x${h}`; mkdirSync(dir, { recursive: true });
    // Edge composites a stale tiled frame if captured right after a resize.
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(1500);
    await send("Page.navigate", { url: `${SITE}/#/` }); await sleep(1500);
    await shot("list", true);
    for (const id of which) {
      await open(id);
      await waitFor(`() => { const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip'); return !(s && !s.disabled); }`);
      await shot(`${id}-play`);
      const hovered = await ev(`() => { const c = document.querySelector('.hand [data-card]'); if (!c) return false; const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }`);
      if (hovered) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hovered[0], y: hovered[1] });
        await shot(`${id}-hover`);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
      }
      await ev(`() => { const b = document.querySelector('.go-btn'); b?.focus(); return !!b; }`);
      await shot(`${id}-focus`);
      await ev(`() => document.activeElement?.blur()`);
      if (id === which[0]) {
        let attacked = false;
        for (let k = 0; k < 60 && !(await ev(`() => !!document.querySelector(".lock-centre")`)); k++) {
          if (!attacked && await ev(`() => !!document.querySelector(".go-btn.attack")`)) {
            await ev(`() => { const b = document.querySelector("section[aria-label=\\"Your side\\"] .front [data-card] button"); b?.click(); return !!b; }`);
            await shot(`${id}-attacker`); attacked = true;
          }
          await waitFor(`() => { const b = document.querySelector(".go-btn"); return !b || !b.disabled; }`);
          await ev(`() => { const b = document.querySelector(".go-btn:not(:disabled)"); b?.click(); return !!b; }`);
          await sleep(300);
        }
        await shot(`${id}-end`);
        await open(id);
      }
      if (!(await lockIn(ev))) { console.log(id, w, "no Lock in"); continue; }
      await sleep(500);
      await ev(`() => { const s = document.querySelector('select[aria-label=Speed]'); if (s) { s.value = 'Fast'; s.dispatchEvent(new Event('change', { bubbles: true })); } }`);
      await click(ev, "Pause"); await sleep(400);
      await shot(`${id}-reveal-joined`, true);
      for (let k = 0; k < 60; k++) {
        if (await ev(`() => document.querySelectorAll('.reveal-board').length === 2`)) { await shot(`${id}-reveal-split`, true); break; }
        if (!(await click(ev, "Next"))) break;
        await sleep(150); await waitFor(`() => !!${btn("Play")}`, 600);
      }
      console.log(id, `${w}x${h}`, "done");
    }
  }
} catch (e) { console.log("ERR", e); process.exitCode = 1; } finally { await cdp.close(); }
