import { describe, expect, it } from "vitest";
import source from "./Hand.svelte?raw";

// Your hand keeps one card width at any count (Arena), and overlaps by a negative margin when the row can't hold it, as the
// opponent's backs do. 100% would be circular on the shrink-to-fit .hand, so the row is measured with --width.
describe("your hand's size", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("is --hand whatever the count, and overlaps instead of shrinking", () => {
    expect(style).toMatch(/(?::global\()?\.expert\)? \.hand\s*\{[^}]*--w:\s*var\(--hand\);/);
    expect(style).toMatch(/(?::global\()?\.expert\)? \.hand\s*\{[^}]*--m:\s*min\(8px, calc\(\(var\(--width\) - var\(--space-3\) - var\(--count\) \* var\(--hand\)\) \/ \(var\(--count\) - 1\)\)\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.fan\s*\{[^}]*margin-left:\s*var\(--m\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.apart\s*\{[^}]*margin-left:\s*calc\(var\(--m\) \+ var\(--space-3\)\)/);
  });
});
