export type Release = { version: string; date: string | null; summary: string | null; body: string };

/**
 * The released sections of a Keep a Changelog file, newest first: `## [0.1.1] - 2026-12-20` up to the next
 * `## [` or the link list. A first paragraph that is plain text becomes the release's one-line summary.
 */
export function releases(changelog: string): Release[] {
  return [...changelog.matchAll(/^## \[([^\]]+)\](?: - (\S+))?[^\n]*\n([\s\S]*?)(?=^## \[|^\[[^\]]+\]: |(?![\s\S]))/gm)]
    .map((m) => {
      const text = m[3].trim();
      const [first, ...rest] = text.split(/\n\s*\n/);
      const summary = first && !/^[#\-*>`|]/.test(first) ? first.replace(/\s+/g, " ") : null;
      return { version: m[1], date: m[2] ?? null, summary, body: summary ? rest.join("\n\n").trim() : text };
    })
    .filter((r) => r.version !== "Unreleased" && (r.summary || r.body));
}
