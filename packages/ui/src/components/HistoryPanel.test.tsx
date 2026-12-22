// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import type { Revision } from "../ports";
import { HistoryPanel } from "./HistoryPanel";

afterEach(cleanup);

const rev = (id: number, parentId: number | null, over: Partial<Revision> = {}): Revision => ({
  id,
  notebookPath: "/w/a.md",
  sha: `s${id}`,
  title: null,
  change: "{}",
  source: "save",
  parentId,
  gitCommitOid: null,
  createdAt: 1_700_000_000 + id,
  bytes: 1,
  ...over,
});

const show = (revisions: Revision[], locale: "en" | "fr" = "en") => {
  const onOpen = vi.fn();
  render(
    <I18nProvider locale={locale}>
      <HistoryPanel revisions={revisions} onOpen={onOpen} />
    </I18nProvider>,
  );
  return onOpen;
};

describe("HistoryPanel", () => {
  it("lists the newest revision first, marks it current, and opens one on click", () => {
    const onOpen = show([rev(2, 1, { title: "Draft two" }), rev(1, null)]);
    const items = screen.getAllByRole("button");
    expect(items[0].textContent).toContain("Draft two");
    expect(items[0].textContent).toContain("Current");
    fireEvent.click(screen.getByTestId("history-item-1"));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it("indents the branch a restore left behind", () => {
    // 1 -> 2, then a restore of 1 gives 3.
    show([rev(3, 1, { source: "restore" }), rev(2, 1), rev(1, null)]);
    expect(screen.getByTestId("history-item-3").dataset.depth).toBe("0");
    expect(screen.getByTestId("history-item-2").dataset.depth).toBe("1");
    expect(screen.getByTestId("history-item-3").textContent).toContain("Restored");
  });

  it("shows the Git commit of a revision", () => {
    show([rev(1, null, { gitCommitOid: "0123456789" })]);
    expect(screen.getByTestId("history-item-1").textContent).toContain("0123456");
  });

  it("says so when there is no history, in French too", () => {
    show([], "fr");
    expect(screen.getByTestId("history-empty").textContent).toContain("Aucune révision");
  });
});
