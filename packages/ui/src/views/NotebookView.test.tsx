// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { NotebookDocument } from "../ports";
import { NotebookView } from "./NotebookView";

afterEach(cleanup);

const DOC: NotebookDocument = {
  path: "/w/a.md",
  default_kernel: "rust",
  crates: [],
  cells: [{ kind: "code", id: "c1", language: "sql", source: "select 1", execution_count: null }],
};

const show = () =>
  render(
    <TransportProvider transport={mockTransport}>
      <NotebookView
        trusted
        doc={DOC}
        cachedOutputs={{}}
        fullWidth={false}
        onUpdateCell={() => {}}
        onInsertCell={() => "new"}
        onDeleteCell={() => {}}
        onRunEnd={() => {}}
        registerRun={() => {}}
        onSetUpRuntime={() => {}}
        onReorder={() => {}}
        onChangePin={() => {}}
      />
    </TransportProvider>,
  );

describe("insert row", () => {
  it("keeps breathing room under a cell without drawing divider rules", () => {
    show();
    const row = screen.getByRole("group", { name: "Insert cell" });
    expect(row.className).toContain("my-2.5");
    expect(row.className).not.toContain("-my-2");
    expect(row.querySelectorAll(".border-t")).toHaveLength(0);
    expect(row.children).toHaveLength(1);
    expect(screen.getByRole("button", { name: "+ Code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Notes" })).toBeTruthy();
    const pills = screen.getByRole("button", { name: "+ Code" }).parentElement!;
    expect(pills.className).toContain("opacity-0");
    expect(pills.className).toContain("group-hover:opacity-100");
    expect(pills.className).toContain("group-focus-within:opacity-100");
  });
});
