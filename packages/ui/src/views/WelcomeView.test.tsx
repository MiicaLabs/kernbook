// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecentWorkspace } from "../ports";
import { WelcomeView } from "./WelcomeView";

afterEach(cleanup);

const now = Math.floor(Date.now() / 1000);
const workspaces: RecentWorkspace[] = [
  { path: "/Users/me/Documents/Kernbook", name: "Kernbook", dir: "~/Documents/Kernbook", last_opened_at: now - 7200, trusted: true },
  { path: "/Users/me/code/app", name: "app", dir: "~/code/app", last_opened_at: now - 172800, trusted: false },
];

const show = (props: Partial<Parameters<typeof WelcomeView>[0]> = {}) => {
  const handlers = {
    onOpenWorkspace: vi.fn(),
    onRemoveWorkspace: vi.fn(),
    onOpenFolder: vi.fn(),
    onNewNotebook: vi.fn(),
    onOpenNotebook: vi.fn(),
    onOpenStarter: vi.fn(),
    onOpenDoctor: vi.fn(),
  };
  render(
    <WelcomeView
      workspaces={workspaces}
      needsAttention={false}
      starterExists
      shortcuts={{ palette: "⌘P", newNotebook: "⌘N", openNotebook: "⌘O" }}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

describe("WelcomeView", () => {
  it("lists recent workspaces with path, trust and an opening action", () => {
    const { onOpenWorkspace } = show();
    expect(screen.getByRole("heading", { name: "Pick up where you left off" })).toBeTruthy();
    expect(screen.getByText("~/Documents/Kernbook")).toBeTruthy();
    expect(screen.getByText("Trusted")).toBeTruthy();
    expect(screen.getByText("Restricted")).toBeTruthy();
    fireEvent.click(screen.getByText("app"));
    expect(onOpenWorkspace).toHaveBeenCalledWith("/Users/me/code/app");
  });

  it("forgets a workspace without opening it", () => {
    const { onRemoveWorkspace, onOpenWorkspace } = show();
    fireEvent.click(screen.getByRole("button", { name: "Remove app from recent workspaces" }));
    expect(onRemoveWorkspace).toHaveBeenCalledWith("/Users/me/code/app");
    expect(onOpenWorkspace).not.toHaveBeenCalled();
  });

  it("explains an empty list and still offers to open a folder", () => {
    const { onOpenFolder } = show({ workspaces: [] });
    expect(screen.getByText("Workspaces you open will show up here.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Folder…" }));
    expect(onOpenFolder).toHaveBeenCalledOnce();
  });

  it("offers to create the starter notebook when welcome.md is missing", () => {
    const { onOpenStarter } = show({ starterExists: false });
    expect(screen.queryByRole("button", { name: /Open Starter Notebook/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Create Starter Notebook/ }));
    expect(onOpenStarter).toHaveBeenCalledOnce();
  });

  it("names the starter action neutrally until it knows whether welcome.md exists", () => {
    show({ starterExists: undefined });
    expect(screen.getByRole("button", { name: /^Starter Notebook/ })).toBeTruthy();
  });

  it("offers the quick actions with their shortcuts", () => {
    const { onNewNotebook, onOpenNotebook, onOpenStarter } = show();
    fireEvent.click(screen.getByRole("button", { name: /New Notebook/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open Notebook…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open Starter Notebook/ }));
    expect([onNewNotebook, onOpenNotebook, onOpenStarter].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect(screen.getByText("⌘N")).toBeTruthy();
    expect(screen.getByText("⌘O")).toBeTruthy();
    expect(screen.getByText("⌘P")).toBeTruthy();
  });

  it("shows the environment notice only when a check failed", () => {
    const { onOpenDoctor } = show();
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    const again = show({ needsAttention: true });
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check Environment" }));
    expect(again.onOpenDoctor).toHaveBeenCalledOnce();
    expect(onOpenDoctor).not.toHaveBeenCalled();
  });
});
