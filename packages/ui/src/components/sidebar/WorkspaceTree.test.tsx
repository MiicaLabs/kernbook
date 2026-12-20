// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceTreeNode } from "../../ports";
import { workspaceTreeStore } from "../../stores/workspaceTreeStore";
import { validName, WorkspaceTree } from "./WorkspaceTree";

const ROOT = "/w";
const tree: WorkspaceTreeNode[] = [
  {
    kind: "dir",
    name: "docs",
    path: "/w/docs",
    children: [
      { kind: "dir", name: "deep", path: "/w/docs/deep", children: [{ kind: "file", name: "c.md", path: "/w/docs/deep/c.md", file_kind: "md" }] },
      { kind: "file", name: "b.md", path: "/w/docs/b.md", file_kind: "md" },
    ],
  },
  { kind: "file", name: "a.md", path: "/w/a.md", file_kind: "md" },
];

const handlers = () => ({
  onOpen: vi.fn(),
  onCreate: vi.fn(),
  onRename: vi.fn(),
  onMove: vi.fn(),
  onDelete: vi.fn(),
});
const show = (selectedPath: string | null = null) => {
  const h = handlers();
  render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={selectedPath} {...h} />);
  return h;
};
const names = () => screen.getAllByRole("treeitem").map((e) => e.getAttribute("data-path"));

beforeEach(() => {
  localStorage.clear();
  for (const p of workspaceTreeStore.expanded(ROOT)) workspaceTreeStore.set(ROOT, p, false);
});
afterEach(cleanup);

describe("WorkspaceTree", () => {
  it("shows nested folders collapsed and expands them, remembering the state", () => {
    show();
    expect(names()).toEqual(["/w/docs", "/w/a.md"]);
    fireEvent.click(screen.getAllByTestId("tree-dir")[0]);
    expect(names()).toEqual(["/w/docs", "/w/docs/deep", "/w/docs/b.md", "/w/a.md"]);
    expect(screen.getAllByTestId("tree-dir")[0].getAttribute("aria-expanded")).toBe("true");
    expect(workspaceTreeStore.expanded(ROOT)).toEqual(["/w/docs"]);
    cleanup();
    show();
    expect(names()).toContain("/w/docs/b.md");
  });

  it("opens a notebook on click and marks the selected one", () => {
    const { onOpen } = show("/w/a.md");
    const file = screen.getByTestId("tree-file");
    expect(file.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(file);
    expect(onOpen).toHaveBeenCalledWith("/w/a.md");
  });

  it("navigates with the arrow keys, Enter and Left/Right", () => {
    const { onOpen } = show();
    const treeEl = screen.getByTestId("workspace-tree");
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? treeEl, { key });
    act(() => screen.getAllByRole("treeitem")[0].focus());
    press("ArrowRight");
    expect(names()).toContain("/w/docs/b.md");
    press("ArrowRight");
    expect(document.activeElement?.getAttribute("data-path")).toBe("/w/docs/deep");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(document.activeElement?.getAttribute("data-path")).toBe("/w/docs");
    press("ArrowLeft");
    expect(names()).toEqual(["/w/docs", "/w/a.md"]);
    press("ArrowDown");
    press("Enter");
    expect(onOpen).toHaveBeenCalledWith("/w/a.md");
    press("ArrowUp");
    expect(document.activeElement?.getAttribute("data-path")).toBe("/w/docs");
  });

  it("opens the name input for a create request and creates in the root", () => {
    const h = handlers();
    const handled = vi.fn();
    const view = (request: { kind: "notebook" | "folder"; id: number }) => (
      <WorkspaceTree root={ROOT} tree={tree} selectedPath={null} createRequest={request} onCreateRequestHandled={handled} {...h} />
    );
    const { rerender } = render(view({ kind: "notebook", id: 1 }));
    expect(handled).toHaveBeenCalledTimes(1);
    let input = screen.getByTestId("tree-new-notebook-input");
    fireEvent.change(input, { target: { value: "bad/name" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "idea" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).toHaveBeenCalledWith(ROOT, "idea", "notebook");
    rerender(view({ kind: "folder", id: 2 }));
    input = screen.getByTestId("tree-new-folder-input");
    fireEvent.change(input, { target: { value: "sub" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).toHaveBeenLastCalledWith(ROOT, "sub", "folder");
  });

  it("accepts only names the host can write as one path segment", () => {
    for (const name of ["idea", "idea.md", "  spaced name.md  ", "café-été.md", "笔记.md", "a".repeat(120)]) {
      expect(validName(name), name).toBe(true);
    }
    for (const name of ["", "   ", ".", "..", ".hidden.md", "../escape.md", "sub/slash.md", "back\\slash.md", "a:b.md", "q?.md", "tab\tname", "a".repeat(252)]) {
      expect(validName(name), name).toBe(false);
    }
  });

  it("refuses a name that already exists in the target folder and says why", () => {
    const h = handlers();
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={null} createRequest={{ kind: "notebook", id: 1 }} {...h} />);
    const input = screen.getByTestId("tree-new-notebook-input");
    // `a` becomes `a.md`, which is taken, whatever the case.
    for (const value of ["a", "A.md"]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByTestId("tree-name-error").textContent).toContain("a.md");
    }
    fireEvent.change(input, { target: { value: "../escape.md" } });
    expect(screen.getByTestId("tree-name-error").id).toBe(input.getAttribute("aria-describedby"));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).not.toHaveBeenCalled();
    // A folder named `docs` exists, but a notebook `docs` is written as `docs.md`.
    fireEvent.change(input, { target: { value: "docs" } });
    expect(screen.queryByTestId("tree-name-error")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).toHaveBeenCalledWith(ROOT, "docs", "notebook");
  });

  it("lets a renamed file keep its own name and refuses a sibling's", () => {
    const { onRename } = show();
    act(() => screen.getAllByRole("treeitem")[1].focus());
    fireEvent.keyDown(document.activeElement as Element, { key: "F2" });
    const input = screen.getByTestId("notebook-rename-input");
    fireEvent.change(input, { target: { value: "docs.md" } });
    expect(screen.queryByTestId("tree-name-error")).toBeNull();
    fireEvent.change(input, { target: { value: "A" } });
    expect(screen.queryByTestId("tree-name-error")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("/w/a.md", "A", "file");
  });

  it("creates inside the selected folder and has no icon buttons next to the Files header", () => {
    const h = handlers();
    workspaceTreeStore.set(ROOT, "/w/docs", true);
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath="/w/docs/b.md" createRequest={{ kind: "notebook", id: 1 }} {...h} />);
    const input = screen.getByTestId("tree-new-notebook-input");
    fireEvent.change(input, { target: { value: "n" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).toHaveBeenCalledWith("/w/docs", "n", "notebook");
    expect(screen.queryByTestId("tree-create-notebook")).toBeNull();
    expect(screen.queryByTestId("tree-create-folder")).toBeNull();
  });

  it("renames with F2 and cancels with Escape", () => {
    const { onRename } = show();
    act(() => screen.getAllByRole("treeitem")[1].focus());
    fireEvent.keyDown(document.activeElement as Element, { key: "F2" });
    const input = screen.getByTestId("notebook-rename-input");
    fireEvent.change(input, { target: { value: "z.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("/w/a.md", "z.md", "file");
    const row = screen.getAllByRole("treeitem")[1];
    act(() => row.focus());
    fireEvent.keyDown(row, { key: "F2" });
    fireEvent.keyDown(screen.getByTestId("notebook-rename-input"), { key: "Escape" });
    expect(screen.queryByTestId("notebook-rename-input")).toBeNull();
    expect(onRename).toHaveBeenCalledOnce();
  });

  it("asks before deleting and deletes only after confirmation", async () => {
    const { onDelete } = show();
    const file = screen.getAllByRole("treeitem")[1];
    act(() => file.focus());
    fireEvent.keyDown(file, { key: "Delete" });
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.keyDown(file, { key: "Delete" });
    fireEvent.click(await screen.findByTestId("tree-delete-confirm"));
    expect(onDelete).toHaveBeenCalledWith("/w/a.md");
  });

  it("moves an entry by dropping it onto a folder, but not onto its own parent", () => {
    const { onMove } = show();
    const [dir, file] = screen.getAllByRole("treeitem");
    const data = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(file, { dataTransfer: data });
    fireEvent.drop(dir, { dataTransfer: data });
    expect(onMove).toHaveBeenCalledWith("/w/a.md", "/w/docs");
    fireEvent.dragStart(dir, { dataTransfer: data });
    fireEvent.drop(dir, { dataTransfer: data });
    expect(onMove).toHaveBeenCalledOnce();
  });
});

describe("renaming a notebook from its row", () => {
  it("opens the app menu on right-click instead of the native one", () => {
    show();
    const row = screen.getAllByRole("treeitem")[1];
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    row.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("the favorite entry of the file menu", () => {
  const openMenu = (favorites: string[], onToggleFavorite = vi.fn()) => {
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={null} {...handlers()} favorites={favorites} onToggleFavorite={onToggleFavorite} />);
    const row = screen.getAllByRole("treeitem")[1];
    fireEvent.contextMenu(row);
    return onToggleFavorite;
  };

  it("stars a notebook that is not a favorite yet", async () => {
    const toggle = openMenu([]);
    fireEvent.click(await screen.findByTestId("tree-menu-favorite"));
    expect(toggle).toHaveBeenCalledWith("/w/a.md");
    expect(screen.queryByText("Add to favorites")).toBeNull();
  });

  it("offers to remove a notebook that is a favorite", async () => {
    openMenu(["/w/a.md"]);
    expect((await screen.findByTestId("tree-menu-favorite")).textContent).toBe("Remove from favorites");
  });

  it("is not offered on folders", () => {
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={null} {...handlers()} favorites={[]} onToggleFavorite={vi.fn()} />);
    fireEvent.contextMenu(screen.getAllByRole("treeitem")[0]);
    expect(screen.queryByTestId("tree-menu-favorite")).toBeNull();
  });
});

describe("the menu of the workspace heading", () => {
  const openRootMenu = (extra = {}) => {
    const h = handlers();
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={null} {...h} {...extra} />);
    fireEvent.pointerDown(screen.getByTestId("tree-root-menu"), { button: 0 });
    fireEvent.click(screen.getByTestId("tree-root-menu"));
    return h;
  };

  it("creates a notebook or a folder at the root and offers no Move to or Delete", async () => {
    const h = openRootMenu({ onRenameRoot: vi.fn() });
    expect(await screen.findByTestId("tree-root-menu-new-folder")).toBeTruthy();
    expect(screen.queryByTestId("tree-menu-move")).toBeNull();
    expect(screen.queryByTestId("tree-menu-delete")).toBeNull();
    fireEvent.click(screen.getByTestId("tree-root-menu-new-notebook"));
    const input = await screen.findByTestId("tree-new-notebook-input");
    fireEvent.change(input, { target: { value: "n" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onCreate).toHaveBeenCalledWith(ROOT, "n", "notebook");
  });

  it("renames the workspace through the heading's input", async () => {
    const onRenameRoot = vi.fn();
    openRootMenu({ onRenameRoot });
    fireEvent.click(await screen.findByTestId("tree-root-menu-rename"));
    const input = await screen.findByTestId("tree-root-rename-input");
    fireEvent.change(input, { target: { value: "Team notes" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRenameRoot).toHaveBeenCalledWith("Team notes");
  });

  it("has no Rename without a rename handler", async () => {
    openRootMenu();
    await screen.findByTestId("tree-root-menu-new-folder");
    expect(screen.queryByTestId("tree-root-menu-rename")).toBeNull();
  });
});

describe("the Move to submenu", () => {
  it("lists every folder in tree order, with the current one shown but disabled", async () => {
    render(<WorkspaceTree root={ROOT} tree={tree} selectedPath={null} {...handlers()} />);
    fireEvent.contextMenu(screen.getAllByRole("treeitem")[1]);
    const trigger = await screen.findByTestId("tree-menu-move");
    fireEvent.click(trigger);
    const items = await screen.findAllByRole("menuitem", { name: /^(w|docs|deep)$/ });
    expect(items.map((i) => i.textContent)).toEqual(["w", "docs", "deep"]);
    expect(items.map((i) => i.getAttribute("aria-disabled") === "true" || i.hasAttribute("data-disabled"))).toEqual([true, false, false]);
    const indent = (i: HTMLElement) => Number.parseInt(i.style.paddingLeft, 10);
    expect(indent(items[0]) < indent(items[1]) && indent(items[1]) < indent(items[2])).toBe(true);
  });
});
