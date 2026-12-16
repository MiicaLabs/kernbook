// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Platform } from "../../lib/platform";
import type { UpdateCheckResult } from "../../ports";
import { UpdateBanner } from "./UpdateBanner";

afterEach(cleanup);

const update = (patch: Partial<UpdateCheckResult> = {}): UpdateCheckResult => ({
  status: "update_available",
  current_version: "0.1.0",
  latest_version: "0.2.0",
  release_url: "https://github.com/MiicaLabs/kernbook/releases/tag/v0.2.0",
  published_at: null,
  ...patch,
});

const show = (platform: Platform, props: Partial<React.ComponentProps<typeof UpdateBanner>> = {}) => {
  const onDismiss = vi.fn();
  const onOpenUrl = vi.fn();
  render(<UpdateBanner update={update()} platform={platform} dismissedVersion={null} onDismiss={onDismiss} onOpenUrl={onOpenUrl} {...props} />);
  return { onDismiss, onOpenUrl };
};

describe("UpdateBanner", () => {
  it("shows current and latest, and a copyable brew command with the quarantine note on macOS", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { onOpenUrl } = show("mac");
    expect(screen.getByTestId("update-versions").textContent).toBe("You have 0.1.0. Latest is 0.2.0.");
    expect(screen.getByTestId("update-brew-command").textContent).toBe("brew upgrade --cask kernbook");
    expect(screen.getByTestId("update-quarantine").textContent).toContain("xattr -dr com.apple.quarantine /Applications/kernbook.app");
    expect(screen.queryByTestId("update-linux-hint")).toBeNull();
    fireEvent.click(screen.getByTestId("update-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("brew upgrade --cask kernbook"));
    fireEvent.click(screen.getByTestId("update-release-link"));
    expect(onOpenUrl).toHaveBeenCalledWith(expect.stringContaining("/releases/tag/v0.2.0"));
  });

  it("links to the release page for the .deb and .AppImage on Linux", () => {
    const { onOpenUrl } = show("linux");
    expect(screen.getByTestId("update-linux-hint").textContent).toContain(".deb");
    expect(screen.queryByTestId("update-brew-command")).toBeNull();
    expect(screen.queryByTestId("update-quarantine")).toBeNull();
    fireEvent.click(screen.getByTestId("update-release-link"));
    expect(onOpenUrl).toHaveBeenCalledOnce();
  });

  it("renders nothing when there is no update", () => {
    show("mac", { update: update({ status: "up_to_date", latest_version: null }) });
    expect(screen.queryByTestId("update-available-banner")).toBeNull();
  });

  it("is dismissed for one version only", () => {
    function Host({ latest }: { latest: string }) {
      const [dismissed, setDismissed] = useState<string | null>(null);
      return <UpdateBanner update={update({ latest_version: latest })} platform="mac" dismissedVersion={dismissed} onDismiss={setDismissed} onOpenUrl={() => {}} />;
    }
    const view = render(<Host latest="0.2.0" />);
    fireEvent.click(screen.getByTestId("update-dismiss"));
    expect(screen.queryByTestId("update-available-banner")).toBeNull();
    // The same version stays hidden; a newer one comes back.
    view.rerender(<Host latest="0.2.0" />);
    expect(screen.queryByTestId("update-available-banner")).toBeNull();
    view.rerender(<Host latest="0.3.0" />);
    expect(screen.getByTestId("update-available-banner")).toBeTruthy();
  });

  it("reports the version being dismissed", () => {
    const { onDismiss } = show("mac");
    fireEvent.click(screen.getByTestId("update-dismiss"));
    expect(onDismiss).toHaveBeenCalledWith("0.2.0");
  });
});
