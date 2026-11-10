// Shared by the visual tools: launch headless Edge, speak the DevTools protocol, resolve which puzzles to visit.
// Env: EDGE (browser path), PORT (the site server, default 4180), DBG (debugging port, default 9370).
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PORT = process.env.PORT ?? "4180";
export const SITE = `http://localhost:${PORT}`;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// The profile lives under the OS temp folder (never the repo, never the caller's output folder) and close() removes it.
export async function launch({ width = 1600, height = 1000, scale } = {}) {
  const dbg = process.env.DBG ?? "9370", prof = mkdtempSync(join(tmpdir(), "wtp-edge-"));
  const edge = spawn(process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ["--headless=new", "--disable-gpu", `--remote-debugging-port=${dbg}`, `--window-size=${width},${height}`,
      `--user-data-dir=${prof}`, ...(scale ? [`--force-device-scale-factor=${scale}`] : []), "about:blank"]);
  let targets;
  for (let i = 0; i < 40 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${dbg}/json`)).json(); } catch { await sleep(250); } }
  if (!targets) { edge.kill(); throw new Error(`Edge did not open a debugging port on ${dbg} (set EDGE to its path?)`); }
  const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) pending.get(m.id)?.(m.result);
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300));
  };
  const send = (method, params = {}) => new Promise(r => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  // expr is a function expression, run in the page.
  const ev = async expr => (await send("Runtime.evaluate", { expression: `(${expr})()`, returnByValue: true, awaitPromise: true })).result?.value;
  const close = async () => {
    ws.close();
    try { if (process.platform === "win32") execSync(`taskkill /F /T /PID ${edge.pid}`, { stdio: "ignore" }); else edge.kill(); } catch {}
    await sleep(500); // Edge keeps the profile open for a moment after it dies
    rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return { send, ev, errors, close };
}

// Fonts and card images loaded, so a screenshot or measurement doesn't catch the swap-in.
export const ready = ev => ev(`async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.complete || new Promise(r => { i.onload = i.onerror = r; }))); }`);

export const btn = t => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(t)} && !b.disabled)`;
export const click = (ev, t) => ev(`() => { const b = ${btn(t)}; if (b) b.click(); return !!b; }`);

// spec: "all", a comma list of full puzzle IDs, or a count N for the first N of the site's index.json.
// IDs are never built from a set code, so the tools work for whatever set the site serves.
export async function puzzleIds(spec, fallback) {
  spec ??= fallback;
  if (spec !== "all" && /\D/.test(spec)) return spec.split(",");
  const idx = await (await fetch(`${SITE}/puzzles/index.json`)).json();
  const all = (Array.isArray(idx) ? idx : idx.puzzles).map(p => typeof p === "string" ? p : p.id);
  return spec === "all" ? all : all.slice(0, +spec);
}
