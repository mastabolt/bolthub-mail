import "server-only"
import sanitizeHtml from "sanitize-html"

/**
 * Sanitize rich text authored in settings (canned responses, signatures,
 * auto-replies). Keeps simple formatting, links and images; strips scripts,
 * styles, event handlers and unsafe URL schemes. `{{variables}}` survive as
 * plain text.
 */
// Restricted, static email-signature styling. No URLs, positioning, expressions,
// custom properties, or arbitrary CSS functions are permitted.
const signatureColor = [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i, /^(white|black|transparent)$/i]
const signatureLength = /^(?:0|\d{1,3}(?:\.\d{1,3})?(?:px|pt|%|em|rem))$/i
const signatureSpacing = /^(?:0|\d{1,3}(?:\.\d{1,3})?(?:px|pt|%|em|rem))(?:\s+(?:0|\d{1,3}(?:\.\d{1,3})?(?:px|pt|%|em|rem))){0,3}$/i
const signatureBorder = /^(?:0(?:px)?|\d{1,2}px\s+solid\s+(?:#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|black|white))$/i

export function sanitizeRichText(html: string, options: { signature?: boolean } = {}): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "blockquote",
      "code", "pre", "h1", "h2", "h3", "hr", "span", "div", "img", "table", "tbody", "tr", "td",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel", "title"],
      img: ["src", "alt", "width", "height", "title", ...(options.signature ? ["border"] : [])],
      td: ["colspan", "rowspan", ...(options.signature ? ["width", "height", "valign", "align"] : [])],
      ...(options.signature ? { table: ["cellpadding", "cellspacing", "width", "border", "align"] } : {}),
      "*": ["style"],
    },
    allowedStyles: {
      "*": {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/i],
        "text-align": [/^(left|right|center|justify)$/],
        "font-weight": [/^(normal|bold|[1-9]00)$/],
        "font-size": options.signature ? [/^\d{1,2}(px|pt|em|rem|%)$/, /^(small|medium|large)$/] : [/^\d{1,2}(px|em|rem|%)$/],
        ...(options.signature ? {
          "font-family": [/^[a-zA-Z][a-zA-Z0-9 ,'"-]{0,128}$/],
          "font-style": [/^(normal|italic|oblique)$/],
          "background-color": signatureColor,
          "width": [signatureLength],
          "max-width": [signatureLength],
          "height": [signatureLength],
          "padding": [signatureSpacing],
          "margin": [signatureSpacing],
          "display": [/^(block|inline|inline-block|table|table-row|table-cell)$/],
          "border": [signatureBorder],
          "border-bottom": [signatureBorder],
          "border-radius": [signatureSpacing],
          "border-collapse": [/^(collapse|separate)$/],
          "border-spacing": [signatureSpacing],
          "box-sizing": [/^(border-box|content-box)$/],
          "vertical-align": [/^(top|middle|bottom|baseline)$/],
          "line-height": [signatureLength, /^\d(?:\.\d{1,2})?$/],
          "text-decoration": [/^(none|underline|line-through)$/],
        } : {}),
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
