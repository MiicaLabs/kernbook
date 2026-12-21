// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import type { Dependency, EcosystemStatus } from "../ports";
import { PackagesPanel, type PackagesPanelProps } from "./PackagesPanel";

afterEach(cleanup);

const status = (ecosystem: EcosystemStatus["ecosystem"], state: EcosystemStatus["state"], extra: Partial<EcosystemStatus> = {}) => ({
  ecosystem,
  state,
  log: [],
  ...extra,
});

function panel(props: Partial<PackagesPanelProps> = {}, locale: "en" | "fr" = "en") {
  const handlers = { onSave: vi.fn(), onRemove: vi.fn(), onRetry: vi.fn() };
  render(
    <I18nProvider locale={locale}>
      <PackagesPanel
        trusted
        dependencies={[]}
        statuses={[]}
        manager="pnpm"
        defaultLanguage="python"
        {...handlers}
        {...props}
      />
    </I18nProvider>,
  );
  return handlers;
}

const deps: Dependency[] = [
  { language: "rust", name: "serde", version: "1", features: ["derive"] },
  { language: "python", name: "requests", version: ">=2", extras: ["socks"] },
  { language: "ts", name: "zod", version: "^3" },
  { language: "go", name: "github.com/google/uuid", version: "v1.6.0" },
];

describe("PackagesPanel", () => {
  it("groups packages by ecosystem and shows the package manager", () => {
    panel({ dependencies: deps, manager: "bun" });
    expect(screen.getByText("Installed with bun")).toBeTruthy();
    for (const eco of ["rust", "python", "js", "go"]) expect(screen.getByTestId(`package-group-${eco}`)).toBeTruthy();
    expect(screen.getByTestId("package-row-python:requests").textContent).toContain(">=2");
    expect(screen.getByTestId("package-row-python:requests").textContent).toContain("[socks]");
    expect(screen.getByTestId("package-row-rust:serde").textContent).toContain("derive");
  });

  it("shows a spinner while installing, then Ready", () => {
    panel({ dependencies: deps, statuses: [status("python", "installing"), status("go", "ready")] });
    expect(screen.getByTestId("package-status-python").dataset.state).toBe("installing");
    expect(screen.getByTestId("package-status-go").dataset.state).toBe("ready");
    // Rust is built by its kernel, so it never shows an install state.
    expect(screen.getByTestId("package-status-rust").textContent).toBe("Built when a cell runs");
  });

  it("shows the error, folds the log away and retries", () => {
    const { onRetry } = panel({
      dependencies: deps,
      statuses: [status("python", "error", { message: "no matching distribution", log: ["ERROR 404"] })],
    });
    const failure = screen.getByTestId("package-failure-python");
    expect(failure.textContent).toContain("no matching distribution");
    expect(screen.queryByText("ERROR 404")).toBeNull();
    fireEvent.click(screen.getByTestId("package-log-toggle-python"));
    expect(screen.getByTestId("package-log-python").textContent).toBe("ERROR 404");
    fireEvent.click(screen.getByTestId("package-retry-python"));
    expect(onRetry).toHaveBeenCalledWith("python");
  });

  it("removes a package", () => {
    const { onRemove } = panel({ dependencies: deps });
    fireEvent.click(screen.getByLabelText("Remove requests"));
    expect(onRemove).toHaveBeenCalledWith(deps[1]);
  });

  it("adds a Python package with extras from the popover", async () => {
    const { onSave } = panel();
    fireEvent.click(screen.getByTestId("package-add"));
    await screen.findByTestId("package-form");
    // The form starts on the language of the cell being edited.
    expect(screen.getByTestId("package-language-python").getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " requests " } });
    fireEvent.change(screen.getByLabelText("Version"), { target: { value: ">=2" } });
    fireEvent.change(screen.getByLabelText("Extras"), { target: { value: "socks, security" } });
    fireEvent.click(screen.getByTestId("package-submit"));
    expect(onSave).toHaveBeenCalledWith({
      language: "python",
      name: "requests",
      version: ">=2",
      extras: ["socks", "security"],
    });
    await waitFor(() => expect(screen.queryByTestId("package-form")).toBeNull());
  });

  it("offers features for Rust and a registry for JavaScript only", async () => {
    const { onSave } = panel();
    fireEvent.click(screen.getByTestId("package-add"));
    await screen.findByTestId("package-form");
    expect(screen.queryByLabelText("Features")).toBeNull();
    fireEvent.click(screen.getByTestId("package-language-rust"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "serde" } });
    fireEvent.change(screen.getByLabelText("Features"), { target: { value: "derive, rc" } });
    fireEvent.click(screen.getByRole("switch", { name: "Default features" }));
    fireEvent.click(screen.getByTestId("package-submit"));
    expect(onSave).toHaveBeenCalledWith({
      language: "rust",
      name: "serde",
      version: "",
      features: ["derive", "rc"],
      defaultFeatures: false,
    });

    fireEvent.click(screen.getByTestId("package-add"));
    await screen.findByTestId("package-form");
    fireEvent.click(screen.getByTestId("package-language-ts"));
    expect(screen.queryByLabelText("Features")).toBeNull();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "@acme/ui" } });
    fireEvent.change(screen.getByLabelText("Registry"), { target: { value: "https://npm.acme.dev" } });
    fireEvent.click(screen.getByTestId("package-submit"));
    expect(onSave).toHaveBeenLastCalledWith({
      language: "ts",
      name: "@acme/ui",
      version: "",
      registry: "https://npm.acme.dev",
    });
  });

  it("does not submit without a name", async () => {
    const { onSave } = panel();
    fireEvent.click(screen.getByTestId("package-add"));
    await screen.findByTestId("package-form");
    expect(screen.getByTestId("package-submit").hasAttribute("disabled")).toBe(true);
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("edits a package and replaces the original", async () => {
    const { onSave } = panel({ dependencies: deps });
    fireEvent.click(screen.getByLabelText("Edit requests"));
    const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
    expect(name.value).toBe("requests");
    fireEvent.change(screen.getByLabelText("Version"), { target: { value: ">=3" } });
    fireEvent.click(screen.getByTestId("package-submit"));
    expect(onSave).toHaveBeenCalledWith({ language: "python", name: "requests", version: ">=3", extras: ["socks"] }, deps[1]);
  });

  it("lists packages but blocks adding and editing in Restricted Mode", () => {
    const { onRemove } = panel({ trusted: false, dependencies: deps });
    expect(screen.getByTestId("package-add").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("packages-restricted").textContent).toContain("not installed");
    expect(screen.getByLabelText("Edit requests").hasAttribute("disabled")).toBe(true);
    // Removing a package from the list is harmless.
    fireEvent.click(screen.getByLabelText("Remove requests"));
    expect(onRemove).toHaveBeenCalled();
  });

  it("explains an empty list, in French too", () => {
    panel({}, "fr");
    expect(screen.getByText(/Aucun paquet pour l’instant/)).toBeTruthy();
    expect(screen.getByTestId("package-add").textContent).toContain("Ajouter un paquet");
  });
});
