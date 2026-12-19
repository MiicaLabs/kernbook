import { describe, expect, it } from "vitest";
import { cellsToRun } from "./run-scope";

const cells = ["a", "b", "c"].map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe("cellsToRun", () => {
  it("splits the notebook at the focused cell", () => {
    expect(ids(cellsToRun(cells, "b", "all"))).toEqual(["a", "b", "c"]);
    expect(ids(cellsToRun(cells, "b", "above"))).toEqual(["a"]);
    expect(ids(cellsToRun(cells, "b", "fromHere"))).toEqual(["b", "c"]);
  });

  it("runs nothing above and everything from here without a focused cell", () => {
    expect(cellsToRun(cells, "", "above")).toEqual([]);
    expect(ids(cellsToRun(cells, "gone", "fromHere"))).toEqual(["a", "b", "c"]);
  });
});
