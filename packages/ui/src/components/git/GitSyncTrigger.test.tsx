// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "../../context/transport-context";
import type { GitRepoStatus, KernbookTransport } from "../../ports";
import { GitSyncTrigger } from "./GitSyncTrigger";

afterEach(cleanup);

const repo = (patch: Partial<GitRepoStatus> = {}): GitRepoStatus => ({
  is_repo: true,
  branch: "main",
  remote_url: "git@github.com:acme/demo.git",
  github_repo: "acme/demo",
  ahead: 0,
  behind: 0,
  staged: [],
  modified: [],
  untracked: [],
  has_conflicts: false,
  conflicted_files: [],
  active_auth_source: "native",
  ...patch,
});

const transportWith = (patch: Partial<KernbookTransport> = {}): KernbookTransport => ({
  ...mockTransport,
  gitStatus: async () => repo(),
  ...patch,
});

describe("GitSyncTrigger", () => {
  it("reads Versions with changed, ahead and behind counts, without the branch, and opens the history page", async () => {
    const onOpen = vi.fn();
    render(<GitSyncTrigger transport={transportWith({ gitStatus: async () => repo({ modified: ["a"], untracked: ["b"], ahead: 2, behind: 1 }) })} onOpen={onOpen} />);
    const trigger = screen.getByTestId("git-sync-trigger");
    await waitFor(() => expect(screen.getByTestId("git-sync-pill").textContent).toBe("●2↑2↓1"));
    expect(trigger.textContent).toContain("Versions");
    expect(trigger.textContent).not.toContain("main");
    fireEvent.click(trigger);
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
