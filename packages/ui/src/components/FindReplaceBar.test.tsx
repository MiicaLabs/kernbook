// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FindReplaceBar, highlightMatches } from "./FindReplaceBar";

afterEach(cleanup);

const cells = [
  { id: "a", source: "name = 1\nprint(name)" },
  { id: "b", source: "select name", readonly: true },
];

describe("FindReplaceBar", () => {
  it("counts matches across cells and steps through them", () => {
    render(<FindReplaceBar cells={cells} withReplace={false} onReplace={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: "name" } });
    expect(screen.getByRole("status").textContent).toBe("1/3");
    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    expect(screen.getByRole("status").textContent).toBe("3/3");
  });

  it("replaces all matches but leaves read-only cells alone", () => {
    const onReplace = vi.fn();
    render(<FindReplaceBar cells={cells} withReplace onReplace={onReplace} onClose={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: "name" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Replace with" }), { target: { value: "user" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace all" }));
    expect(onReplace).toHaveBeenCalledOnce();
    expect(onReplace).toHaveBeenCalledWith("a", "user = 1\nprint(user)");
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<FindReplaceBar cells={cells} withReplace={false} onReplace={() => {}} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Find" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("highlightMatches", () => {
  it("paints the matches of cell sources only, and singles out the current one", () => {
    const sets = new Map<string, Range[]>();
    vi.stubGlobal("Highlight", class { ranges: Range[]; constructor(...r: Range[]) { this.ranges = r; } });
    Object.assign(CSS, { highlights: { set: (k: string, h: { ranges: Range[] }) => sets.set(k, h.ranges), delete: (k: string) => sets.delete(k) } });
    document.body.innerHTML = `<div data-cell-id="a"><span>name chip</span><p data-cell-source>Name and name</p><section data-cell-output>name</section></div><div data-cell-id="b"><div data-cell-source>name</div></div>`;
    const clear = highlightMatches("name", false, "a", 1);
    expect(sets.get("find-match")?.map((r) => r.toString())).toEqual(["Name", "name"]);
    expect(sets.get("find-current")?.map((r) => r.startOffset)).toEqual([9]);
    clear();
    expect(sets.size).toBe(0);
    vi.unstubAllGlobals();
  });
});
