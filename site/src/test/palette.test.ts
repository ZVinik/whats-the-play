import { describe, expect, it } from "vitest";
import source from "../tokens.css?raw";
import appCss from "../app.css?raw";
import { NAMED } from "./colours";
import { tokenLines } from "../lib/tokens";
import branches from "../components/Branches.svelte?raw";
import board from "../components/Board.svelte?raw";

// Every component and stylesheet, as design.test reads them, to check that none names a base token.
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });

// The palette guard: roles read the base palette instead of holding raw colours, and contrast is tested on resolved hexes.
// Test-only on purpose. It builds no string from an undeclared name, because design.test's "every var() names a declared
// property" scans every .ts file, this one included.
const decls = new Map([...source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

// Follows a role's var() chain to an opaque hex. Anything else (a gradient, color-mix, a translucent #rrggbbaa) is null, so a
// contrast pair on it fails loudly instead of passing on a colour nobody measured.
function resolve(name: string): string | null {
  let value = decls.get(name);
  for (let hops = 0; value && hops < 20; hops++) {
    const ref = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
    if (!ref) break;
    value = decls.get(ref[1]);
  }
  const hex = value?.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return null;
  return "#" + (hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex).toUpperCase();
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const full = (hex: string) => (hex.length === 4 ? "#" + [...hex.slice(1)].map((c) => c + c).join("") : hex);

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(full(a)), luminance(full(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Pairs are of role names. A null on either side is a failure, whatever the floor.
function pair(fg: string, bg: string, floor: number) {
  const [f, b] = [resolve(fg), resolve(bg)];
  expect(f, `${fg} resolves to an opaque hex`).not.toBeNull();
  expect(b, `${bg} resolves to an opaque hex`).not.toBeNull();
  expect(contrast(f!, b!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(floor);
}

// CIE Lab distance: two colours a reader tells apart at a glance are 15 or more apart, whatever their hue or lightness.
const lab = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
function apart(a: string, b: string, floor: number) {
  const [x, y] = [resolve(a), resolve(b)];
  expect(x, `${a} resolves to an opaque hex`).not.toBeNull();
  expect(y, `${b} resolves to an opaque hex`).not.toBeNull();
  const [p, q] = [lab(x!), lab(y!)];
  expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), `${a} vs ${b}`).toBeGreaterThanOrEqual(floor);
}

const RAW = new RegExp(String.raw`#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(${NAMED.join("|")})\b(?!-)`, "i");
const raw = [...decls].filter(([, v]) => RAW.test(v)).map(([n]) => n);
const group = new Map(tokenLines(source).map((t) => [t.name, t.group]));

describe("palette", () => {
  it("the base palette holds the user's seven values", () => {
    const seven = { ivory: "#F5F1E7", ink: "#232722", "gray-green": "#595F54", forest: "#193B32", burgundy: "#843D4B", slate: "#365A86", "warm-gray": "#D8D0BF" };
    for (const [name, hex] of Object.entries(seven)) expect(resolve(`--base-${name}`), name).toBe(hex);
  });

  it("raw colours appear only in the Base palette group", () => {
    expect(raw.length).toBeGreaterThan(20);
    expect(raw.filter((n) => group.get(n) !== "Base palette")).toEqual([]);
    for (const [n, g] of group) if (g === "Base palette") expect(n.startsWith("--base-"), n).toBe(true);
  });

  it("a base token is a plain hex, so every contrast pair can resolve it", () => {
    for (const [n] of decls) if (n.startsWith("--base-")) expect(resolve(n), n).not.toBeNull();
  });

  it("contrast() matches WCAG", () => {
    expect(contrast("#232722", "#F5F1E7").toFixed(2)).toBe("13.45");
    expect(contrast("#000", "#fff")).toBe(21);
  });

  it("pair() fails a role that doesn't resolve", () => {
    expect(() => pair("--attack-ring", "--base-ivory", 1)).toThrow();
    expect(() => pair("--base-ink", "--base-ivory", 4.5)).not.toThrow();
    expect(() => pair("--base-gray-green", "--base-ivory", 21)).toThrow();
  });

  it("the light ochre reads on forest", () => {
    pair("--base-ochre-light", "--base-forest", 4.5);
  });

  const ruleBody = (css: string, selector: string) => css.match(new RegExp(String.raw`(?:^|\})\s*${selector.replace(/\./g, String.raw`\.`)}\s*\{([^}]*)\}`, "m"))?.[1] ?? "";

  it("page roles resolve to the spec's colours", () => {
    const want = { "--bg": "--base-ivory", "--ink": "--base-ink", "--muted": "--base-gray-green", "--line": "--base-warm-gray", "--you": "--base-slate", "--expert": "--base-ink", "--diff": "--base-ochre", "--ok": "--base-green" };
    for (const [role, base] of Object.entries(want)) expect(resolve(role), role).toBe(resolve(base));
  });

  it("page text meets 4.5:1", () => {
    for (const fg of ["--ink", "--muted", "--heading", "--link", "--caption"]) for (const bg of ["--bg", "--panel", "--table-head"]) pair(fg, bg, 4.5);
    pair("--pill-ink", "--pill-bg", 4.5);
    pair("--pill-ink", "--neutral-fill", 4.5);
    pair("--ok-ink", "--ok-fill", 4.5);
    pair("--diff-ink", "--diff-fill", 4.5);
    pair("--warn-ink", "--panel", 4.5);
    pair("--quiet-ink", "--bg", 4.5);
  });

  it("page marks meet 3:1", () => {
    for (const fg of ["--you", "--expert", "--diff"]) pair(fg, "--panel", 3);
    pair("--focus", "--bg", 3);
    pair("--disabled-ink", "--raised", 3);
    pair("--disabled-ink", "--bg", 3);
  });

  it("the cast band shows, and darkens under the pointer", () => {
    pair("--cast-band", "--panel", 1.5);
    pair("--cast-band-on", "--panel", 2);
    expect(resolve("--cast-band-on")).not.toBe(resolve("--cast-band"));
    expect(ruleBody(branches, ".band")).not.toMatch(/(?<!-)opacity/);
  });

  it("burgundy, ochre and amber each keep one meaning", () => {
    const users = (base: string) => [...decls].filter(([, v]) => v.includes(`var(${base}`)).map(([n]) => n);
    expect(users("--base-burgundy").filter((n) => !n.startsWith("--action"))).toEqual([]);
    expect(users("--base-ochre").filter((n) => !/^--(diff|warn-ink|board-diff)/.test(n))).toEqual([]);
    expect(users("--base-amber").filter((n) => !["--board-pay", "--board-mana"].includes(n))).toEqual([]);
    const named = Object.entries(sources).filter(([path, text]) => !path.endsWith("tokens.css") && text.includes("--base-")).map(([path]) => path);
    expect(named).toEqual([]);
  });

  it("disabled controls use a colour, not opacity", () => {
    for (const sel of [".btn:disabled", ".btn.alt:disabled"]) {
      expect(ruleBody(appCss, sel), sel).toContain("--disabled-ink");
      expect(ruleBody(appCss, sel), sel).not.toContain("opacity");
    }
  });

  it("the page is a light colour scheme", () => {
    expect(appCss).toMatch(/color-scheme:\s*light/);
  });

  it("a dash means Expert only", () => {
    expect(ruleBody(appCss, ".chip.none")).not.toMatch(/dashed/);
  });

  it("board roles resolve to the spec's colours", () => {
    const want = { "--board-felt": "--base-forest", "--board-text": "--base-ivory", "--glow": "--base-glow", "--action": "--base-burgundy", "--action-ink": "--base-ivory", "--board-seat-you": "--base-slate", "--board-pay": "--base-amber", "--board-mana": "--base-amber" };
    for (const [role, base] of Object.entries(want)) expect(resolve(role), role).toBe(resolve(base));
  });

  it("states that must look different do", () => {
    for (const [a, b] of [["--glow", "--you"], ["--card-bad", "--atk"], ["--board-pay", "--board-highlight"]]) apart(a, b, 15);
    apart("--board-seat-you", "--board-seat-opp", 40);
    const mix = (role: string) => {
      const m = decls.get(role)?.match(/^color-mix\(in srgb, var\(--base-ivory\) ([\d.]+)%, transparent\)$/);
      expect(m, `${role} is ivory mixed with transparent`).not.toBeNull();
      return Number(m![1]);
    };
    expect(mix("--step-done") - mix("--step-off")).toBeGreaterThanOrEqual(35);
  });

  it("board text reads at 4.5:1", () => {
    for (const fg of ["--board-text", "--count-ink", "--board-diff", "--board-mana"]) pair(fg, "--board-felt", 4.5);
    pair("--board-badge-ink", "--board-badge-fill", 4.5);
    pair("--step-now-ink", "--step-now", 4.5);
    pair("--action-ink", "--action", 4.5);
    pair("--attack-ink", "--attack", 4.5);
    pair("--board-text", "--board-glass", 4.5);
    pair("--hint-ink", "--hint-bg", 4.5);
    pair("--board-quiet-ink", "--board-felt", 4.5);
    pair("--board-note-ink", "--board-glass", 4.5);
    pair("--board-note-ink", "--board-felt", 4.5);
    pair("--board-label", "--board-felt", 4.5);
    pair("--board-who", "--board-felt", 4.5);
  });

  it("the targeting arrow is the target blue", () => {
    expect(resolve("--board-target-arrow")).toBe(resolve("--glow"));
  });

  it("board marks read at 3:1 on forest", () => {
    for (const fg of ["--glow", "--atk", "--board-target-arrow", "--card-bad", "--board-pay", "--board-highlight", "--action-ring", "--board-focus"]) pair(fg, "--board-felt", 3);
  });

  it("a puzzle tile is a light panel with readable ink and a forest hover", () => {
    const tile = ruleBody(appCss, ".tile");
    expect(tile).toMatch(/background:\s*var\(--panel\)/);
    expect(tile).toMatch(/color:\s*var\(--ink\)/);
    expect(tile).toMatch(/border:\s*1px solid var\(--line-strong\)/);
    expect(tile).not.toMatch(/box-shadow/);
    expect(ruleBody(appCss, ".tile:hover")).toMatch(/border-color:\s*var\(--tile-hover\)/);
    expect(["--base-ivory", "--base-ivory-2", "--base-ivory-3", "--base-ivory-4"].map(resolve)).toContain(resolve("--panel"));
    pair("--ink", "--panel", 4.5);
    expect(resolve("--tile-hover")).toBe(resolve("--base-forest"));
    for (const gone of ["--tile-fill", "--tile-line", "--tile-shade"]) expect(decls.has(gone), gone).toBe(false);
  });

  it("the board's shadow and warmth come from the base palette", () => {
    expect(decls.get("--board-drop")).toMatch(/--base-ink\) 13%/);
    expect(decls.get("--board-inner-shade")).toMatch(/--base-black\) 30%/);
    expect(decls.get("--board-warmth")).toMatch(/--base-candle\) 15%/);
    expect(resolve("--base-candle")).toBe("#D9A55C");
  });

  it("no component names --gold or --tgt", () => {
    const own = Object.entries(sources).filter(([path]) => /\/components\/[^/]+\.svelte$|\/app\.css$/.test(path));
    expect(own.length).toBeGreaterThan(5);
    expect(own.filter(([, text]) => /--(gold|tgt)/.test(text)).map(([path]) => path)).toEqual([]);
    expect(decls.has("--gold") || decls.has("--tgt")).toBe(false);
  });

  // The rules in app.css whose selector list holds this exact selector, joined: one piece may be styled across several rules.
  const rulesFor = (sel: string) =>
    [...appCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^}]*)\}/g)]
      .filter((m) => m[1].split(",").some((s) => s.trim() === sel))
      .map((m) => m[2])
      .join(";");

  it("page pieces on the board have board looks", () => {
    for (const sel of [".btn", ".btn.quiet", ".pill", ".popover", ".popover-item:hover:not(:disabled)", ".text-note", ":focus-visible"]) {
      expect(rulesFor(`.table ${sel}`), `.table ${sel}`).toMatch(/var\(--board-/);
    }
    expect(rulesFor(".table .btn")).toMatch(/color:\s*var\(--board-quiet-ink\)/);
    expect(rulesFor(".table .popover")).toMatch(/background:\s*var\(--board-glass\)/);
    expect(rulesFor(".table :focus-visible")).toMatch(/var\(--board-focus\)/);
    expect(rulesFor(".table .btn.count.diff")).toMatch(/var\(--board-diff\)/);
  });

  it("a disabled phase button is flat board colours, not a filter", () => {
    const rule = rulesFor(".btn-go:disabled");
    expect(rule).not.toMatch(/filter|opacity/);
    expect(rule).toMatch(/background:\s*var\(--board-disabled-fill\)/);
    expect(rule).toMatch(/color:\s*var\(--board-disabled-ink\)/);
    // .btn-go.attack ties .btn-go:disabled on specificity, so the disabled rule must come after it.
    expect(appCss.indexOf("\n.btn-go:disabled {")).toBeGreaterThan(appCss.indexOf("\n.btn-go.attack {"));
    pair("--board-disabled-ink", "--board-disabled-fill", 3);
    pair("--board-disabled-ink", "--board-felt", 3);
    // The red ring and its text-shadow belong to the live Attack button; the disabled one wears board roles only.
    expect(rule).toMatch(/box-shadow:[^;]*0 0 0 2px var\(--board-[^;]*0 0 0 3\.5px var\(--board-/);
    expect(rule).not.toMatch(/--attack|--action/);
    expect(rule).toMatch(/text-shadow:\s*none/);
  });

  it("a disabled count and quiet button keep their own ink", () => {
    // .btn:disabled and .btn.count tie on specificity, so the order of the rules is what keeps the ink.
    const at = (css: string, re: RegExp) => css.search(re);
    for (const [css, scope] of [[appCss, ""], [appCss, ".table "]] as const) {
      const disabled = at(css, new RegExp(String.raw`\n${scope.replace(".", String.raw`\.`)}\.btn:disabled\s*\{`));
      expect(disabled, `${scope}.btn:disabled`).toBeGreaterThan(-1);
      // Counts live only in .table, so the page has no count ink or hover to keep.
      for (const k of scope ? ["count", "quiet"] : ["quiet"]) {
        const own = at(css, new RegExp(String.raw`\n${scope.replace(".", String.raw`\.`)}\.btn\.${k}\s*\{`));
        expect(own, `${scope}.btn.${k} follows ${scope}.btn:disabled`).toBeGreaterThan(disabled);
        expect(rulesFor(`${scope}.btn.${k}`), `${scope}.btn.${k}`).toMatch(/(?<![-\w])color:/);
      }
    }
  });

  it("a plain button has no box", () => {
    const rest = rulesFor(".btn");
    expect(rest).toMatch(/border:\s*(0|none)\s*(;|$)/);
    expect(rest).toMatch(/background:\s*none/);
    expect(rest).toMatch(/color:\s*var\(--quiet-ink\)/);
    expect(rulesFor(".btn:hover:not(:disabled)")).toMatch(/--raised-hover/);
    expect(rulesFor(".table .btn")).toMatch(/background:\s*none/);
    expect(rulesFor(".table .btn:hover:not(:disabled)")).toMatch(/--board-hover/);
    // A count keeps the box a plain button no longer gives it, on the page's rule and the table's.
    expect(rulesFor(".btn.count")).toMatch(/border:\s*1px solid/);
    expect(rulesFor(".table .btn.count")).toMatch(/border-color:\s*var\(--board-quiet-line\)/);
    expect(rulesFor(".table .btn.count")).toMatch(/background:\s*var\(--board-raised\)/);
    // Speed is a select: no rule of its own, or Speed stays boxed.
    expect(rulesFor(".btn-group select.btn")).toBe("");
    // Underlined text still gets the 24px target: space-0 vertical padding left Lock in now 22px tall.
    expect(rulesFor(".btn.quiet")).toMatch(/padding:\s*var\(--space-1\) var\(--space-0\)/);
    expect(rulesFor(".btn.quiet:hover:not(:disabled)")).not.toMatch(/--raised-hover|--board-hover/);
    for (const bg of ["--bg", "--panel"]) {
      pair("--quiet-ink", bg, 4.5);
      pair("--disabled-ink", bg, 3);
    }
    pair("--board-quiet-ink", "--board-felt", 4.5);
    pair("--board-disabled-ink", "--board-felt", 3);
  });

  it("No attack is an outlined alternative", () => {
    expect(rulesFor(".table .btn.alt")).toMatch(/border:\s*1px solid/);
    expect(rulesFor(".table .btn.alt")).toMatch(/color:\s*var\(--board-text\)/);
    expect(rulesFor(".table .btn.alt")).toMatch(/border-radius:\s*var\(--radius-pill\)/);
    expect(rulesFor(".table .btn.alt:hover:not(:disabled)")).toMatch(/--board-hover/);
    expect(rulesFor(".table .btn.alt:disabled")).toMatch(/--board-disabled-ink/);
    // .table .btn.alt must follow .table .btn: the two tie on the properties they share.
    expect(appCss.indexOf("\n.table .btn:disabled {")).toBeGreaterThan(-1);
    expect(appCss.indexOf("\n.table .btn.alt {")).toBeGreaterThan(appCss.indexOf("\n.table .btn:disabled {"));
    expect(board).toMatch(/class="sub btn alt"[^\n]*>No attack</);
    expect(board).not.toMatch(/btn quiet"[^\n]*>No attack</);
    pair("--board-text", "--board-felt", 4.5);
    pair("--board-disabled-ink", "--board-felt", 3);
  });
});
