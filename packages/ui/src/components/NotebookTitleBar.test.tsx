// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotebookTitleBar } from "./NotebookTitleBar";

afterEach(cleanup);

const show = (over: Partial<Parameters<typeof NotebookTitleBar>[0]> = {}) => {
  const props = { name: "plan.md", saved: true, dirty: false, favorite: false, onToggleFavorite: vi.fn(), onRename: vi.fn().mockResolvedValue(undefined), ...over };
  render(<NotebookTitleBar {...props} />);
  return props;
};

describe("NotebookTitleBar", () => {
  it("renames inline on Enter and ignores an unchanged name", async () => {
    const props = show();
    fireEvent.click(screen.getByRole("button", { name: "plan.md" }));
    const input = screen.getByRole("textbox", { name: "Notebook name" });
    fireEvent.change(input, { target: { value: "roadmap.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(props.onRename).toHaveBeenCalledWith("roadmap.md"));

    fireEvent.click(screen.getByRole("button", { name: "plan.md" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Notebook name" }), { key: "Enter" });
    expect(props.onRename).toHaveBeenCalledOnce();
  });

  it("stars a saved notebook, and offers neither star nor rename for a draft", () => {
    const props = show({ favorite: true });
    fireEvent.click(screen.getByRole("button", { name: "Remove from favorites" }));
    expect(props.onToggleFavorite).toHaveBeenCalledOnce();
    cleanup();
    show({ saved: false, name: "Untitled" });
    expect(screen.queryByRole("button", { name: /favorites/ })).toBeNull();
    expect((screen.getByRole("button", { name: "Untitled" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
