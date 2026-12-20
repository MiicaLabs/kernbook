// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n";
import type { Locale, WorkspaceTreeNode } from "../../ports";
import { workspaceTreeStore } from "../../stores/workspaceTreeStore";
import { SidebarHeader } from "./SidebarHeader";
import { WorkspaceTree } from "./WorkspaceTree";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const handlers = () => ({ onNewNotebook: vi.fn(), onOpenFolder: vi.fn(), onOpenFile: vi.fn() });
const header = (locale: Locale = "en") => {
  const h = handlers();
  render(
    <I18nProvider locale={locale}>
      <SidebarHeader workspaceName="notes" {...h} />
    </I18nProvider>,
  );
  return h;
};

describe("SidebarHeader", () => {
  it("is one compact row: New notebook fills the width, two icon buttons follow", () => {
    header();
    const row = screen.getByTestId("sidebar-header");
    expect(row.className).toContain("flex items-center gap-1");
    const buttons = within(row).getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("data-testid"))).toEqual(["sidebar-new-notebook", "sidebar-open-folder", "sidebar-open-notebook"]);
    expect(buttons[0].className).toContain("flex-1");
  });

  it("has a Plus new-notebook button with no chevron and no dropdown", () => {
    header();
    const button = screen.getByTestId("sidebar-new-notebook");
    expect(button.querySelector("svg.lucide-plus")).toBeTruthy();
    expect(button.querySelector("svg.lucide-chevron-down")).toBeNull();
    expect(screen.queryByTestId("sidebar-new-menu")).toBeNull();
    expect(screen.queryByText(/New scratch notebook|New notebook in folder/)).toBeNull();
  });

  it("calls the host for each action", () => {
    const { onNewNotebook, onOpenFolder, onOpenFile } = header();
    fireEvent.click(screen.getByTestId("sidebar-new-notebook"));
    fireEvent.click(screen.getByTestId("sidebar-open-folder"));
    fireEvent.click(screen.getByTestId("sidebar-open-notebook"));
    expect([onNewNotebook, onOpenFolder, onOpenFile].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("makes Open folder and Open file icon-only buttons with localized accessible names", () => {
    header();
    for (const [id, name, icon] of [
      ["sidebar-open-folder", "Open folder", "lucide-folder-open"],
      ["sidebar-open-notebook", "Open file", "lucide-file-input"],
    ]) {
      const button = screen.getByTestId(id);
      expect(button.getAttribute("aria-label")).toBe(name);
      expect(button.textContent).toBe("");
      expect(button.querySelector(`svg.${icon}`)).toBeTruthy();
    }
    cleanup();
    header("fr");
    expect(screen.getByTestId("sidebar-open-folder").getAttribute("aria-label")).toBe("Ouvrir un dossier");
    expect(screen.getByTestId("sidebar-open-notebook").getAttribute("aria-label")).toBe("Ouvrir un fichier");
    expect(screen.getByTestId("sidebar-new-notebook").textContent).toBe("Nouveau carnet");
  });

  it("shows a tooltip on hover or focus", async () => {
    header();
    fireEvent.focus(screen.getByTestId("sidebar-open-folder"));
    expect((await screen.findAllByText("Open folder")).length).toBeGreaterThan(0);
  });
});

const tree: WorkspaceTreeNode[] = [{ kind: "file", name: "a.md", path: "/w/a.md", file_kind: "md" }];

function TreeWithLocale() {
  const [locale, setLocale] = useState<Locale>("en");
  return (
    <I18nProvider locale={locale}>
      <button onClick={() => setLocale(locale === "en" ? "fr" : "en")}>switch</button>
      <WorkspaceTree
        root="/w"
        tree={tree}
        selectedPath={null}
        onOpen={() => {}}
        onCreate={() => {}}
        onRename={() => {}}
        onMove={() => {}}
        onDelete={() => {}}
        createRequest={{ kind: "notebook", id: 1 }}
      />
    </I18nProvider>
  );
}

describe("workspace tree header and inline creation", () => {
  it("has only the actions menu button in the workspace header", () => {
    render(<WorkspaceTree root="/w" tree={tree} selectedPath={null} onOpen={() => {}} onCreate={() => {}} onRename={() => {}} onMove={() => {}} onDelete={() => {}} />);
    const panel = screen.getByTestId("workspace-tree-panel");
    const heading = panel.querySelector("h2") as HTMLElement;
    const buttons = Array.from(heading.parentElement?.querySelectorAll("button") ?? []);
    expect(buttons.map((b) => b.dataset.testid)).toEqual(["tree-root-menu"]);
  });

  it("localizes the inline placeholder and keeps the typed name and focus when the language switches", () => {
    render(<TreeWithLocale />);
    const input = screen.getByTestId("tree-new-notebook-input") as HTMLInputElement;
    expect(input.getAttribute("placeholder")).toBe("notebook-name.md");
    expect(input.className).toContain("placeholder:text-on-surface-muted");
    fireEvent.change(input, { target: { value: "draft" } });
    input.focus();

    fireEvent.click(screen.getByText("switch"));
    const after = screen.getByTestId("tree-new-notebook-input") as HTMLInputElement;
    expect(after).toBe(input);
    expect(after.value).toBe("draft");
    expect(document.activeElement).toBe(after);
    expect(after.getAttribute("placeholder")).toBe("nom-du-carnet.md");
    expect(after.getAttribute("aria-label")).toBe("Nom du nouveau carnet");
  });

  it("keeps New folder in the right-click menu of a file", async () => {
    workspaceTreeStore.set("/w", "/w", false);
    render(<WorkspaceTree root="/w" tree={tree} selectedPath={null} onOpen={() => {}} onCreate={() => {}} onRename={() => {}} onMove={() => {}} onDelete={() => {}} />);
    fireEvent.contextMenu(screen.getByTestId("tree-file"));
    expect(await screen.findByTestId("tree-menu-new-folder")).toBeTruthy();
  });
});
