// The site has no @types/node, and the guide sits outside Vite's served root, so a ?raw glob is denied.
// @ts-expect-error node:fs resolves at run time under vitest
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Every design value lives in tokens.css; components say what a thing is (var(--miss)), never what it looks like (#d9534f).
// This keeps the source honest as the design grows.
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });
const files = Object.entries(sources);
// TS is scanned for var() uses, setProperty declarations and raw colours. This file is left out: its own patterns would match.
const tsSources = Object.entries(import.meta.glob<string>("/src/**/*.ts", { query: "?raw", import: "default", eager: true })).filter(
  ([path]) => !path.endsWith("design.test.ts"),
);

const comments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
const strip = (text: string) => comments(text).replace(/<script[\s\S]*?<\/script>/g, "");
// Every CSS named colour except transparent and currentColor, which carry no hue of their own.
const NAMED = [
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black", "blanchedalmond", "blue",
  "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk",
  "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray", "darkgreen", "darkgrey", "darkkhaki", "darkmagenta",
  "darkolivegreen", "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen", "darkslateblue", "darkslategray",
  "darkslategrey", "darkturquoise", "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue", "firebrick",
  "floralwhite", "forestgreen", "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow",
  "grey", "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender", "lavenderblush", "lawngreen",
  "lemonchiffon", "lightblue", "lightcoral", "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey",
  "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray", "lightslategrey", "lightsteelblue",
  "lightyellow", "lime", "limegreen", "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue", "mediumorchid",
  "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise", "mediumvioletred", "midnightblue",
  "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace", "olive", "olivedrab", "orange", "orangered",
  "orchid", "palegoldenrod", "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", "pink",
  "plum", "powderblue", "purple", "rebeccapurple", "red", "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown",
  "seagreen", "seashell", "sienna", "silver", "skyblue", "slateblue", "slategray", "slategrey", "snow", "springgreen",
  "steelblue", "tan", "teal", "thistle", "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow",
  "yellowgreen",
];
// Hex and functional notations are colours anywhere, in styles and in scripts. Keywords are colours only in declarations, so
// white-space and prose pass. A keyword must stand alone: not part of a token name (var(--gold)) or a hyphenated word.
const FUNCTIONAL = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/;
const KEYWORD = new RegExp(String.raw`:[^;{}]*(?<![\w-])(${NAMED.join("|")})\b(?!-)`);
// A .svelte file's markup has directives like class:gold; only its <style> holds declarations.
const styles = (text: string) => (text.match(/<style[\s\S]*?<\/style>/g) ?? []).join("\n");
const hasRaw = (path: string, text: string) =>
  FUNCTIONAL.test(strip(text)) || KEYWORD.test(path.endsWith(".svelte") ? styles(comments(text)) : strip(text));
// style:prop="value" and style:prop={expr} in markup set declarations the <style> scan never sees. The value is a CSS value or a JS
// expression producing one, so its keywords are matched like a declaration's: standing alone, not inside var(--gold) or a hyphenated word.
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

  it("board sizes come only from the Board sizing group", () => {
    const styles = (name: string) => {
      const text = files.find(([path]) => path.endsWith(name))![1];
      return text.slice(text.indexOf("<style>"));
    };
    const script = files.find(([path]) => path.endsWith("/Reveal.svelte"))![1].split("</script>")[0];
    for (const name of ["/Board.svelte", "/Reveal.svelte"])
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
    for (const name of ["/Board.svelte", "/Reveal.svelte"]) {
      const lines = styles(name).split("\n").filter((l) => l.includes("100vh") && !l.includes("clip-path"));
      expect(lines.map((l) => l.trim()), name).toEqual(name === "/Board.svelte" ? [expect.stringMatching(/^--room: min\(100vh - var\(--topbar\), var\(--board-max-h\)\);/)] : []);
    }
    expect(files.filter(([, text]) => text.includes("play-max")).map(([path]) => path)).toEqual([]);
  });

  // Spacing is a token too (--space-*), so one edit moves a gap everywhere. Counts only go down: a task that tokenises some
  // lowers its file's number, and plan 5d empties the map. `em` is card geometry (it scales with the card's font), not spacing.
  const SPACING_PENDING: Record<string, number> = {
    "/src/App.svelte": 6,
    "/src/app.css": 17,
    "/components/Board.svelte": 36,
    "/components/Branches.svelte": 4,
    "/components/Card.svelte": 5,
    "/components/Comparison.svelte": 3,
    "/components/Credits.svelte": 3,
    "/components/Reveal.svelte": 7,
    "/style/StylePage.svelte": 5,
  };
  // A file's gap, margin and padding declarations with a px or rem length anywhere in the value, calc() included.
  const SPACING_DECL = /(?:^|[;{\s])(?:gap|row-gap|column-gap|margin[\w-]*|padding[\w-]*)\s*:\s*([^;}]*)/g;
  const rawSpacing = (path: string, text: string) =>
    [...(path.endsWith(".svelte") ? styles(comments(text)) : comments(text)).matchAll(SPACING_DECL)].filter((m) => /[\d.](px|rem)\b/.test(m[1])).length;
  const spacingCounts = () =>
    Object.fromEntries(files.flatMap(([path, text]) => (path.endsWith("tokens.css") ? [] : [[path, rawSpacing(path, text)] as const])).filter(([, n]) => n));
  const pending = (path: string) => Object.entries(SPACING_PENDING).find(([suffix]) => path.endsWith(suffix))?.[1] ?? 0;

  it("counts raw spacing, calc() included, and lets em and var() pass", () => {
    expect(rawSpacing("x.css", ".a { gap: 12px; margin: 0 auto; padding: calc(var(--space-3) + 2px) 0; }")).toBe(2);
    expect(rawSpacing("x.css", ".a { margin: 0.5em; padding: var(--space-3); /* gap: 4px */ --pad: 4px; }")).toBe(0);
    expect(rawSpacing("x.svelte", '<p style:gap="4px"></p><style>\n.a { margin-top: 1rem }\n</style>')).toBe(1);
  });

  it("raw spacing per file never exceeds SPACING_PENDING", () => {
    expect(Object.entries(spacingCounts()).filter(([path, n]) => n > pending(path))).toEqual([]);
  });

  it("SPACING_PENDING counts are exact", () => {
    const counts = spacingCounts();
    const count = (suffix: string) => Object.entries(counts).find(([path]) => path.endsWith(suffix))?.[1] ?? 0;
    expect(Object.fromEntries(Object.keys(SPACING_PENDING).map((suffix) => [suffix, count(suffix)]))).toEqual(SPACING_PENDING);
    expect(Object.values(SPACING_PENDING)).not.toContain(0);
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
});
