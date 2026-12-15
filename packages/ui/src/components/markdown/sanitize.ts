const UNSAFE_SCHEME = /^(?:javascript|vbscript|file|data):/i;
const DROPPED_TAGS = "script,style,iframe,object,embed,link,meta,base,form,svg,math,template,noscript";
const URL_ATTRS = ["href", "src", "xlink:href", "action", "formaction", "srcset"];

// Browsers ignore tabs, newlines and control characters inside a scheme, so strip them before testing.
const normalizeUrl = (url: string) => url.replace(/[\u0000- \u007f-\u009f]+/g, "");

/** False for schemes that can run script or read local files; relative links and mailto: pass. */
export const isSafeHref = (url: string) => !UNSAFE_SCHEME.test(normalizeUrl(url));

/** True for an absolute http(s) URL, the only kind a link may be created with or opened from. */
export function isHttpUrl(url: string) {
  try {
    const { protocol } = new URL(url.trim());
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Removes active content from pasted HTML before ProseMirror parses it against the schema. */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll(DROPPED_TAGS).forEach((el) => el.remove());
  doc.body.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || (URL_ATTRS.includes(name) && !isSafeHref(attr.value))) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

/** Collapses the runs of blank lines the serializer leaves around tables, except inside fenced code. */
export function tidyMarkdown(markdown: string): string {
  return markdown
    .split(/(^```[\s\S]*?^```$)/m)
    .map((part, i) => (i % 2 ? part : part.replace(/\n{3,}/g, "\n\n")))
    .join("")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
}
