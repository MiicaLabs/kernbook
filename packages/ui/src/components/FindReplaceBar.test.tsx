// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FindReplaceBar } from "./FindReplaceBar";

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
