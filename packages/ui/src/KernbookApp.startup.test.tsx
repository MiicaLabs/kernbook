// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, it, expect } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { KernbookTransport } from "./ports";

afterEach(cleanup);

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const withWorkspace = (workspace_dir: string, extra: Partial<KernbookTransport> = {}): KernbookTransport => ({
  ...mockTransport,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir }),
  ...extra,
});

const HOME_TITLE = "Pick up where you left off";
const SETUP_TITLE = "Plain Markdown notebooks that actually run.";

describe("startup", () => {
  it("shows only a loading state until the host has answered, then the right screen", async () => {
    let release: (value: Awaited<ReturnType<KernbookTransport["getOnboardingCompleted"]>>) => void = () => {};
    const slow = withWorkspace("", {
      getOnboardingCompleted: () => new Promise((resolve) => (release = resolve)),
    });
    render(<KernbookApp transport={slow} />);
    await screen.findByRole("status", { name: "Loading kernbook" });
    expect(screen.queryByText(HOME_TITLE)).toBeNull();
    expect(screen.queryByText(SETUP_TITLE)).toBeNull();
    expect(screen.queryByRole("button", { name: /Doctor/ })).toBeNull();

    release(false);
    await screen.findByText(SETUP_TITLE);
    expect(screen.queryByRole("status", { name: "Loading kernbook" })).toBeNull();
    expect(screen.queryByText(HOME_TITLE)).toBeNull();
  });

  it("goes straight to Home once the setup is done", async () => {
    render(<KernbookApp transport={withWorkspace("")} />);
    await screen.findByText(HOME_TITLE);
    expect(screen.queryByText(SETUP_TITLE)).toBeNull();
  });

  it("falls back to Home when the host cannot say whether the setup is done", async () => {
    const failing = withWorkspace("", { getOnboardingCompleted: () => Promise.reject(new Error("db")) });
    render(<KernbookApp transport={failing} />);
    await screen.findByText(HOME_TITLE);
  });

  it("keeps the setup away from a launch that already has a folder", async () => {
    const fresh = withWorkspace("/Users/demo/notebooks", { getOnboardingCompleted: async () => false });
    render(<KernbookApp transport={fresh} />);
    await screen.findByText(HOME_TITLE);
  });
});
