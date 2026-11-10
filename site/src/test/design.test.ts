import { describe, expect, it } from "vitest";

// Every design value lives in tokens.css; components say what a thing is (var(--miss)), never what it looks like (#d9534f).
// This keeps the source honest as the design grows.
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });
const files = Object.entries(sources).filter(([path]) => !path.endsWith("design.test.ts"));
// TS is scanned only for var() uses and setProperty declarations.
const tsSources = import.meta.glob<string>("/src/**/*.ts", { query: "?raw", import: "default", eager: true });

const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|<script[\s\S]*?<\/script>/g, "");
// Hex and functional notations anywhere; colour keywords only in declarations, so white-space and prose pass.
const RAW = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|:[^;{}]*\b(white|black|red)\b(?!-)/;
const hasRaw = (text: string) => RAW.test(strip(text));

describe("design tokens", () => {
  it("no raw colours outside tokens.css", () => {
    const bad = files.filter(([path, text]) => !path.endsWith("tokens.css") && hasRaw(text));
    expect(bad.map(([path]) => path)).toEqual([]);
  });

  // Colours set from code (an Element.animate keyframe) never reach a stylesheet, so a palette swap would miss them.
  it("no raw colours in scripts", () => {
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");
    const scripts = files.flatMap(([path, t]) => (path.endsWith(".svelte") ? [[path, (t.match(/<script[\s\S]*?<\/script>/g) ?? []).join("\n")]] : []));
    const ts = Object.entries(tsSources).filter(([path]) => !/\.test\.ts$/.test(path));
    const bad = [...scripts, ...ts].filter(([, t]) => /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/.test(code(t)));
    expect(bad.map(([path]) => path)).toEqual([]);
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

  // A button that wears no piece drifts from the others when a piece is restyled. Game objects are the exceptions: they are
  // drawn as the thing itself (a card, a pile, a life total), not as a control.
  const GAME_OBJECTS = [
    "Card.svelte:face", // a card is a button, styled as a card
    "Board.svelte:pile", // a land pile, styled as a stack of cards
    "Board.svelte:life", // the life emblem when it is a target
  ];
  const PIECES = ["btn", "btn-go", "popover-item"];

  it("every button wears a piece or is a listed game object", () => {
    const bad: string[] = [];
    for (const [path, text] of files.filter(([p]) => p.endsWith(".svelte"))) {
      const markup = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "");
      const file = path.split("/").pop();
      for (const m of markup.matchAll(/<button\b([^{>]*)/g)) {
        const classes = m[1].match(/\bclass="([^"]*)"/)?.[1].split(/\s+/) ?? [];
        const ok = classes.some((c) => PIECES.includes(c) || GAME_OBJECTS.includes(`${file}:${c}`));
        if (!ok) bad.push(`${file}: <button${m[1].trimEnd()}`);
      }
    }
    expect(bad).toEqual([]);
  });

  // A token's name says what it is; the comment says what it is for, so a later palette change knows what it touches.
  it("every token in tokens.css says what it is for", () => {
    const css = files.find(([path]) => path.endsWith("tokens.css"))?.[1] ?? "";
    const bare = css.split("\n").filter((l) => /^\s*--[\w-]+:/.test(l) && !/\/\*.+\*\/\s*$/.test(l));
    expect(bare).toEqual([]);
  });
});
