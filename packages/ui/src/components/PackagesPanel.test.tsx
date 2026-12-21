// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import type { Dependency, EcosystemStatus } from "../ports";
import { PackagesPanel, type PackagesPanelProps } from "./PackagesPanel";

afterEach(cleanup);

// The options fold animates its height; jsdom has no animations.
Element.prototype.getAnimations ??= () => [];

const status = (ecosystem: EcosystemStatus["ecosystem"], state: EcosystemStatus["state"], extra: Partial<EcosystemStatus> = {}) => ({
  ecosystem,
  state,
  log: [],
  ...extra,
});

function panel(props: Partial<PackagesPanelProps> = {}, locale: "en" | "fr" = "en") {
  const handlers = { onSave: vi.fn(), onRemove: vi.fn(), onRetry: vi.fn() };
  const view = render(
    <I18nProvider locale={locale}>
      <PackagesPanel trusted dependencies={[]} statuses={[]} manager="pnpm" defaultLanguage="python" {...handlers} {...props} />
    </I18nProvider>,
  );
  return { ...handlers, view };
}

const deps: Dependency[] = [
  { language: "rust", name: "serde", version: "1", features: ["derive"] },
  { language: "python", name: "requests", version: ">=2", extras: ["socks"] },
  { language: "ts", name: "zod", version: "^3" },
  { language: "go", name: "github.com/google/uuid", version: "v1.6.0" },
];

const type = (text: string) => fireEvent.change(screen.getByTestId("package-input"), { target: { value: text } });
const pickLanguage = async (language: string) => {
  fireEvent.click(screen.getByTestId("package-language"));
  fireEvent.click(await screen.findByTestId(`package-language-${language}`));
  await waitFor(() => expect(screen.queryByTestId(`package-language-${language}`)).toBeNull());
};

describe("PackagesPanel", () => {
  it("groups packages by ecosystem and names the JavaScript manager only next to its group", () => {
    panel({ dependencies: deps, manager: "bun" });
    for (const eco of ["rust", "python", "js", "go"]) expect(screen.getByTestId(`package-group-${eco}`)).toBeTruthy();
    expect(screen.getByTestId("package-group-js").textContent).toContain("bun");
    expect(screen.getByTestId("package-row-python:requests").textContent).toContain(">=2");
    expect(screen.getByTestId("package-row-python:requests").textContent).toContain("[socks]");
    expect(screen.getByTestId("package-row-rust:serde").textContent).toContain("derive");
  });

  it("does not mention the JavaScript manager when the notebook has no JavaScript package", () => {
    panel({ dependencies: deps.filter((d) => d.language === "rust") });
    expect(screen.queryByTestId("package-manager")).toBeNull();
    expect(document.body.textContent).not.toContain("pnpm");
  });

  it("shows a spinner while installing, then Ready, and nothing for Rust", () => {
    panel({ dependencies: deps, statuses: [status("python", "installing"), status("go", "ready")] });
    expect(screen.getByTestId("package-status-python").dataset.state).toBe("installing");
    expect(screen.getByTestId("package-status-go").dataset.state).toBe("ready");
    expect(screen.getByTestId("package-status-rust").textContent).toBe("");
    expect(screen.getByText("Restart the kernel to use newly installed packages.")).toBeTruthy();
  });

  it("shows the error, folds the log away and retries", () => {
    const { onRetry } = panel({
      dependencies: deps,
      statuses: [status("python", "error", { message: "no matching distribution", log: ["ERROR 404"] })],
    });
    expect(screen.getByTestId("package-failure-python").textContent).toContain("no matching distribution");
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

  it("adds a package typed as name and version, in the language of the active cell, and clears the field", () => {
    const { onSave } = panel();
    expect(screen.getByTestId("package-language").getAttribute("aria-label")).toBe("Language: Python");
    type(" requests>=2 ");
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).toHaveBeenCalledWith({ language: "python", name: "requests", version: ">=2" });
    expect((screen.getByTestId("package-input") as HTMLInputElement).value).toBe("");
  });

  it("follows the active cell until a language is picked", async () => {
    const { view, onSave } = panel({ defaultLanguage: "rust" });
    expect(screen.getByTestId("package-language").getAttribute("aria-label")).toBe("Language: Rust");
    view.rerender(
      <I18nProvider locale="en">
        <PackagesPanel trusted dependencies={[]} statuses={[]} manager="pnpm" defaultLanguage="go" onSave={onSave} onRemove={() => {}} onRetry={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByTestId("package-language").getAttribute("aria-label")).toBe("Language: Go");
    await pickLanguage("ts");
    type("@acme/ui@^1");
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).toHaveBeenCalledWith({ language: "ts", name: "@acme/ui", version: "^1" });
    // A language picked by hand stays picked for the next package.
    expect(screen.getByTestId("package-language").getAttribute("aria-label")).toBe("Language: TypeScript");
  });

  it("keeps the options folded, with features for Rust, extras for Python and a registry for JavaScript", async () => {
    const { onSave } = panel({ defaultLanguage: "rust" });
    expect(screen.queryByLabelText("Features to turn on")).toBeNull();
    fireEvent.click(screen.getByTestId("package-options-toggle"));
    type("serde@1");
    fireEvent.change(screen.getByLabelText("Features to turn on"), { target: { value: "derive, rc" } });
    fireEvent.click(screen.getByRole("switch", { name: "Keep the default features" }));
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).toHaveBeenLastCalledWith({ language: "rust", name: "serde", version: "1", features: ["derive", "rc"], defaultFeatures: false });

    await pickLanguage("python");
    fireEvent.click(screen.getByTestId("package-options-toggle"));
    expect(screen.queryByLabelText("Features to turn on")).toBeNull();
    type("requests");
    fireEvent.change(screen.getByLabelText("Extras to include"), { target: { value: "socks" } });
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).toHaveBeenLastCalledWith({ language: "python", name: "requests", version: "", extras: ["socks"] });

    await pickLanguage("js");
    fireEvent.click(screen.getByTestId("package-options-toggle"));
    type("left-pad");
    fireEvent.change(screen.getByLabelText("Private registry"), { target: { value: "https://npm.acme.dev" } });
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).toHaveBeenLastCalledWith({ language: "js", name: "left-pad", version: "", registry: "https://npm.acme.dev" });
  });

  it("explains each option and previews what will be installed", async () => {
    panel({ defaultLanguage: "python" });
    fireEvent.click(screen.getByTestId("package-options-toggle"));
    const extras = screen.getByLabelText("Extras to include");
    expect(document.getElementById(extras.getAttribute("aria-describedby")!)?.textContent).toContain("For example socks for requests");
    // Nothing set yet: no preview.
    type("requests>=2");
    expect(screen.queryByTestId("package-preview")).toBeNull();
    fireEvent.change(extras, { target: { value: "socks, security" } });
    expect(screen.getByTestId("package-preview").textContent).toBe("Will install: requests[socks,security]>=2");

    // The options stay open across a language change.
    await pickLanguage("rust");
    type("serde@1");
    fireEvent.change(screen.getByLabelText("Features to turn on"), { target: { value: "derive" } });
    fireEvent.click(screen.getByRole("switch", { name: "Keep the default features" }));
    expect(screen.getByTestId("package-preview").textContent).toBe("Will install: serde@1 with derive without the default features");

    // The options stay open across a language change.
    await pickLanguage("ts");
    type("zod@^3");
    fireEvent.change(screen.getByLabelText("Private registry"), { target: { value: "https://npm.acme.dev/" } });
    expect(screen.getByTestId("package-preview").textContent).toBe("Will install: zod@^3 from npm.acme.dev");
  });

  it("offers no options for Go", async () => {
    panel();
    await pickLanguage("go");
    expect(screen.queryByTestId("package-options-toggle")).toBeNull();
  });

  it("does not submit without a name", () => {
    const { onSave } = panel();
    expect(screen.getByTestId("package-submit").getAttribute("aria-disabled")).toBe("true");
    type("   ");
    fireEvent.submit(screen.getByTestId("package-form"));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("edits a package in place and replaces the original; Escape cancels", () => {
    const { onSave } = panel({ dependencies: deps });
    fireEvent.click(screen.getByLabelText("Edit requests"));
    const form = screen.getByTestId("package-edit-form");
    const input = form.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("requests>=2");
    // Its options start open, since the entry has extras.
    expect((screen.getByLabelText("Extras to include") as HTMLInputElement).value).toBe("socks");
    fireEvent.change(input, { target: { value: "requests>=3" } });
    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledWith({ language: "python", name: "requests", version: ">=3", extras: ["socks"] }, deps[1]);
    expect(screen.queryByTestId("package-edit-form")).toBeNull();

    fireEvent.click(screen.getByLabelText("Edit zod"));
    fireEvent.keyDown(screen.getByTestId("package-edit-form").querySelector("input") as HTMLInputElement, { key: "Escape" });
    expect(screen.queryByTestId("package-edit-form")).toBeNull();
  });

  it("lists packages but blocks adding and editing in Restricted Mode", () => {
    const { onRemove } = panel({ trusted: false, dependencies: deps });
    expect(screen.getByTestId("package-input").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("packages-restricted").textContent).toContain("not installed");
    expect(screen.getByLabelText("Edit requests").hasAttribute("disabled")).toBe(true);
    // Removing a package from the list is harmless.
    fireEvent.click(screen.getByLabelText("Remove requests"));
    expect(onRemove).toHaveBeenCalled();
  });

  it("explains an empty list, in French too", () => {
    panel({}, "fr");
    expect(screen.getByText(/pour ce notebook uniquement/)).toBeTruthy();
    expect(screen.getByTestId("package-input").getAttribute("aria-label")).toBe("Nom et version du paquet");
  });
});
