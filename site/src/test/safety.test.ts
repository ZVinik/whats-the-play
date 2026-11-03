import { describe, expect, it } from "vitest";

// Content-Security-Policy backs these rules up at runtime; this keeps the source honest before it ships.
const sources = import.meta.glob<string>("/src/**/*.{ts,svelte,js,css,html}", { query: "?raw", import: "default", eager: true });
const files = Object.entries(sources).filter(([path]) => !path.endsWith("safety.test.ts"));

describe("source safety", () => {
  it("scans the source", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("no HTML sinks in source", () => {
    const sinks = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\{@html/;
    expect(files.filter(([, text]) => sinks.test(text)).map(([path]) => path)).toEqual([]);
  });

  // style-src 'self' blocks inline style attributes and the style elements Svelte transitions inject.
  // Use classes and style: directives. Only markup is scanned: script and style blocks may say anything.
  it("no inline styles or transitions in components", () => {
    const bad = files
      .filter(([path]) => path.endsWith(".svelte"))
      .map(([path, text]) => [path, text.replace(/<(script|style)[\s\S]*?<\/\1>/g, "")] as const)
      .filter(([, markup]) => /\s(style=|(transition|animate|in|out):\w)/.test(markup));
    expect(bad.map(([path]) => path)).toEqual([]);
  });
});
