import source from "../tokens.css?raw";

export type TokenLine = { name: string; value: string; note: string; group: string };

// The one parser of tokens.css's `--name: value; /* note */` lines, shared by the style page and `size` so they can't diverge.
// `group` is the nearest `/* Heading */` line above (a heading is a comment alone on its line, so wrapped purpose comments don't count).
export function tokenLines(text: string): TokenLine[] {
  const out: TokenLine[] = [];
  let group = "";
  for (const line of text.split("\n")) {
    const head = line.match(/^\s*\/\* ([^*]+?) \*\/\s*$/);
    if (head) group = head[1];
    const t = line.match(/^\s*(--[\w-]+):\s*(.+?);\s*\/\*\s*(.+?)\s*\*\/\s*$/);
    if (t && group) out.push({ name: t[1], value: t[2], note: t[3], group });
  }
  return out;
}

const parsed = new Map(tokenLines(source).map((t) => [t.name, t.value]));

// A size token as a number and its unit, for the TS that mirrors CSS (Reveal's size floor). Throws rather than guess.
export function size(name: string): { n: number; unit: "rem" | "vh" | "px" | "percent" } {
  const m = parsed.get(name)?.match(/^(-?[\d.]+)(rem|vh|px)?$/);
  if (!m) throw new Error(`${name} is not a rem, vh, px or percent size in tokens.css`);
  return { n: Number(m[1]), unit: (m[2] ?? "percent") as "rem" | "vh" | "px" | "percent" };
}
