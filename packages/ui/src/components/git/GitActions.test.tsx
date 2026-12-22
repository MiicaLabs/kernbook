// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import type { GitRepoStatus, KernbookTransport } from "../../ports";
import { GitActions } from "./GitActions";

afterEach(cleanup);
Element.prototype.getAnimations ??= () => [];

const repo = async (over: Partial<GitRepoStatus> = {}): Promise<GitRepoStatus> => ({
  ...(await mockTransport.gitStatus()),
  is_repo: true,
  branch: "main",
  remote_url: "git@github.com:me/notes.git",
  ahead: 0,
  behind: 0,
  staged: [],
  modified: [],
  untracked: [],
  has_conflicts: false,
  conflicted_files: [],
  ...over,
});

function setup(patch: Partial<KernbookTransport> = {}) {
  const onChanged = vi.fn();
  render(
    <TransportProvider transport={{ ...mockTransport, ...patch }}>
      <GitActions strategy="ff_only" defaultMessage="Update a.md" onChanged={onChanged} />
    </TransportProvider>,
  );
  return { onChanged };
}

describe("GitActions", () => {
  it("pulls with the chosen strategy and shows how many commits are behind", async () => {
    const gitPull = vi.fn(mockTransport.gitPull);
    const { onChanged } = setup({ gitStatus: () => repo({ behind: 2 }), gitPull });
    const pull = await screen.findByTestId("git-pull");
    expect(pull.textContent).toContain("2");
    fireEvent.click(pull);
    await waitFor(() => expect(gitPull).toHaveBeenCalledWith("ff_only"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("pushes commits that are ahead, and has nothing to push otherwise", async () => {
    const gitPush = vi.fn(mockTransport.gitPush);
    setup({ gitStatus: () => repo({ ahead: 1 }), gitPush });
    fireEvent.click(await screen.findByTestId("git-push"));
    await waitFor(() => expect(gitPush).toHaveBeenCalled());
    cleanup();
    setup({ gitStatus: () => repo() });
    expect(((await screen.findByTestId("git-push")) as HTMLButtonElement).disabled).toBe(true);
  });

  it("commits changed files with one message, then pushes", async () => {
    const gitCommit = vi.fn(mockTransport.gitCommit);
    const gitPush = vi.fn(mockTransport.gitPush);
    setup({ gitStatus: () => repo({ modified: ["a.md"], untracked: ["b.md"] }), gitCommit, gitPush });
    const push = await screen.findByTestId("git-push");
    expect(push.textContent).toContain("Publish changes");
    fireEvent.click(push);
    const message = (await screen.findByTestId("git-commit-message")) as HTMLInputElement;
    expect(message.value).toBe("Update a.md");
    fireEvent.submit(screen.getByTestId("git-publish-form"));
    await waitFor(() => expect(gitCommit).toHaveBeenCalledWith("Update a.md"));
    await waitFor(() => expect(gitPush).toHaveBeenCalled());
  });

  it("only commits when there is no remote, and explains why Get updates is off", async () => {
    const gitPush = vi.fn(mockTransport.gitPush);
    setup({ gitStatus: () => repo({ remote_url: null, modified: ["a.md"] }), gitPush });
    expect(((await screen.findByTestId("git-pull")) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("git-push"));
    fireEvent.submit(await screen.findByTestId("git-publish-form"));
    await waitFor(() => expect(screen.queryByTestId("git-publish-form")).toBeNull());
    expect(gitPush).not.toHaveBeenCalled();
  });

  it("leaves branches out: no branch name, no branch menu", async () => {
    const gitBranches = vi.fn(async () => [{ name: "main", current: true }, { name: "draft", current: false }]);
    setup({ gitStatus: () => repo(), gitBranches: gitBranches as never });
    const actions = await screen.findByTestId("git-actions");
    expect(screen.queryByTestId("git-branch-menu")).toBeNull();
    expect(actions.textContent).not.toContain("main");
    expect(gitBranches).not.toHaveBeenCalled();
  });

  it("offers Abort sync during a conflict and nothing else that could make it worse", async () => {
    const gitAbortSync = vi.fn(mockTransport.gitAbortSync);
    setup({ gitStatus: () => repo({ has_conflicts: true, conflicted_files: ["a.md"], behind: 1 }), gitAbortSync });
    fireEvent.click(await screen.findByTestId("git-abort"));
    await waitFor(() => expect(gitAbortSync).toHaveBeenCalled());
    expect((screen.getByTestId("git-pull") as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers to start a repository in a plain folder", async () => {
    const gitInit = vi.fn(mockTransport.gitInit);
    setup({ gitStatus: async () => ({ ...(await repo()), is_repo: false }), gitInit });
    fireEvent.click(await screen.findByTestId("git-init"));
    await waitFor(() => expect(gitInit).toHaveBeenCalled());
  });
});
