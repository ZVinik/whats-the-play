// The site has no @types/node, and the guide sits outside Vite's served root, so a ?raw glob is denied.
// @ts-expect-error node:fs resolves at run time under vitest
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAMED } from "./colours";

// Every design value lives in tokens.css; components say what a thing is (var(--atk)), never what it looks like (#d9534f).
// This keeps the source honest as the design grows.
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });
const files = Object.entries(sources);
// TS is scanned for var() uses, setProperty declarations and raw colours. This file is left out: its own patterns would match.
const tsSources = Object.entries(import.meta.glob<string>("/src/**/*.ts", { query: "?raw", import: "default", eager: true })).filter(
  ([path]) => !path.endsWith("design.test.ts"),
);

const comments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
const strip = (text: string) => comments(text).replace(/<script[\s\S]*?<\/script>/g, "");
// Hex and functional notations are colours anywhere, in styles and in scripts. Keywords are colours only in declarations, so
// white-space and prose pass. A keyword must stand alone: not part of a token name (var(--base-ivory)) or a hyphenated word.
const FUNCTIONAL = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/;
const KEYWORD = new RegExp(String.raw`:[^;{}]*(?<![\w-])(${NAMED.join("|")})\b(?!-)`);
// A .svelte file's markup has directives like class:gold; only its <style> holds declarations.
const styles = (text: string) => (text.match(/<style[\s\S]*?<\/style>/g) ?? []).join("\n");
const hasRaw = (path: string, text: string) =>
  FUNCTIONAL.test(strip(text)) || KEYWORD.test(path.endsWith(".svelte") ? styles(comments(text)) : strip(text));
// style:prop="value" and style:prop={expr} in markup set declarations the <style> scan never sees. The value is a CSS value or a JS
// expression producing one, so its keywords are matched like a declaration's: standing alone, not inside var(--base-ivory) or a hyphenated word.
const NAMED_WORD = new RegExp(String.raw`(?<![\w-])(${NAMED.join("|")})\b(?!-)`);
// Balanced braces, not [^}]*: a template literal's ${…} closes a brace early and would hide the rest of the expression.
const braced = (text: string, open: number) => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    if (!depth) return text.slice(open, i + 1);
  }
  return text.slice(open);
};
const directiveValues = (text: string) =>
  [...strip(text).replace(/<style[\s\S]*?<\/style>/g, "").matchAll(/\bstyle:[\w-]+=("[^"]*"|\{)/g)].map((m) => (m[1] === "{" ? braced(m.input, m.index + m[0].length - 1) : m[1]));
const hasRawDirective = (text: string) => directiveValues(text).some((v) => FUNCTIONAL.test(v) || NAMED_WORD.test(v));

describe("design tokens", () => {
  it("scans a style: expression past an inner template literal", () => {
    expect(hasRawDirective('<p style:color={`${x}` + "gold"}></p>')).toBe(true);
    expect(hasRawDirective("<p style:width={`${box}px`}></p>")).toBe(false);
  });

  it("no raw colours outside tokens.css", () => {
    const bad = files.filter(([path, text]) => !path.endsWith("tokens.css") && (hasRaw(path, text) || (path.endsWith(".svelte") && hasRawDirective(text))));
    expect(bad.map(([path]) => path)).toEqual([]);
  });

  // Type sizes are roles too (--text-*), which read the base steps (--type-*) in tokens.css. `em` and calc(var(--w) …) sizes are
  // card geometry: they scale with the card, so they stay. A custom property named *-text or *-size is a size in disguise.
  const SIZE_DECL = /(?:^|[;{\s])(?:font-size|font|--[\w-]*-(?:text|size))\s*:\s*([^;}]*)/g;
  const rawSizes = (path: string, text: string) =>
    [...(path.endsWith(".svelte") ? styles(comments(text)) : comments(text)).matchAll(SIZE_DECL)].filter((m) => /[\d.](px|rem)\b/.test(m[1])).length;

  it("counts raw font sizes and lets em, var() and calc(var(--w)) pass", () => {
    expect(rawSizes("x.css", ".a { font: 700 17px/1.2 var(--display); --mark-text: 11px; font-size: 0.68rem; }")).toBe(3);
    expect(rawSizes("x.css", ".a { font: 700 2em/1.15 var(--display); font-size: var(--text-meta); font-size: calc(var(--w) * 0.12); }")).toBe(0);
  });

  it("no raw font sizes outside tokens.css", () => {
    expect(files.filter(([path, text]) => !path.endsWith("tokens.css") && rawSizes(path, text)).map(([path]) => path)).toEqual([]);
  });

  it("only roles read the type steps", () => {
    expect(files.filter(([path, text]) => !path.endsWith("tokens.css") && text.includes("var(--type-")).map(([path]) => path)).toEqual([]);
  });

  // Colours set from code (an Element.animate keyframe) never reach a stylesheet, so a palette swap would miss them.
  it("no raw colours in scripts", () => {
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");
    const scripts = files.flatMap(([path, t]) => (path.endsWith(".svelte") ? [[path, (t.match(/<script[\s\S]*?<\/script>/g) ?? []).join("\n")]] : []));
    const ts = tsSources.filter(([path]) => !/\.test\.ts$/.test(path));
    const bad = [...scripts, ...ts].filter(([, t]) => FUNCTIONAL.test(code(t)));
    expect(bad.map(([path]) => path)).toEqual([]);
  });

  it("every var() names a declared property", () => {
    // Only comments are stripped: a var() inside a <script> (an Element.animate keyframe) must name a real property too.
    const all = [...files, ...tsSources].map(([, t]) => comments(t));
    const used = new Set(all.flatMap((t) => [...t.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1])));
    // Declared in CSS, set via style:--x= in markup, or set from TS with setProperty.
    const declared = new Set(
      [...files, ...tsSources].flatMap(([, t]) => [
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
    "Piles.svelte:pile", // a zone's pile, styled as the card on top of it
    "Edge.svelte:life", // the life emblem when it is a target
    "Board.svelte:aim-pick", // one half of the attack target chip, a segmented pill under its attacker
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

  it("board sizes come only from the Board sizing group", () => {
    const styles = (name: string) => {
      const text = files.find(([path]) => path.endsWith(name))![1];
      return text.slice(text.indexOf("<style>"));
    };
    const script = files.find(([path]) => path.endsWith("/Reveal.svelte"))![1].split("</script>")[0];
    for (const name of ["/Board.svelte", "/Piles.svelte", "/Stack.svelte", "/Edge.svelte", "/Hand.svelte", "/Log.svelte", "/Reveal.svelte"])
      for (const lit of ["18rem", "14rem", "9.5rem", "8.5rem", "4.6rem", "2.5rem", "20.25rem", "clamp(3.5rem", "clamp(3.1rem", "clamp(2.4rem"])
        expect(styles(name), `${name} has ${lit}`).not.toContain(lit);
    for (const lit of ["18 * REM", "14 * REM", "4.6 * REM", "3.1 * REM", "2.4 * REM"]) expect(script).not.toContain(lit);
  });

  // The board's height cap is read once: --room on .arena, and Reveal's px() for the same cap in TS.
  it("board heights come from the board cap", () => {
    const styles = (name: string) => {
      const text = files.find(([path]) => path.endsWith(name))![1];
      return text.slice(text.indexOf("<style>"));
    };
    for (const name of ["/Board.svelte", "/Piles.svelte", "/Stack.svelte", "/Edge.svelte", "/Hand.svelte", "/Log.svelte", "/Reveal.svelte"]) {
      const lines = styles(name).split("\n").filter((l) => l.includes("100vh") && !l.includes("clip-path"));
      expect(lines.map((l) => l.trim()), name).toEqual(name === "/Board.svelte" ? [expect.stringMatching(/^--room: min\(100vh - var\(--topbar\), var\(--board-max-h\)\);/)] : []);
    }
    expect(files.filter(([, text]) => text.includes("play-max")).map(([path]) => path)).toEqual([]);
  });

  // Spacing is a token too (--space-*), so one edit moves a gap everywhere. `em` is card geometry (it scales with the card's font), not spacing.
  // A file's gap, margin and padding declarations with a px or rem length anywhere in the value, calc() included.
  const SPACING_DECL = /(?:^|[;{\s])(?:gap|row-gap|column-gap|margin[\w-]*|padding[\w-]*)\s*:\s*([^;}]*)/g;
  const rawSpacing = (path: string, text: string) =>
    [...(path.endsWith(".svelte") ? styles(comments(text)) : comments(text)).matchAll(SPACING_DECL)].filter((m) => /[\d.](px|rem)\b/.test(m[1])).length;
  const spacingCounts = () =>
    Object.fromEntries(files.flatMap(([path, text]) => (path.endsWith("tokens.css") ? [] : [[path, rawSpacing(path, text)] as const])).filter(([, n]) => n));

  it("counts raw spacing, calc() included, and lets em and var() pass", () => {
    expect(rawSpacing("x.css", ".a { gap: 12px; margin: 0 auto; padding: calc(var(--space-3) + 2px) 0; }")).toBe(2);
    expect(rawSpacing("x.css", ".a { margin: 0.5em; padding: var(--space-3); /* gap: 4px */ --pad: 4px; }")).toBe(0);
    expect(rawSpacing("x.svelte", '<p style:gap="4px"></p><style>\n.a { margin-top: 1rem }\n</style>')).toBe(1);
  });

  it("no raw spacing outside tokens.css", () => {
    expect(spacingCounts()).toEqual({});
  });

  // Form controls don't inherit the page's font; a .btn the reset misses draws in the browser's own face (the Speed select did).
  it("every element wearing .btn inherits the page's font and ink", () => {
    const app = files.find(([path]) => path.endsWith("/app.css"))![1];
    const reset = comments(app).match(/(?:^|\})\s*([\w\s,]+)\{\s*font: inherit;\s*color: inherit;/)![1].split(",").map((s) => s.trim());
    const tags = new Set(files.flatMap(([, text]) => [...strip(text).matchAll(/<(button|select|input|textarea)\b[^>]*\bclass="[^"]*\bbtn\b/g)].map((m) => m[1])));
    expect([...tags].filter((t) => !reset.includes(t))).toEqual([]);
  });

  // The attack target chip is the one control under a card; its halves keep WCAG 2.5.8's 24px target whatever the scale's steps are.
  it("the attack target chip's halves are 24px tall", () => {
    const tokens = files.find(([path]) => path.endsWith("tokens.css"))![1];
    const step = (name: string) => Number(tokens.match(new RegExp(String.raw`--${name}:\s*([\d.]+)px`))![1]);
    const rule = styles(files.find(([path]) => path.endsWith("/Board.svelte"))![1]).match(/\.aim-pick \{[^}]*\}/)![0];
    const terms = [...rule.match(/min-height:([^;]*);/)![1].matchAll(/var\(--(space-\d)\)/g)].map((m) => step(m[1]));
    expect(terms.reduce((a, b) => a + b, 0)).toBe(24);
  });

  // Reveal's stacked-or-side-by-side choice mirrors Board's paddings and gaps; reading them from the tokens keeps the two in step.
  it("Reveal's script holds no spacing numbers", () => {
    const script = files.find(([path]) => path.endsWith("/Reveal.svelte"))![1].split("</script>")[0];
    expect(script).toMatch(/GAP = px\("--space-\d"\);/);
    expect(script).toMatch(/PLAY_PAD = 2 \* px\("--space-\d"\), SPLIT_PAD = 2 \* px\("--space-\d"\);/);
    for (const fn of ["rail", "lane"]) expect(script).toMatch(new RegExp(String.raw`const ${fn} = .*\) \+ px\("--space-\d"\);`));
  });

  // A token's name says what it is; the comment says what it is for, so a later palette change knows what it touches.
  it("every token in tokens.css says what it is for", () => {
    const css = files.find(([path]) => path.endsWith("tokens.css"))?.[1] ?? "";
    const bare = css.split("\n").filter((l) => /^\s*--[\w-]+:/.test(l) && !/\/\*.+\*\/\s*$/.test(l));
    expect(bare).toEqual([]);
  });

  // Layout comments in CSS point at the guide's bold rule names, so a rule's reasons are one search away and a renamed or deleted rule
  // can't leave a comment pointing at nothing. A name is the bold text without a trailing "(…)" and the final ".".
  it("every Layout rules comment names a rule in the guide", () => {
    const name = (s: string) => s.replace(/\s*\([^()]*\)\.?$/, "").replace(/\.$/, "").trim();
    const guide = readFileSync("../docs/design-system.md", "utf8") as string;
    const from = guide.indexOf("### Layout rules"), to = guide.indexOf("## Enforced by tests");
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThanOrEqual(0);
    const layout = guide.slice(from, to);
    const rules = [...layout.matchAll(/^\*\*(.+?)\*\*/gm)].map((m) => name(m[1]));
    const used = files.flatMap(([, text]) => [...text.matchAll(/Layout rules: "([^"]+)"/g)].map((m) => name(m[1])));
    expect(used.filter((n) => !rules.includes(n))).toEqual([]);
    // Plan 5b's rules: each has at least one comment in the CSS that carries it out.
    for (const n of [
      "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum",
      "The play screen's top bar has one fixed height",
      "The play screen's actions have fixed places",
    ]) {
      expect(rules).toContain(n);
      expect(used).toContain(n);
    }
  });

  it("the guide keeps no dated rulings", () => {
    const guide = readFileSync("../docs/design-system.md", "utf8") as string;
    expect(guide).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(guide).not.toMatch(/plan 5e/i);
  });
});
