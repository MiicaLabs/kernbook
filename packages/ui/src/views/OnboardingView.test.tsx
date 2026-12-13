// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LanguageState, LanguageStatus } from "../lib/language-status";
import { OnboardingView } from "./OnboardingView";

afterEach(cleanup);

const statuses = (python: LanguageState, rust: LanguageState): LanguageStatus[] => [
  { id: "notes", name: "Notes", state: "ready" },
  { id: "sql", name: "SQL", state: "ready" },
  { id: "python", name: "Python", state: python },
  { id: "rust", name: "Rust", state: rust },
];

const show = (list = statuses("ready", "ready"), notice?: { message: string; detail?: string }) => {
  const props = { onCheck: vi.fn(), onSetUp: vi.fn(), onContinue: vi.fn(), onOpenDoctor: vi.fn() };
  render(<OnboardingView statuses={list} notice={notice} paletteShortcut="⌘P" {...props} />);
  return props;
};

describe("OnboardingView", () => {
  it("names kernbook and lists the four languages in order, with no 'Optional' label", () => {
    show();
    expect(screen.getByRole("heading", { name: "Welcome to kernbook" })).toBeTruthy();
    const items = within(screen.getByRole("region", { name: "Languages" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "NotesReady",
      "SQLReady",
      "PythonReady",
      "RustReady",
    ]);
    expect(document.body.textContent).not.toMatch(/optional/i);
  });

  it("shows missing languages as 'Not detected' and still lets the user continue", () => {
    const { onContinue } = show(statuses("missing", "missing"));
    expect(screen.getAllByText("Not detected")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenCalledWith("starter", true);
  });

  it("offers Configure only for a missing language that has a setup", () => {
    const { onSetUp } = show(statuses("missing", "ready"));
    const buttons = screen.getAllByRole("button", { name: "Configure" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onSetUp).toHaveBeenCalledWith("python");
  });

  it("shows a language being configured", () => {
    show(statuses("ready", "configuring"));
    expect(screen.getByText("Configuring…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Configure" })).toBeNull();
  });

  it("re-reads the environment when the window regains focus, with no check button", () => {
    const { onCheck } = show();
    expect(screen.queryByRole("button", { name: "Check Environment" })).toBeNull();
    expect(onCheck).not.toHaveBeenCalled();
    fireEvent.focus(window);
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it("shows no version badge", () => {
    show();
    expect(screen.queryByText("v1")).toBeNull();
  });

  it("explains a setup that stopped and opens Doctor for the details", () => {
    const { onOpenDoctor } = show(statuses("ready", "missing"), {
      message: "Rust setup stopped on an error.",
      detail: "rustup not found",
    });
    expect(screen.getByRole("alert").textContent).toContain("Rust setup stopped on an error.");
    expect(screen.getByText("rustup not found")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Doctor" }));
    expect(onOpenDoctor).toHaveBeenCalledOnce();
  });

  it("shows no alert when nothing went wrong", () => {
    show();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("passes the chosen workspace and the trust switch to Continue", () => {
    const { onContinue } = show();
    fireEvent.click(screen.getByRole("switch", { name: "Trust this new folder" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenLastCalledWith("starter", false);

    fireEvent.click(screen.getByRole("radio", { name: /Open Existing Folder/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenLastCalledWith("open", false);
  });

  it("reminds the real palette shortcut", () => {
    show();
    expect(screen.getByText("⌘P")).toBeTruthy();
  });
});
