import { expect, it } from "vitest";
import { parseRoute } from "./route";

it("reads a puzzle ID from the hash", () => {
  expect(parseRoute("#/p/TST-001")).toEqual({ page: "puzzle", id: "TST-001" });
});

it("treats an ID that doesn't look like one as the list", () => {
  expect(parseRoute("#/p/../etc")).toEqual({ page: "list" });
  expect(parseRoute("#/p/tst-001")).toEqual({ page: "list" });
  expect(parseRoute("#/p/TST-1")).toEqual({ page: "list" });
});

it("treats an empty hash as the list", () => {
  expect(parseRoute("")).toEqual({ page: "list" });
});
