// Debug-only graph viewer. A classic script with a UMD-style export rather than an ES module: Chromium
// refuses module scripts from file:// (CORS), and this page must open by double-click. The pure functions
// carry all the logic so node --test can import them; the DOM wiring at the bottom stays thin.
// Graph text comes from downloaded data, so it only ever reaches the page through textContent.
(function () {
  const ZONES = ["hand", "battlefield", "graveyard", "exile"];
  const NO_IDX = new Map();

  function cardIndex(state) {
    const m = new Map();
    for (const p of ["expert", "opponent"]) {
      for (const z of [...ZONES, "library", "command"]) for (const c of state[p][z] || []) m.set(c.id, c);
    }
    return m;
  }

  // Hidden cards have no name; an ID we can't resolve must stay visible so a bad label is noticed.
  function cardName(idx, id) {
    const c = idx.get(id);
    return c && c.name ? c.name : "#" + id;
  }

  const ref = (idx, v) => (typeof v === "number" ? cardName(idx, v) : String(v));

  // Labels vary by choice kind, so render by value shape: numbers are card IDs, assign's keys are IDs.
  function renderLabel(label, idx) {
    const head = [];
    const rest = [];
    for (const [k, v] of Object.entries(label)) {
      if (k === "action") head.unshift(v);
      else if (k === "card") head.push(ref(idx, v));
      else if (k === "ability") {
        const name = typeof label.card === "number" ? cardName(idx, label.card) : "";
        if (!name || !String(v).startsWith(name)) head.push("(" + v + ")");
      } else if (Array.isArray(v)) {
        const items = v.map((x) => (x && typeof x === "object" ? renderLabel(x, idx) : ref(idx, x)));
        rest.push(k + ": " + (items.length ? items.join(", ") : "(none)"));
      } else if (v && typeof v === "object") {
        const items = Object.entries(v).map(([id, n]) => ref(idx, /^\d+$/.test(id) ? Number(id) : id) + " " + n);
        rest.push(k + ": " + items.join(", "));
      } else rest.push(k + ": " + ref(idx, v));
    }
    return [head.join(" "), ...rest].filter(Boolean).join("; ");
  }

  function cardLine(c, idx = NO_IDX) {
    if (c.hidden) return "#" + c.id + " (hidden)";
    const bits = [];
    if (c.tapped) bits.push("tapped");
    if (c.sick) bits.push("sick");
    if (c.damage) bits.push("damage " + c.damage);
    for (const [k, n] of Object.entries(c.counters || {})) bits.push(k + " x" + n);
    bits.push(...(c.keywords || []));
    if (c.attached_to != null) bits.push("attached to " + cardName(idx, c.attached_to));
    // Forge effect cards carry rules text and what they affect instead of a body.
    const text = [...(c.text || [])];
    if (c.affects) text.push("affects " + c.affects.map((a) => ref(idx, a)).join(", "));
    if (text.length) bits.push(text.join("; "));
    const body = c.power || c.toughness ? " " + c.power + "/" + c.toughness : "";
    return c.name + body + (bits.length ? " [" + bits.join(", ") + "]" : "");
  }

  function boardLines(state) {
    const idx = cardIndex(state);
    const out = [`turn ${state.turn}, ${state.phase}, active: ${state.active}`];
    const count = (n) => n + (n === 1 ? " card" : " cards");
    for (const p of ["expert", "opponent"]) {
      const s = state[p];
      out.push("", `${p.toUpperCase()}: life ${s.life}, lands_played ${s.lands_played}` + (s.pool && s.pool.length ? `, pool: ${s.pool.join("")}` : ""));
      // The view lists attachments on the attached card only; show them on the host too.
      const hosts = new Map();
      for (const c of s.battlefield || []) if (c.attached_to != null) hosts.set(c.attached_to, [...(hosts.get(c.attached_to) || []), c.name]);
      for (const z of ZONES) {
        const cards = s[z] || [];
        if (p === "opponent" && z === "hand") out.push(`  hand: ${count(cards.length)}`);
        else if (!cards.length) out.push(`  ${z}: -`);
        else {
          out.push(`  ${z}:`);
          for (const c of cards) {
            const withs = hosts.get(c.id);
            out.push("    " + cardLine(c, idx) + (withs ? ` [with ${withs.join(", ")}]` : ""));
          }
        }
      }
      out.push(`  library: ${count((s.library || []).length)}`);
      if ((s.command || []).length) {
        out.push("  command:");
        for (const c of s.command) out.push("    " + cardLine(c, idx));
      }
    }
    if ((state.stack || []).length) {
      out.push("", "STACK:");
      for (const o of state.stack) out.push(`  ${o.name} (${o.controller})` + (o.targets && o.targets.length ? " -> " + o.targets.map((t) => ref(idx, t)).join(", ") : ""));
    }
    if ((state.combat || []).length) {
      out.push("", "COMBAT:");
      for (const c of state.combat) {
        const b = c.blockers || [];
        out.push(`  ${cardName(idx, c.attacker)}` + (b.length ? " blocked by " + b.map((x) => cardName(idx, x)).join(", ") : " unblocked"));
      }
    }
    return out;
  }

  // A rejected root has no nodes, and a bad root id must not be indexed blindly.
  function checkGraph(g) {
    if (!g || !Array.isArray(g.nodes)) return { stop: true, warning: "not a graph file" };
    if (!g.nodes.length) return { stop: true, warning: `no nodes: status ${g.status}, reason ${g.reason}` };
    if (!g.nodes.some((n) => n.id === g.root)) return { stop: true, warning: `root ${g.root} is not a node` };
    const complete = g.status === "complete";
    return { stop: false, warning: complete ? null : `debug only: not a complete graph (status ${g.status}, reason ${g.reason})` };
  }

  function indexGraph(nodes) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const indegree = new Map();
    for (const n of nodes) for (const o of n.options || []) indegree.set(o.child, (indegree.get(o.child) || 0) + 1);
    return { byId, indegree };
  }

  function optionRow(opt, g, idx, visited) {
    const child = g.byId.get(opt.child);
    const marks = [];
    if (visited.has(opt.child)) marks.push("visited");
    if ((g.indegree.get(opt.child) || 0) > 1) marks.push("merges paths");
    return `${renderLabel(opt.label, idx)} -> node ${opt.child} (${child ? child.kind : "missing"})` + (marks.length ? " [" + marks.join(", ") + "]" : "");
  }

  // Immutable so back/forward are plain value swaps; visiting from the middle drops the forward branch.
  const newHistory = (id) => ({ ids: [id], pos: 0 });
  const current = (h) => h.ids[h.pos];
  const visit = (h, id) => (id === current(h) ? h : { ids: [...h.ids.slice(0, h.pos + 1), id], pos: h.pos + 1 });
  const back = (h) => ({ ids: h.ids, pos: Math.max(0, h.pos - 1) });
  const forward = (h) => ({ ids: h.ids, pos: Math.min(h.ids.length - 1, h.pos + 1) });

  const api = { cardIndex, cardName, renderLabel, cardLine, boardLines, checkGraph, indexGraph, optionRow, newHistory, current, visit, back, forward };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  let graph, g, hist;

  function render() {
    const node = g.byId.get(current(hist));
    const idx = cardIndex(node.state);
    $("node").textContent = `node ${node.id} | ${node.kind} | ${node.phase} | path [${node.path.join(", ")}]` + (node.kind === "end" ? " | END of the turn" : "");
    $("board").textContent = boardLines(node.state).join("\n");
    const opts = $("options");
    opts.textContent = "";
    for (const o of node.options || []) {
      const b = document.createElement("button");
      b.textContent = optionRow(o, g, idx, new Set(hist.ids));
      b.onclick = () => go(visit(hist, o.child));
      opts.appendChild(b);
    }
    $("back").disabled = hist.pos === 0;
    $("forward").disabled = hist.pos === hist.ids.length - 1;
  }

  function go(h) {
    hist = h;
    render();
  }

  function load(text) {
    try {
      graph = JSON.parse(text);
    } catch (e) {
      graph = null;
    }
    const chk = checkGraph(graph);
    $("header").textContent = graph ? `status ${graph.status} | reason ${graph.reason} | seed ${graph.seed} | nodes ${(graph.nodes || []).length} | root_options ${graph.root_options}` : "";
    $("warning").textContent = chk.warning || "";
    $("main").hidden = chk.stop;
    if (chk.stop) return;
    g = indexGraph(graph.nodes);
    go(newHistory(graph.root));
  }

  $("file").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => load(String(r.result));
    r.readAsText(f);
  };
  $("back").onclick = () => go(back(hist));
  $("forward").onclick = () => go(forward(hist));
  $("root").onclick = () => go(visit(hist, graph.root));
  $("goto").onsubmit = (e) => {
    e.preventDefault();
    const id = Number($("gotoId").value);
    if (g.byId.has(id)) go(visit(hist, id));
    else $("warning").textContent = `no node ${id}`;
  };
})();
