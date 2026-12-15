// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { themeStore } from "../lib/theme-store";
import { SettingsView } from "./SettingsView";

afterEach(cleanup);

describe("SettingsView storage", () => {
  it("shows the default folder and lets the user change it", () => {
    const onChooseFolder = vi.fn();
    render(
      <SettingsView
        prefs={{ dark: false, reduceMotion: false, fullWidth: false, showCounters: true }}
        onUpdate={() => {}}
        trusted={false}
        onToggleTrust={() => {}}
        defaultFolder="/Users/demo/Documents/Kernbook"
        onChooseFolder={onChooseFolder}
      />,
    );
    expect(screen.getByText("/Users/demo/Documents/Kernbook")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change…" }));
    expect(onChooseFolder).toHaveBeenCalledOnce();
  });
});

describe("SettingsView about", () => {
  it("shows the version the host reports", async () => {
    render(
      <TransportProvider transport={{ ...mockTransport, getAppVersion: async () => "1.4.2" }}>
        <SettingsView
          prefs={{ dark: false, reduceMotion: false, fullWidth: false, showCounters: true }}
          onUpdate={() => {}}
          trusted={false}
          onToggleTrust={() => {}}
          defaultFolder="/Users/demo/Documents/Kernbook"
          onChooseFolder={() => {}}
        />
      </TransportProvider>,
    );
    expect(await screen.findByText("1.4.2")).toBeTruthy();
  });
});

const prefs = { dark: false, reduceMotion: false, fullWidth: false, showCounters: true };
const renderSettings = (transport = mockTransport) =>
  render(
    <TransportProvider transport={transport}>
      <SettingsView
        prefs={prefs}
        onUpdate={() => {}}
        trusted={false}
        onToggleTrust={() => {}}
        defaultFolder="/Users/demo/Documents/Kernbook"
        onChooseFolder={() => {}}
      />
    </TransportProvider>,
  );

describe("SettingsView pre-warm", () => {
  it("is on by default and follows what the host reports", async () => {
    renderSettings({
      ...mockTransport,
      getPoolState: async () => ({ ...(await mockTransport.getPoolState()), prewarm_enabled: false }),
    });
    const toggle = screen.getByTestId("prewarm-toggle");
    expect(screen.getByRole("switch", { name: "Pre-warm Rust kernel on launch" })).toBe(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  });

  it("starts checked", () => {
    renderSettings();
    expect(screen.getByTestId("prewarm-toggle").getAttribute("aria-checked")).toBe("true");
  });

  it("sends the choice to the host", async () => {
    const setPrewarmPreference = vi.fn().mockResolvedValue(undefined);
    renderSettings({ ...mockTransport, setPrewarmPreference });
    await act(async () => {});
    fireEvent.click(screen.getByTestId("prewarm-toggle"));
    expect(setPrewarmPreference).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.getByTestId("prewarm-toggle").getAttribute("aria-checked")).toBe("false"));
    fireEvent.click(screen.getByTestId("prewarm-toggle"));
    expect(setPrewarmPreference).toHaveBeenLastCalledWith(true);
  });

  it("goes back when the host refuses", async () => {
    renderSettings({ ...mockTransport, setPrewarmPreference: () => Promise.reject("no") });
    fireEvent.click(screen.getByTestId("prewarm-toggle"));
    await waitFor(() => expect(screen.getByTestId("prewarm-toggle").getAttribute("aria-checked")).toBe("true"));
  });
});

describe("SettingsView theme", () => {
  it("offers System, Light and Dark and applies the choice", () => {
    renderSettings();
    const group = screen.getByTestId("theme-select");
    expect(group.getAttribute("aria-label")).toBe("Theme");
    const pressed = () => within(group).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["System", "Light", "Dark"]);
    expect(pressed().map((b) => b.textContent)).toEqual(["System"]);

    fireEvent.click(within(group).getByRole("button", { name: "Dark" }));
    expect(themeStore.mode()).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(pressed().map((b) => b.textContent)).toEqual(["Dark"]);

    // Pressing the chosen mode again keeps it.
    fireEvent.click(within(group).getByRole("button", { name: "Dark" }));
    expect(themeStore.mode()).toBe("dark");

    fireEvent.click(within(group).getByRole("button", { name: "System" }));
    expect(themeStore.mode()).toBe("system");
  });
});
