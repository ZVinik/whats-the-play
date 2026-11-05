import { describe, expect, it } from "vitest";
import source from "./Comparison.svelte?raw";

describe("Comparison styles", () => {
  // A note's "Not Counted" reason sits on its own line (compare.ts joins it with a newline); the note is rendered as
  // text, so only white-space shows that break.
  it("a note keeps its line breaks", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.note\s*\{[^}]*white-space:\s*pre-line/);
  });
});
