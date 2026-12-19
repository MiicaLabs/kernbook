/**
 * The section of a Keep a Changelog file for `version` (`## [0.1.0-beta.1] - date` up to the next `## [`),
 * without its heading. Falls back to the newest released section, or null when the file has none.
 */
export function releaseNotes(changelog: string, version: string | null): { version: string; body: string } | null {
  const sections = [...changelog.matchAll(/^## \[([^\]]+)\][^\n]*\n([\s\S]*?)(?=^## \[|^\[[^\]]+\]: |(?![\s\S]))/gm)]
    .map((m) => ({ version: m[1], body: m[2].trim() }))
    .filter((s) => s.version !== "Unreleased" && s.body !== "");
  return sections.find((s) => s.version === version) ?? sections[0] ?? null;
}
