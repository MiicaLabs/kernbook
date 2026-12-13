// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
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
