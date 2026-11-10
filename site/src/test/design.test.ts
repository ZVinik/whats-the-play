import { describe, expect, it } from "vitest";

// Every design value lives in tokens.css; components say what a thing is (var(--miss)), never what it looks like (#d9534f).
// This keeps the source honest as components convert, one at a time, and PENDING shrinks to [].
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });
const files = Object.entries(sources).filter(([path]) => !path.endsWith("design.test.ts"));
// TS is scanned only for var() uses and setProperty declarations.
const tsSources = import.meta.glob<string>("/src/**/*.ts", { query: "?raw", import: "default", eager: true });

// Files not yet converted to tokens. A converted file must leave this list (the second test enforces it).
const PENDING = ["App.svelte", "Arrows.svelte", "Board.svelte", "Branches.svelte", "Card.svelte", "Comparison.svelte", "Controls.svelte", "Reveal.svelte"];

const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|<script[\s\S]*?<\/script>/g, "");
// Hex and functional notations anywhere; colour keywords only in declarations, so white-space and prose pass.
const RAW = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|:[^;{}]*\b(white|black|red)\b(?!-)/;
const hasRaw = (text: string) => RAW.test(strip(text));

describe("design tokens", () => {
  it("no raw colours outside tokens.css", () => {
    const bad = files.filter(([path, text]) => !path.endsWith("tokens.css") && !PENDING.some((p) => path.endsWith(p)) && hasRaw(text));
    expect(bad.map(([path]) => path)).toEqual([]);
  });

  it("PENDING only lists files that still have raw colours", () => {
    const stale = PENDING.filter((p) => !files.some(([path, t]) => path.endsWith(p) && hasRaw(t)));
    expect(stale).toEqual([]);
  });

  it("every var() names a declared property", () => {
    const all = [...files, ...Object.entries(tsSources)].map(([, t]) => strip(t));
    const used = new Set(all.flatMap((t) => [...t.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1])));
    // Declared in CSS, set via style:--x= in markup, or set from TS with setProperty.
    const declared = new Set(
      [...files, ...Object.entries(tsSources)].flatMap(([, t]) => [
        ...t.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g),
        ...t.matchAll(/style:(--[\w-]+)=/g),
        ...t.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g),
      ].map((m) => m[1])),
    );
    expect([...used].filter((n) => !declared.has(n))).toEqual([]);
  });

  it("tokens.css holds only custom properties in :root", () => {
    const css = strip(files.find(([path]) => path.endsWith("tokens.css"))?.[1] ?? "");
    expect(css.trim()).not.toBe("");
    const blocks = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)];
    expect(blocks.map((b) => b[1].trim())).toEqual([":root"]);
    const decls = blocks[0][2].split(";").map((d) => d.trim()).filter(Boolean);
    expect(decls.filter((d) => !d.startsWith("--"))).toEqual([]);
  });

  // A token's name says what it is; the comment says what it is for, so a later palette change knows what it touches.
  it("every token in tokens.css says what it is for", () => {
    const css = files.find(([path]) => path.endsWith("tokens.css"))?.[1] ?? "";
    const bare = css.split("\n").filter((l) => /^\s*--[\w-]+:/.test(l) && !/\/\*.+\*\/\s*$/.test(l));
    expect(bare).toEqual([]);
  });
});
