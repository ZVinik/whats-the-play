// The last gate before `wrangler pages deploy`: dist must be the output of `vite build` followed by `wtp publish`.
// A build run after publishing recreates dist/ from public/ with every puzzle, so this refuses it. It reads only
// dist/ and the hidden list's keys; the allowed top-level names are the ones the build emits, so anything else
// (a stray public/ file, a source map) is a surprise worth stopping on.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOP = new Set(["index.html", "404.html", "_headers", "assets", "puzzles"]);

function files(dir, base = "") {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`],
  );
}

export function releaseProblems(dist, hiddenFile) {
  const problems = [];
  const hidden = Object.keys(JSON.parse(fs.readFileSync(hiddenFile, "utf8")));
  const all = fs.existsSync(dist) ? files(dist) : [];
  if (!all.includes("_headers")) problems.push("_headers is missing");
  for (const top of new Set(all.map((f) => f.split("/")[0]))) {
    if (!TOP.has(top)) problems.push(`unexpected entry in dist: ${top}`);
  }
  for (const f of all) if (f.endsWith(".map")) problems.push(`source map: ${f}`);

  const present = all.filter((f) => f.startsWith("puzzles/")).map((f) => f.slice("puzzles/".length));
  for (const f of present) if (!f.endsWith(".json")) problems.push(`non-JSON file in puzzles/: ${f}`);
  if (!present.includes("index.json")) {
    problems.push("puzzles/index.json is missing");
    return problems;
  }
  const listed = new Set(JSON.parse(fs.readFileSync(path.join(dist, "puzzles/index.json"), "utf8")).map((e) => e.id));
  const onDisk = new Set(present.filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)));
  for (const id of hidden) if (onDisk.has(id) || listed.has(id)) problems.push(`hidden puzzle is published: ${id}`);
  for (const id of onDisk) if (!listed.has(id) && !hidden.includes(id)) problems.push(`puzzle file not in the index: ${id}`);
  for (const id of listed) if (!onDisk.has(id) && !hidden.includes(id)) problems.push(`index entry with no file: ${id}`);
  return problems;
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const problems = releaseProblems(path.join(root, "dist"), path.join(root, "..", "docs/publish/hidden.json"));
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
