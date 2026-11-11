import { describe, expect, it } from "vitest";
import source from "../tokens.css?raw";
import appCss from "../app.css?raw";
import { NAMED } from "./colours";
import branches from "../components/Branches.svelte?raw";

// Every component and stylesheet, as design.test reads them, to check that none names a base token.
const sources = import.meta.glob<string>("/src/**/*.{svelte,css}", { query: "?raw", import: "default", eager: true });

// The palette guard: roles read the base palette instead of holding raw colours, and contrast is tested on resolved hexes.
// Test-only on purpose. It builds no string from an undeclared name, because design.test's "every var() names a declared
// property" scans every .ts file, this one included.
const decls = new Map([...source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

// Follows a role's var() chain to an opaque hex. Anything else (a gradient, color-mix, a translucent #rrggbbaa) is null, so a
// contrast pair on it fails loudly instead of passing on a colour nobody measured.
export function resolve(name: string): string | null {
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

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(full(a)), luminance(full(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Pairs are of role names. A null on either side is a failure, whatever the floor.
export function pair(fg: string, bg: string, floor: number) {
  const [f, b] = [resolve(fg), resolve(bg)];
  expect(f, `${fg} resolves to an opaque hex`).not.toBeNull();
  expect(b, `${bg} resolves to an opaque hex`).not.toBeNull();
  expect(contrast(f!, b!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(floor);
}

// Roles still holding a raw colour. Tasks 2 and 3 move them onto base tokens; the list only shrinks and is empty at Task 3's end.
export const PALETTE_PENDING: string[] = [
  "--shadow", "--gold", "--shadow-solid", "--tile-fill-top", "--tile-fill-bottom", "--tile-line",
  "--tile-shade", "--atk", "--tgt", "--action-top", "--action-mid", "--action-bottom", "--action-edge", "--action-ring",
  "--action-glow", "--action-ink", "--action-shine", "--attack-top", "--attack-mid", "--attack-bottom", "--attack-edge",
  "--attack-ink", "--shade-soft", "--count-ink", "--count-hover", "--count-hover-line",
  "--hint-bg", "--hint-line", "--hint-ink", "--alert-ink", "--step-off", "--step-now", "--step-now-deep", "--step-now-ink",
  "--board-felt", "--board-warmth", "--board-vignette", "--board-grain-light", "--board-grain-dark", "--board-rim",
  "--board-who", "--board-mana", "--board-amber", "--board-label", "--board-seat-you", "--board-seat-opp",
  "--board-disc-shine", "--board-disc-rays", "--board-disc-edge", "--board-emblem-dark", "--board-emblem-halo", "--board-well",
  "--board-tgt-dark", "--board-atk-dark", "--board-badge-rim", "--board-badge-fill", "--board-badge-ink", "--board-chevron",
  "--board-library-back", "--board-library-edge", "--board-count-ink", "--board-shade", "--board-pile-empty",
  "--board-name-ink", "--board-stack-back", "--board-stack-ring", "--board-arrow", "--card-hover-glow", "--card-playable-ring",
  "--card-bad", "--card-count-bg", "--card-count-ink", "--card-text-bg", "--card-text-edge", "--card-text-ink",
  "--card-mark-ink", "--card-pt-fill", "--card-hurt-fill", "--card-hit",
];

const RAW = new RegExp(String.raw`#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|(?<![\w-])(${NAMED.join("|")})\b(?!-)`, "i");
const raw = [...decls].filter(([, v]) => RAW.test(v)).map(([n]) => n);

describe("palette", () => {
  it("the base palette holds the user's seven values", () => {
    const seven = { ivory: "#F5F1E7", ink: "#232722", "gray-green": "#595F54", forest: "#193B32", burgundy: "#843D4B", slate: "#365A86", "warm-gray": "#D8D0BF" };
    for (const [name, hex] of Object.entries(seven)) expect(resolve(`--base-${name}`), name).toBe(hex);
  });

  it("raw colours appear only in the Base palette group", () => {
    expect(raw.filter((n) => !n.startsWith("--base-") && !PALETTE_PENDING.includes(n))).toEqual([]);
  });

  it("PALETTE_PENDING names are exact", () => {
    expect(PALETTE_PENDING.filter((n) => !raw.includes(n) || n.startsWith("--base-"))).toEqual([]);
    expect(new Set(PALETTE_PENDING).size).toBe(PALETTE_PENDING.length);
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

  it("the cast band shows", () => {
    pair("--cast-band", "--panel", 1.15);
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
    for (const sel of [".btn:disabled", ".btn-group .btn:disabled"]) {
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
});
