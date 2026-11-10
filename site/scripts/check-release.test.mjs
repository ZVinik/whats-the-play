// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { releaseProblems } from "./check-release.mjs";

let dist;
let hidden;

function put(rel, text = "{}") {
  const file = path.join(dist, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wtp-"));
  dist = path.join(tmp, "dist");
  hidden = path.join(tmp, "hidden.json");
  fs.writeFileSync(hidden, JSON.stringify({ "TST-002": "unfinished" }));
  for (const f of ["index.html", "404.html", "_headers", "assets/app.js"]) put(f, "x");
  put("puzzles/TST-001.json");
  put("puzzles/index.json", JSON.stringify([{ id: "TST-001", grade: 1 }]));
});

describe("releaseProblems", () => {
  it("accepts a published dist", () => {
    expect(releaseProblems(dist, hidden)).toEqual([]);
  });
  it("refuses a hidden puzzle", () => {
    put("puzzles/TST-002.json");
    put("puzzles/index.json", JSON.stringify([{ id: "TST-001" }, { id: "TST-002" }]));
    const problems = releaseProblems(dist, hidden);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("TST-002");
  });
  it("refuses an unlisted file", () => {
    put("puzzles/TST-003.json");
    expect(releaseProblems(dist, hidden).join()).toContain("TST-003");
  });
  it("refuses an index entry with no file", () => {
    put("puzzles/index.json", JSON.stringify([{ id: "TST-001" }, { id: "TST-004" }]));
    expect(releaseProblems(dist, hidden).join()).toContain("TST-004");
  });
  it("refuses a non-json file in puzzles", () => {
    put("puzzles/notes.txt", "x");
    expect(releaseProblems(dist, hidden).join()).toContain("notes.txt");
  });
  it("refuses a missing index", () => {
    fs.rmSync(path.join(dist, "puzzles/index.json"));
    expect(releaseProblems(dist, hidden).join()).toContain("index.json");
  });
  it("refuses a missing _headers", () => {
    fs.rmSync(path.join(dist, "_headers"));
    expect(releaseProblems(dist, hidden).join()).toContain("_headers");
  });
  it("refuses a stray file", () => {
    put("notes.txt", "x");
    expect(releaseProblems(dist, hidden).join()).toContain("notes.txt");
  });
  it("refuses the dev-only style page", () => {
    put("style.html", "x");
    expect(releaseProblems(dist, hidden).join()).toContain("style.html");
  });
  it("refuses a source map", () => {
    put("assets/index.js.map", "x");
    expect(releaseProblems(dist, hidden).join()).toContain("index.js.map");
  });
});
