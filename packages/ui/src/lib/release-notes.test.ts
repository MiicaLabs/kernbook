import { describe, expect, it } from "vitest";
import changelogEn from "../../../../CHANGELOG.md?raw";
import changelogFr from "../../../../docs/CHANGELOG.fr.md?raw";
import { releases } from "./release-notes";

const CHANGELOG = `# Changelog

## [Unreleased]

## [0.2.0] - 2027-01-02

Split mode lands.

### Added

- Split mode.

## [0.1.0-beta.1] - 2026-12-13

- First beta.

[Unreleased]: https://example.com/compare
[0.1.0-beta.1]: https://example.com/tag
`;

describe("releases", () => {
  it("lists released sections newest first, with date, summary and body, without the link list", () => {
    expect(releases(CHANGELOG)).toEqual([
      { version: "0.2.0", date: "2027-01-02", summary: "Split mode lands.", body: "### Added\n\n- Split mode." },
      { version: "0.1.0-beta.1", date: "2026-12-13", summary: null, body: "- First beta." },
    ]);
  });

  it("returns nothing for a changelog with only Unreleased", () => {
    expect(releases("# Changelog\n\n## [Unreleased]\n")).toEqual([]);
  });

  it("keeps the French changelog in step with the English one", () => {
    const en = releases(changelogEn);
    const fr = releases(changelogFr);
    expect(fr.map((r) => [r.version, r.date])).toEqual(en.map((r) => [r.version, r.date]));
    expect(en[0].version).toBe("0.2.0");
    expect(fr.every((r) => r.summary && r.body)).toBe(true);
  });
});
