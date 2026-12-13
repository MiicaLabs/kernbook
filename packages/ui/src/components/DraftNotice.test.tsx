// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DraftNotice } from "./DraftNotice";

afterEach(cleanup);

describe("DraftNotice", () => {
  it("names the folder Save will use and offers to change it", () => {
    const onChooseFolder = vi.fn();
    render(<DraftNotice folder="/Users/demo/Documents/Kernbook" onChooseFolder={onChooseFolder} />);
    expect(screen.getByRole("region", { name: "Draft notebook" }).textContent).toContain(
      "/Users/demo/Documents/Kernbook",
    );
    fireEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    expect(onChooseFolder).toHaveBeenCalledOnce();
  });
});
