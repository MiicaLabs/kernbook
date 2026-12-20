// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernbookTransport } from "../ports";
import { GitView } from "./GitView";

afterEach(cleanup);

const view = (patch: Partial<KernbookTransport>, unsaved = false) => {
  const onBranchSwitched = vi.fn();
  render(
    <TransportProvider transport={{ ...mockTransport, ...patch }}>
      <GitView strategy="ff_only" unsaved={unsaved} onChanged={() => {}} onBranchSwitched={onBranchSwitched} />
    </TransportProvider>,
  );
  return onBranchSwitched;
};

const branches = async () => [
  { name: "main", current: true },
  { name: "draft", current: false },
];

describe("GitView", () => {
  it("reads the working tree again on Refresh", async () => {
    const gitStatus = vi.fn(mockTransport.gitStatus);
    view({ gitStatus });
    await waitFor(() => expect(gitStatus).toHaveBeenCalled());
    const before = gitStatus.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(gitStatus.mock.calls.length).toBeGreaterThan(before));
  });

  it("lists the history and switches branch, then asks for the notebook to be read again", async () => {
    const gitSwitchBranch = vi.fn(mockTransport.gitSwitchBranch);
    const onBranchSwitched = view({
      gitBranches: branches,
      gitLog: async () => [{ sha: "abcdef1234", summary: "Add notes", author: "Ada", timestamp: 1_700_000_000 }],
      gitSwitchBranch,
    });
    expect(await screen.findByText("Add notes")).toBeTruthy();
    expect(screen.getByText("abcdef1")).toBeTruthy();
    fireEvent.click(await screen.findByTestId("git-switch-draft"));
    await waitFor(() => expect(onBranchSwitched).toHaveBeenCalledOnce());
    expect(gitSwitchBranch).toHaveBeenCalledWith("draft", false);
  });

  it("blocks switching while the open notebook has unsaved edits", async () => {
    view({ gitBranches: branches }, true);
    const button = (await screen.findByTestId("git-switch-draft")) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
