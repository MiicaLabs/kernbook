// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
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

const SETUP_TITLE = "Plain Markdown notebooks that actually run.";

describe("Restricted Mode banner", () => {
  it("is not shown while no folder is open, including on the first-launch screen", async () => {
    render(<KernbookApp transport={withWorkspace("", { getOnboardingCompleted: async () => false })} />);
    await screen.findByText(SETUP_TITLE);
    expect(screen.queryByRole("region", { name: "Restricted Mode" })).toBeNull();
  });

  it("is shown for an open folder that is not trusted", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    const banner = await screen.findByRole("region", { name: "Restricted Mode" });
    expect(banner.textContent).toContain("/Users/demo/notebooks is not trusted");
    expect(banner.textContent).toContain("paused until you trust it");
  });
});

describe("first-launch screen", () => {
  it("has no sidebar and no search, only the theme toggle", async () => {
    render(<KernbookApp transport={withWorkspace("", { getOnboardingCompleted: async () => false })} />);
    await screen.findByText(SETUP_TITLE);
    expect(screen.queryByRole("button", { name: /Doctor/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Toggle workspace sidebar" })).toBeNull();
    expect(screen.queryByText("Search notebooks or commands...")).toBeNull();
    expect(screen.getByRole("button", { name: "Toggle Light and Dark mode" })).toBeTruthy();
  });
});
