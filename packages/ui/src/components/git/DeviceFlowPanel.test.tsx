// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "../../context/transport-context";
import type { GitHubAuthState, KernbookTransport } from "../../ports";
import { DeviceFlowPanel } from "./DeviceFlowPanel";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

const transportWith = (patch: Partial<KernbookTransport> = {}): KernbookTransport => ({
  ...mockTransport,
  githubAuthStatus: async () => auth(),
  ...patch,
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
