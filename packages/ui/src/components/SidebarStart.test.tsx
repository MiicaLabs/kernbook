// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecentWorkspace } from "../ports";
import { SidebarStart } from "./SidebarStart";

afterEach(cleanup);

const recent = (name: string): RecentWorkspace => ({
  path: `/Users/demo/${name}`,
  name,
  dir: "~",
  last_opened_at: 0,
  trusted: false,
});

const show = (workspaces: RecentWorkspace[]) => {
  const props = { onOpenWorkspace: vi.fn(), onOpenFolder: vi.fn(), onNewNotebook: vi.fn() };
  render(<SidebarStart workspaces={workspaces} {...props} />);
  return props;
};

describe("SidebarStart", () => {
  it("offers the two ways to start and reopens a recent folder", () => {
    const { onOpenFolder, onNewNotebook, onOpenWorkspace } = show([recent("notes")]);
    fireEvent.click(screen.getByRole("button", { name: "Open folder…" }));
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.click(screen.getByRole("button", { name: /notes/ }));
    expect(onOpenFolder).toHaveBeenCalledOnce();
    expect(onNewNotebook).toHaveBeenCalledOnce();
    expect(onOpenWorkspace).toHaveBeenCalledWith("/Users/demo/notes");
  });

  it("lists at most five recent folders, and none when there are none", () => {
    show(["a", "b", "c", "d", "e", "f"].map(recent));
    expect(screen.getAllByRole("button", { name: /^[a-f]/ })).toHaveLength(5);
    cleanup();
    show([]);
    expect(screen.queryByRole("region", { name: "Recent workspaces" })).toBeNull();
  });
});
