// Sizing check: per puzzle, the card widths, the table's extent, and whether your hand is clipped by the window.
// Usage: node fit.mjs <out.json> <w> <h> [scale, default 1] [puzzles, default all]
//   (site served by `vite preview` on PORT, default 4180; see README.md)
// Later plans' sizing work reads these rows as before/after numbers, so the field names are a contract.
// Exits non-zero if any puzzle is clipped, scrolls sideways, or errored (a row with `error`, e.g. no board).
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { SITE, launch, sleep, ready, puzzleIds } from "./cdp.mjs";

const out = resolve(process.argv[2] ?? "");
const [w, h] = [+process.argv[3], +process.argv[4]];
const scale = +(process.argv[5] ?? 1);
if (!process.argv[2] || !(w > 0 && h > 0) || !(scale > 0)) throw new Error("usage: node fit.mjs <out.json> <w> <h> [scale] [puzzles]");
const which = await puzzleIds(process.argv[6], "all");

// Clipped is about your hand only: its visible row is the bottom of `.expert .bottom`, the part of each card above the
// table's edge. The rest of every card hangs off the table on purpose (as in Arena) and the opponent's hand is meant to be
// cut off at the top, so neither counts.
// `.expert .bottom` is pinned to the table's bottom, so clipped only proves the table ends below the window and hides that
// row; it does not catch cards cut off inside the table. topbar is the rendered height of the top bar's <header> (`header.topbar`).
const MEASURE = `() => {
  const r = s => document.querySelector(s)?.getBoundingClientRect();
  // Card widths are layout widths (computed style), not bounding boxes: a tapped card turns by CSS rotate, so its bounding
  // box is its height. .face is the card's own box, inside the turning .turn. Sizing.svelte's captions mirror this.
  const width = s => { const e = document.querySelector(s); return e ? +parseFloat(getComputedStyle(e).width).toFixed(2) : null; };
  const t = r(".arena .table"), bar = r("header.topbar"), bottom = r(".expert .bottom");
  const handBottom = bottom ? +bottom.bottom.toFixed(2) : null;
  return {
    topbar: bar ? +bar.height.toFixed(2) : null,
    table: { top: t ? +t.top.toFixed(2) : null, bottom: t ? +t.bottom.toFixed(2) : null },
    battlefield: width(".side .face"), hand: width('[data-zone="expert-hand"] .face'),
    handBottom, clipped: handBottom !== null && handBottom > innerHeight,
    overflowX: document.documentElement.scrollWidth > innerWidth,
  };
}`;

const cdp = await launch({ width: w, height: h, scale: scale === 1 ? undefined : scale });
const { send, ev } = cdp;
const rows = [];
try {
  await send("Runtime.enable"); await send("Page.enable");
  // The launch flag sets the window's scale; the override pins the page's metrics to the same numbers so the rows don't depend on the window chrome.
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: false }); await sleep(1000);
  for (const id of which) {
    try {
      await send("Page.navigate", { url: "about:blank" }); await sleep(100);
      await send("Page.navigate", { url: `${SITE}/#/p/${id}` });
      let found = false;
      for (let i = 0; i < 200 && !found; i++) { found = await ev(`() => !!document.querySelector(".arena .table")`); if (!found) await sleep(100); }
      if (!found) { rows.push({ id, w, h, error: "no board" }); continue; }
      await ready(ev); await sleep(300);
      rows.push({ id, w, h, ...(await ev(MEASURE)) });
    } catch (e) { rows.push({ id, w, h, error: String(e?.message ?? e) }); }
  }
  writeFileSync(out, JSON.stringify(rows, null, 2) + "\n");
  for (const r of rows) console.log(JSON.stringify(r));
  const widths = rows.flatMap(r => [r.battlefield, r.hand]).filter(x => x != null);
  const clipped = rows.filter(r => r.clipped).length, over = rows.filter(r => r.overflowX).length, errored = rows.filter(r => r.error).length;
  console.log(`${rows.length} puzzles, ${clipped} clipped, ${over} overflow sideways, ${errored} errored, card width ${widths.length ? `${Math.min(...widths)}..${Math.max(...widths)}` : "n/a"}`);
  if (clipped || over || errored) process.exitCode = 1;
} catch (e) { console.log("ERR", e); process.exitCode = 1; } finally { await cdp.close(); }
