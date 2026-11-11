import { describe, expect, it } from "vitest";
import { size, tokenLines } from "./tokens";

describe("tokens", () => {
  it("size reads a token's number and unit", () => {
    expect(size("--pile-min")).toEqual({ n: 3.1, unit: "rem" });
    expect(size("--pile-fill")).toEqual({ n: 9, unit: "percent" });
  });

  it("size throws on an unknown token", () => {
    expect(() => size("--no-such-token")).toThrow();
  });

  it("size throws on a unit it does not read", () => {
    expect(() => size("--text-body")).not.toThrow(); // px is read
    expect(() => size("--font-ui")).toThrow();
  });

  it("tokenLines gives each token its note and the heading above it", () => {
    const lines = tokenLines("  /* A */\n  --x: 1rem; /* the x */\n  /* B */\n  --y: 2px; /* the y */\n");
    expect(lines).toEqual([
      { name: "--x", value: "1rem", note: "the x", group: "A" },
      { name: "--y", value: "2px", note: "the y", group: "B" },
    ]);
  });
});
