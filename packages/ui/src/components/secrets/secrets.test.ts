import { afterEach, describe, expect, it, vi } from "vitest";
import type { Translate } from "../../i18n";
import { isValidSecretName, lastUsedLabel, secretId } from "./secrets";

const t = ((key: string, vars?: Record<string, string>) => (vars ? `${key}:${vars.when}` : key)) as Translate;

describe("secret helpers", () => {
  afterEach(() => vi.useRealTimers());

  it("accepts environment variable names, and a blank field until something is typed", () => {
    expect(isValidSecretName("")).toBe(true);
    expect(isValidSecretName("  ")).toBe(true);
    expect(isValidSecretName("API_KEY")).toBe(true);
    expect(isValidSecretName(" _token2 ")).toBe(true);
    expect(isValidSecretName("2FA")).toBe(false);
    expect(isValidSecretName("my-key")).toBe(false);
  });

  it("keys a secret by scope and name", () => {
    expect(secretId({ key: "A", scope: "Global", masked_hint: "", last_used: null })).toBe("Global/A");
  });

  it("words the last use in the largest fitting unit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_000_000 * 1000));
    expect(lastUsedLabel(null, "en", t)).toBe("secrets.neverUsed");
    expect(lastUsedLabel(1_000_000 - 2 * 3_600, "en", t)).toBe("secrets.used:2 hours ago");
    expect(lastUsedLabel(1_000_000 - 86_400, "en", t)).toBe("secrets.used:yesterday");
    expect(lastUsedLabel(1_000_000 - 5, "en", t)).toBe("secrets.used:5 seconds ago");
  });
});
