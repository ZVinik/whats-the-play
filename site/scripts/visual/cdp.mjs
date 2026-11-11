// Shared by the visual tools: launch headless Edge, speak the DevTools protocol, resolve which puzzles to visit.
// Env: EDGE (browser path), PORT (the site server, default 4180), DBG (debugging port, default 9370).
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PORT = process.env.PORT ?? "4180";
export const SITE = `http://localhost:${PORT}`;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// The profile lives under the OS temp folder (never the repo, never the caller's output folder). Every way out of
// launch(), failed or not, goes through the one cleanup (kill Edge, remove the profile) so nothing is left behind.
export async function launch({ width = 1600, height = 1000, scale } = {}) {
  const dbg = process.env.DBG ?? "9370", prof = mkdtempSync(join(tmpdir(), "wtp-edge-"));
  const edge = spawn(process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ["--headless=new", "--disable-gpu", `--remote-debugging-port=${dbg}`, `--window-size=${width},${height}`,
      `--user-data-dir=${prof}`, ...(scale ? [`--force-device-scale-factor=${scale}`] : []), "about:blank"]);
  let spawnError, ws;
  edge.on("error", e => { spawnError = e; }); // a wrong path is an async ENOENT, which would otherwise crash with a raw stack
  const close = async () => {
    ws?.close();
    try { if (process.platform === "win32" && edge.pid) execSync(`taskkill /F /T /PID ${edge.pid}`, { stdio: "ignore" }); else edge.kill(); } catch {}
    await sleep(500); // Edge keeps the profile open for a moment after it dies
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
    catch (e) { console.warn(`could not remove ${prof}: ${e.message}`); }
  };
  try {
    let targets;
    for (let i = 0; i < 40 && !targets && !spawnError; i++) { try { targets = await (await fetch(`http://127.0.0.1:${dbg}/json`)).json(); } catch { await sleep(250); } }
    if (spawnError) throw new Error(`could not start Edge (${spawnError.message}); set EDGE to msedge.exe's path`);
    const page = targets?.find(t => t.type === "page");
    if (!page) throw new Error(`Edge opened no page on debugging port ${dbg}; set EDGE to msedge.exe's path, or DBG to a free port`);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("DevTools connection failed")); });
  } catch (e) { await close(); throw e; }
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); m.error ? p?.rej(new Error(m.error.message)) : p?.res(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++n; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  // expr is a function expression, run in the page; an exception in it throws here.
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: `(${expr})()`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page exception: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value;
  };
  return { send, ev, errors, close };
}

// Fonts and card images loaded, so a screenshot or measurement doesn't catch the swap-in.
export const ready = ev => ev(`async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.complete || new Promise(r => { i.onload = i.onerror = r; }))); }`);

export const btn = t => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(t)} && !b.disabled)`;
// Lock in is the top bar's quiet button before the end step and the gold centre one at it.
export const lockIn = ev => ev(`() => { const b = document.querySelector('.lock:not(:disabled), .lock-centre:not(:disabled)'); if (b) b.click(); return !!b; }`);
export const click = (ev, t) => ev(`() => { const b = ${btn(t)}; if (b) b.click(); return !!b; }`);

// spec: "all", a count N for the first N of the site's index.json, or a comma list of full puzzle IDs.
// IDs are never built from a set code, so the tools work for whatever set the site serves.
export async function puzzleIds(spec, fallback) {
  spec ??= fallback;
  const count = /^[1-9]\d*$/.test(spec);
  if (!count && spec !== "all") {
    if (!/^[\w-]+(,[\w-]+)*$/.test(spec) || /^\d/.test(spec)) throw new Error(`bad puzzle list "${spec}": use all, a positive count, or full IDs a,b,c`);
    return spec.split(",");
  }
  let idx;
  try { idx = await (await fetch(`${SITE}/puzzles/index.json`)).json(); } catch (e) { throw new Error(`cannot read ${SITE}/puzzles/index.json (is the site running? PORT=${PORT}): ${e.message}`); }
  const all = (Array.isArray(idx) ? idx : idx.puzzles).map(p => typeof p === "string" ? p : p.id);
  return spec === "all" ? all : all.slice(0, +spec);
}
