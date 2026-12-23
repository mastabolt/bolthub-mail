import "server-only"
import sanitizeHtml from "sanitize-html"

/**
 * Sanitize rich text authored in settings (canned responses, signatures,
 * auto-replies). Keeps simple formatting, links and images; strips scripts,
 * styles, event handlers and unsafe URL schemes. `{{variables}}` survive as
 * plain text.
 */
export function sanitizeRichText(html: string): string {
  return sanitizeSettingsHtml(html, false)
}

/** Email signature layouts use a narrowly allowlisted set of additional inline styles. */
export function sanitizeSignatureHtml(html: string): string {
  return sanitizeSettingsHtml(html, true)
}

const length = /^(?:0|\d{1,3}(?:\.\d{1,2})?(?:px|em|rem|%))$/i
const spacing = /^(?:0|\d{1,3}(?:\.\d{1,2})?(?:px|em|rem|%))(?:\s+(?:0|\d{1,3}(?:\.\d{1,2})?(?:px|em|rem|%))){0,3}$/i
const border = /^(?:0|none|\d{1,2}px\s+solid\s+#[0-9a-f]{3,8})$/i

function sanitizeSettingsHtml(html: string, signature: boolean): string {
  const signatureStyles: Record<string, RegExp[]> = signature ? {
    "font-family": [/^[a-z ,\-'"]{1,120}$/i],
    "font-style": [/^(normal|italic|oblique)$/],
    "line-height": [/^(?:normal|\d(?:\.\d{1,2})?|\d{1,3}(?:px|%))$/],
    "vertical-align": [/^(top|middle|bottom|baseline)$/],
    "border-collapse": [/^(collapse|separate)$/],
    "text-decoration": [/^(none|underline|line-through)$/],
    "display": [/^(block|inline|inline-block|table|table-cell)$/],
    width: [length], "max-width": [length], height: [length], "max-height": [length],
    margin: [spacing], "margin-top": [length], "margin-right": [length], "margin-bottom": [length], "margin-left": [length],
    padding: [spacing], "padding-top": [length], "padding-right": [length], "padding-bottom": [length], "padding-left": [length],
    border: [border], "border-bottom": [border], "border-top": [border], "border-left": [border], "border-right": [border],
  } : {}
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "blockquote",
      "code", "pre", "h1", "h2", "h3", "hr", "span", "div", "img", "table", "tbody", "tr", "td",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel", "title"],
      img: ["src", "alt", "width", "height", "title"],
      table: signature ? ["width", "border", "cellpadding", "cellspacing", "role"] : [],
      td: signature ? ["colspan", "rowspan", "width", "height", "valign", "align"] : ["colspan", "rowspan"],
      "*": ["style"],
    },
    allowedStyles: {
      "*": {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/i],
        "text-align": [/^(left|right|center|justify)$/],
        "font-weight": [/^(normal|bold|[1-9]00)$/],
        "font-size": [/^\d{1,2}(px|em|rem|%)$/],
        ...signatureStyles,
      },
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https", "http", "data", "cid"] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer nofollow" },
      }),
    },
  }).trim()
}

/** Plain-text version (for previews and search). */
export function htmlToPlain(html: string): string {
  return sanitizeHtml(html.replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "$&\n").replace(/<br\s*\/?>/gi, "\n"), {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** True when the HTML has no visible text or images (e.g. "<p></p>"). */
export function isEmptyRichText(html: string): boolean {
  return !/<img\b/i.test(html) && htmlToPlain(html).trim().length === 0
}
