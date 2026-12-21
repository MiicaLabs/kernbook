// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "../../context/transport-context";
import type { GitHubAuthState, GitRepoStatus, GitSyncResult, KernbookTransport } from "../../ports";
import { DeviceFlowPanel } from "./DeviceFlowPanel";
import { GitSyncPanel } from "./GitSyncPanel";
import { GitSyncTrigger } from "./GitSyncTrigger";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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
const auth = (patch: Partial<GitHubAuthState> = {}): GitHubAuthState => ({
  connected: false,
  source: "none",
  username: null,
  oauth_configured: true,
  gh_available: false,
  git_user_name: null,
  git_user_email: null,
  ...patch,
});
const fail = (kind: GitSyncResult["error"] extends infer E ? (E extends { kind: infer K } ? K : never) : never, operation: GitSyncResult["operation"] = "push"): GitSyncResult => ({
  operation,
  ok: false,
  auth_source: "none",
  error: { kind, message: "boom", conflicted_files: [] },
  output: "",
});
const ok = (operation: GitSyncResult["operation"]): GitSyncResult => ({ operation, ok: true, auth_source: "native", error: null, output: "" });

const transportWith = (patch: Partial<KernbookTransport> = {}): KernbookTransport => ({
  ...mockTransport,
  gitStatus: async () => repo(),
  githubAuthStatus: async () => auth(),
  ...patch,
});

describe("GitSyncPanel", () => {
  it("offers git init for a folder that is not a repository", async () => {
    const gitInit = vi.fn().mockResolvedValue(repo());
    render(<GitSyncPanel transport={transportWith({ gitStatus: async () => repo({ is_repo: false, branch: null }), gitInit })} strategy="ff_only" />);
    fireEvent.click(await screen.findByTestId("git-init"));
    await waitFor(() => expect(gitInit).toHaveBeenCalledOnce());
  });

  it("shows a clean repository with its branch, GitHub badge and auth source", async () => {
    render(<GitSyncPanel transport={transportWith()} strategy="ff_only" />);
    expect((await screen.findByTestId("git-branch")).textContent).toBe("main");
    expect(screen.getByTestId("git-remote").textContent).toBe("acme/demo");
    expect(screen.getByTestId("git-auth").textContent).toContain("SSH / Git");
    expect(screen.getByTestId("git-clean")).toBeTruthy();
    expect((screen.getByTestId("git-commit") as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the active auth source: gh CLI and the GitHub account", async () => {
    render(<GitSyncPanel transport={transportWith({ gitStatus: async () => repo({ active_auth_source: "gh_cli" }) })} strategy="ff_only" />);
    expect((await screen.findByTestId("git-auth")).textContent).toContain("GitHub CLI (gh)");
    cleanup();
    render(
      <GitSyncPanel
        transport={transportWith({ gitStatus: async () => repo({ active_auth_source: "github_oauth" }), githubAuthStatus: async () => auth({ connected: true, source: "github_oauth", username: "ada" }) })}
        strategy="ff_only"
      />,
    );
    await waitFor(() => expect(screen.getByTestId("git-auth").textContent).toContain("GitHub (@ada)"));
  });

  it("lists changed files and commits with the message", async () => {
    const gitCommit = vi.fn().mockResolvedValue({ sha: "abcdef1234", summary: "add notes", files_committed: 2 });
    const gitStatus = vi.fn().mockResolvedValueOnce(repo({ modified: ["a.md"], untracked: ["b.md"] })).mockResolvedValue(repo());
    render(<GitSyncPanel transport={transportWith({ gitStatus, gitCommit })} strategy="ff_only" />);
    expect((await screen.findByTestId("git-files")).querySelectorAll("li")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("git-commit-message"), { target: { value: "add notes" } });
    fireEvent.click(screen.getByTestId("git-commit"));
    await waitFor(() => expect(gitCommit).toHaveBeenCalledWith("add notes"));
    await waitFor(() => expect(screen.getByTestId("git-clean")).toBeTruthy());
  });

  it("pulls with the strategy from the preferences and pushes", async () => {
    const gitPull = vi.fn().mockResolvedValue(ok("pull"));
    const gitPush = vi.fn().mockResolvedValue(ok("push"));
    render(<GitSyncPanel transport={transportWith({ gitPull, gitPush })} strategy="rebase" />);
    fireEvent.click(await screen.findByTestId("git-pull"));
    await waitFor(() => expect(gitPull).toHaveBeenCalledWith("rebase"));
    fireEvent.click(screen.getByTestId("git-push"));
    await waitFor(() => expect(gitPush).toHaveBeenCalledOnce());
  });

  it("shows a calm conflict warning and aborts the sync", async () => {
    const gitAbortSync = vi.fn().mockResolvedValue(ok("abort"));
    render(
      <GitSyncPanel
        transport={transportWith({ gitStatus: async () => repo({ has_conflicts: true, conflicted_files: ["a.md"] }), gitAbortSync })}
        strategy="ff_only"
      />,
    );
    const warning = await screen.findByTestId("git-conflict");
    expect(warning.textContent).toContain("a.md");
    expect((screen.getByTestId("git-pull") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("git-abort"));
    await waitFor(() => expect(gitAbortSync).toHaveBeenCalledOnce());
  });

  it.each([
    ["auth_required", /needs you to sign in/],
    ["non_fast_forward", /Get updates first, then publish again/],
    ["no_remote", /has no online copy/],
    ["offline", /offline/],
    ["timeout", /too long to answer/],
  ] as const)("explains a %s failure", async (kind, text) => {
    render(<GitSyncPanel transport={transportWith({ gitPush: async () => fail(kind) })} strategy="ff_only" />);
    fireEvent.click(await screen.findByTestId("git-push"));
    const error = await screen.findByTestId("git-error");
    expect(error.textContent).toMatch(text);
    expect(error.getAttribute("data-kind")).toBe(kind);
  });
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

describe("DeviceFlowPanel", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  const challenge = { flow_id: "f1", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in_secs: 900, interval_secs: 5 };

  it("shows the code, copies it, opens the verification page and polls until authorized", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const openExternalUrl = vi.fn().mockResolvedValue(undefined);
    const poll = vi
      .fn()
      .mockResolvedValueOnce({ status: "pending", username: null, message: null, interval_secs: 5 })
      .mockResolvedValueOnce({ status: "authorized", username: "ada", message: null, interval_secs: 5 });
    const onAuthChange = vi.fn();
    const transport = transportWith({ githubDeviceFlowStart: async () => challenge, githubDeviceFlowPoll: poll, openExternalUrl });
    render(<DeviceFlowPanel auth={auth()} transport={transport} onAuthChange={onAuthChange} />);

    fireEvent.click(screen.getByTestId("device-connect"));
    expect((await screen.findByTestId("device-user-code")).textContent).toBe("ABCD-1234");
    fireEvent.click(screen.getByTestId("device-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ABCD-1234"));
    fireEvent.click(screen.getByTestId("device-open"));
    expect(openExternalUrl).toHaveBeenCalledWith("https://github.com/login/device");

    expect(poll).not.toHaveBeenCalled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(poll).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(poll).toHaveBeenCalledTimes(2);
    expect(onAuthChange).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("device-challenge")).toBeNull();
  });

  it("cancels the flow on the host", async () => {
    const githubDeviceFlowCancel = vi.fn().mockResolvedValue(undefined);
    const githubDeviceFlowPoll = vi.fn().mockResolvedValue({ status: "pending", username: null, message: null, interval_secs: 5 });
    render(<DeviceFlowPanel auth={auth()} transport={transportWith({ githubDeviceFlowStart: async () => challenge, githubDeviceFlowCancel, githubDeviceFlowPoll })} onAuthChange={() => {}} />);
    fireEvent.click(screen.getByTestId("device-connect"));
    fireEvent.click(await screen.findByTestId("device-cancel"));
    expect(githubDeviceFlowCancel).toHaveBeenCalledWith("f1");
    expect(screen.queryByTestId("device-challenge")).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(githubDeviceFlowPoll).not.toHaveBeenCalled();
  });

  it("frees the pending flow when the panel is closed", async () => {
    const githubDeviceFlowCancel = vi.fn().mockResolvedValue(undefined);
    const view = render(<DeviceFlowPanel auth={auth()} transport={transportWith({ githubDeviceFlowStart: async () => challenge, githubDeviceFlowCancel })} onAuthChange={() => {}} />);
    fireEvent.click(screen.getByTestId("device-connect"));
    await screen.findByTestId("device-challenge");
    view.unmount();
    expect(githubDeviceFlowCancel).toHaveBeenCalledWith("f1");
  });

  it("shows the connected account and disconnects", async () => {
    const githubAuthDisconnect = vi.fn().mockResolvedValue(undefined);
    const onAuthChange = vi.fn();
    render(
      <DeviceFlowPanel auth={auth({ connected: true, source: "github_oauth", username: "ada" })} transport={transportWith({ githubAuthDisconnect })} onAuthChange={onAuthChange} />,
    );
    expect(screen.getByTestId("device-connected").textContent).toBe("Connected as @ada");
    fireEvent.click(screen.getByTestId("device-disconnect"));
    await waitFor(() => expect(githubAuthDisconnect).toHaveBeenCalledOnce());
    await waitFor(() => expect(onAuthChange).toHaveBeenCalledOnce());
  });

  it("explains the denied outcome and offers to try again", async () => {
    const githubDeviceFlowPoll = vi.fn().mockResolvedValue({ status: "denied", username: null, message: null, interval_secs: 5 });
    render(<DeviceFlowPanel auth={auth()} transport={transportWith({ githubDeviceFlowStart: async () => challenge, githubDeviceFlowPoll })} onAuthChange={() => {}} />);
    fireEvent.click(screen.getByTestId("device-connect"));
    await screen.findByTestId("device-challenge");
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect((await screen.findByTestId("device-error")).textContent).toContain("denied");
    expect(screen.getByTestId("device-connect").textContent).toBe("Try again");
  });

  it("gives SSH and gh guidance when OAuth is not configured or the remote is not on GitHub", () => {
    render(<DeviceFlowPanel auth={auth({ oauth_configured: false })} transport={transportWith()} onAuthChange={() => {}} />);
    expect(screen.getByTestId("device-guidance").textContent).toContain("gh auth login");
    expect(screen.queryByTestId("device-connect")).toBeNull();
    cleanup();
    render(<DeviceFlowPanel auth={auth()} remoteOnGithub={false} transport={transportWith()} onAuthChange={() => {}} />);
    expect(screen.queryByTestId("device-connect")).toBeNull();
    expect(screen.getByText(/not on GitHub/)).toBeTruthy();
  });
});
