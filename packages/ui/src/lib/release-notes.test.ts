import { describe, expect, it } from "vitest";
import { releaseNotes } from "./release-notes";

const CHANGELOG = `# Changelog

## [Unreleased]

## [0.2.0] - 2027-01-02

### Added

- Split mode.

## [0.1.0] - 2026-12-13

- First beta.

[Unreleased]: https://example.com/compare
[0.1.0]: https://example.com/tag
`;

describe("releaseNotes", () => {
  it("returns the section of the installed version without the link list", () => {
    expect(releaseNotes(CHANGELOG, "0.1.0")).toEqual({ version: "0.1.0", body: "- First beta." });
    expect(releaseNotes(CHANGELOG, "0.2.0")?.body).toBe("### Added\n\n- Split mode.");
  });

  it("falls back to the newest release, and to null without any", () => {
    expect(releaseNotes(CHANGELOG, "9.9.9")?.version).toBe("0.2.0");
    expect(releaseNotes(CHANGELOG, null)?.version).toBe("0.2.0");
    expect(releaseNotes("# Changelog\n\n## [Unreleased]\n", "1.0.0")).toBeNull();
  });
});
