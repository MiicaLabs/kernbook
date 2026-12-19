// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { CodeCell } from "./CodeCell";
import type { CellActions } from "./cells/CellActions";

afterEach(cleanup);

function show(props: { readonly?: boolean; actions?: Omit<CellActions, "onDelete" | "onClearOutput" | "readonly">; onDelete?: () => void }) {
  render(
    <TransportProvider transport={mockTransport}>
      <CodeCell
        notebookPath=""
        cellIndex={0}
        cell={{ id: "c1", language: "python", code: "x = 1" }}
        focused
        trusted
        onFocus={() => {}}
        onChangeCode={() => {}}
        onChangeLanguage={() => {}}
        onDelete={props.onDelete ?? (() => {})}
        readonly={props.readonly}
        actions={props.actions}
      />
    </TransportProvider>,
  );
}

describe("cell toolbar", () => {
  it("runs the notebook's actions and leaves the missing ones disabled", () => {
    const onMoveDown = vi.fn();
    const onToggleReadonly = vi.fn();
    const onDelete = vi.fn();
    show({ actions: { onMoveDown, onToggleReadonly }, onDelete });
    const toolbar = screen.getByTestId("cell-toolbar");
    expect((toolbar.querySelector('[aria-label="Move up"]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(toolbar.querySelector('[aria-label="Move down"]')!);
    fireEvent.click(toolbar.querySelector('[aria-label="Make cell read-only"]')!);
    fireEvent.click(toolbar.querySelector('[aria-label="Delete cell"]')!);
    expect(onMoveDown).toHaveBeenCalledOnce();
    expect(onToggleReadonly).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("marks a read-only cell and locks its editor", () => {
    show({ readonly: true, actions: { onToggleReadonly: () => {} } });
    expect(screen.getByTestId("cell-readonly").textContent).toContain("Read-only");
    expect(document.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("false");
    expect(screen.getByRole("button", { name: "Allow editing" }).getAttribute("aria-pressed")).toBe("true");
  });
});
