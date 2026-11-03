// @vitest-environment node
import css from "../app.css?raw";
import { expect, it } from "vitest";

// The board's cards are sized to its width, so the page's height grows with its width. Were the scrollbar's strip
// not reserved, a window between the two heights would loop: the scrollbar appears, the cards shrink, the page fits,
// the scrollbar goes, the cards grow (HOB-003 at a 921 px tall viewport flipped ~10 times a second). jsdom has no
// layout, so this pins the rule; the headless size sweep is what proved it.
it("reserves the scrollbar's strip, so the page width never depends on the scrollbar", () => {
  expect(css).toMatch(/html\s*\{[^}]*scrollbar-gutter:\s*stable;/);
});
