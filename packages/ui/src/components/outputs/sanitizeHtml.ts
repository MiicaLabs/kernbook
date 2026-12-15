import createDOMPurify, { type DOMPurify } from "dompurify";

const ALLOWED_TAGS = [
  "a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup", "dd", "del", "details", "div",
  "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd",
  "li", "mark", "ol", "p", "pre", "s", "samp", "small", "span", "strong", "sub", "summary", "sup", "table",
  "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul", "var",
];

const ALLOWED_ATTR = [
  "align", "alt", "class", "colspan", "dir", "height", "href", "lang", "open", "rowspan", "scope", "src",
  "style", "title", "valign", "width",
];

// Only http(s) links and in-page anchors; relative, file:, javascript: and data: hrefs are dropped.
const LINK_URI = /^(?:https?:|#)/i;
const INLINE_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
// Any CSS that can fetch a resource or run script.
const RISKY_STYLE = /url\s*\(|@import|expression|image-set|-moz-binding|behavior|\\/i;

const MAX_LINKS = 25;

let purifier: DOMPurify | null = null;
let collected: string[] = [];

function instance(): DOMPurify {
  if (purifier) return purifier;
  const dp = createDOMPurify(window);
  dp.addHook("uponSanitizeAttribute", (node, data) => {
    if (data.attrName === "style" && RISKY_STYLE.test(data.attrValue)) data.keepAttr = false;
    if (data.attrName === "src" && !INLINE_IMAGE.test(data.attrValue.trim())) data.keepAttr = false;
  });
  dp.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeName !== "A") return;
    const href = node.getAttribute("href");
    if (href?.startsWith("http") && collected.length < MAX_LINKS && !collected.includes(href)) collected.push(href);
    // The frame is sandboxed, so the click is inert; links are opened from the host through the list under the frame.
    node.setAttribute("rel", "noopener noreferrer");
    node.setAttribute("target", "_blank");
  });
  purifier = dp;
  return dp;
}

export interface SanitizedHtml {
  html: string;
  /** http(s) links found in the document, for the host to open outside the frame. */
  links: string[];
}

/** Reduces cell HTML to inert, self-contained markup: no script, frames, forms, global styles or network resources. */
export function sanitizeHtml(dirty: string): SanitizedHtml {
  const dp = instance();
  collected = [];
  const html = dp.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: LINK_URI,
  });
  return { html, links: collected };
}

/** Wraps sanitized markup in a document whose own CSP blocks every load but inline styles and `data:` images. */
export function frameDocument(body: string): string {
  return (
    `<!doctype html><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">` +
    `<style>:root{color-scheme:light dark}body{margin:8px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}` +
    `table{border-collapse:collapse}th,td{padding:2px 8px;border:1px solid #8884}img{max-width:100%}</style>` +
    body
  );
}
