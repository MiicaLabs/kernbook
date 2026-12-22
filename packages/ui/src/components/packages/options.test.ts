import { describe, expect, it } from "vitest";
import { hasOptions, hasOptionSet, optionsOf, splitList, toDependency } from "./options";

const blank = optionsOf();

describe("package options", () => {
  it("splits a comma list and drops blanks", () => {
    expect(splitList(" derive, ,serde ,")).toEqual(["derive", "serde"]);
    expect(splitList("")).toEqual([]);
  });

  it("only Go has no options", () => {
    expect(hasOptions("go")).toBe(false);
    expect(hasOptions("rust")).toBe(true);
    expect(hasOptions("ts")).toBe(true);
  });

  it("reads the options of an entry, with defaults", () => {
    expect(blank).toEqual({ features: "", defaultFeatures: true, extras: "", registry: "" });
    expect(
      optionsOf({ language: "rust", name: "serde", version: "1", features: ["derive", "rc"], defaultFeatures: false }),
    ).toEqual({ features: "derive, rc", defaultFeatures: false, extras: "", registry: "" });
  });

  it("tells whether an entry carries an option", () => {
    expect(hasOptionSet({ language: "go", name: "x", version: "" })).toBe(false);
    expect(hasOptionSet({ language: "rust", name: "x", version: "", defaultFeatures: false })).toBe(true);
    expect(hasOptionSet({ language: "js", name: "x", version: "", registry: "https://r" })).toBe(true);
  });

  it("keeps defaults off the dependency", () => {
    const dep = toDependency("rust", "serde", blank);
    expect(dep.features).toBeUndefined();
    expect(dep.defaultFeatures).toBeUndefined();
  });

  it("applies only the options of the language", () => {
    const options = { features: "derive", defaultFeatures: false, extras: "socks", registry: " https://npm.example.com " };
    const rust = toDependency("rust", "serde", options);
    expect(rust.features).toEqual(["derive"]);
    expect(rust.defaultFeatures).toBe(false);
    expect(rust.extras).toBeUndefined();
    expect(rust.registry).toBeUndefined();
    expect(toDependency("python", "requests", options).extras).toEqual(["socks"]);
    expect(toDependency("ts", "zod", options).registry).toBe("https://npm.example.com");
    expect(toDependency("go", "github.com/x/y", options)).not.toHaveProperty("features");
  });
});
