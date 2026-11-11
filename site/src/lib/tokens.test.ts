import { describe, expect, it, vi } from "vitest";
import { size, tokenLines } from "./tokens";

describe("tokens", () => {
  it("size reads a token's number and unit", () => {
    expect(size("--pile-min")).toEqual({ n: 3.1, unit: "rem" });
    expect(size("--pile-fill")).toEqual({ n: 9, unit: "percent" });
  });

  it("size throws on an unknown token", () => {
    expect(() => size("--no-such-token")).toThrow();
  });

  // size() parses tokens.css at import, so the synthetic cases swap that file for a fixture and load a fresh copy.
  it("size throws on a unit it does not read", async () => {
    vi.resetModules();
    vi.doMock("../tokens.css?raw", () => ({
      default: "  /* G */\n  --tst-px: 16px; /* read */\n  --tst-em: 1em; /* not read */\n  --tst-pct: 50%; /* not read */\n  --tst-stack: a, b; /* not a size */\n",
    }));
    try {
      const { size: fixtureSize } = await import("./tokens");
      expect(() => fixtureSize("--tst-px")).not.toThrow(); // px is read
      for (const name of ["--tst-em", "--tst-pct", "--tst-stack"]) expect(() => fixtureSize(name), name).toThrow();
    } finally {
      vi.doUnmock("../tokens.css?raw");
      vi.resetModules();
    }
  });

  it("tokenLines gives each token its note and the heading above it", () => {
    const lines = tokenLines("  /* A */\n  --x: 1rem; /* the x */\n  /* B */\n  --y: 2px; /* the y */\n");
    expect(lines).toEqual([
      { name: "--x", value: "1rem", note: "the x", group: "A" },
      { name: "--y", value: "2px", note: "the y", group: "B" },
    ]);
  });
});
