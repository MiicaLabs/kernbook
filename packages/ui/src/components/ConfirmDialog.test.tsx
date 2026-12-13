// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

afterEach(cleanup);

const show = (props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog
      open
      title="Discard?"
      description="Edits were not saved."
      confirmLabel="Discard"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { onConfirm, onCancel };
};

describe("ConfirmDialog", () => {
  it("has no close button besides the cancel action", () => {
    show();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Discard"]);
  });

  it("cancels on the cancel button and on Escape without confirming", () => {
    const { onConfirm, onCancel } = show({ cancelLabel: "Keep editing" });
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("confirms and renders the extra action after the confirm one", () => {
    const { onConfirm } = show({ extra: <button>Save and quit</button> });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Cancel",
      "Discard",
      "Save and quit",
    ]);
  });

  it("shows the icon beside the title and draws no separator above the actions", () => {
    show({ icon: <svg data-testid="intent" /> });
    expect(screen.getByTestId("intent")).toBeTruthy();
    const footer = screen.getByRole("alertdialog").querySelector('[data-slot="alert-dialog-footer"]');
    expect(footer?.className).toContain("border-t-0");
  });
});
