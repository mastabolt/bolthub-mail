"use client"

import { useState } from "react"
import DOMPurify from "isomorphic-dompurify"

// Rich-text signatures remain in the existing editor. Custom email layouts
// must not be normalized by Tiptap or inherit application CSS.
export function hasFormattedSignature(html: string): boolean {
  return /<table\b|\bstyle\s*=/i.test(html)
}

/** Render formatted signature markup in a script-disabled, isolated document. */
export function SignatureMarkup({ html }: { html: string }) {
  const [height, setHeight] = useState(160)
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "blockquote", "code", "pre", "h1", "h2", "h3", "hr", "span", "div", "img", "table", "tbody", "tr", "td"],
    ALLOWED_ATTR: ["style", "src", "alt", "width", "height", "title", "colspan", "rowspan", "cellpadding", "cellspacing", "border", "role", "valign", "align"],
    ALLOW_DATA_ATTR: false,
  })
  const srcDoc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: http: data:; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><style>html{background:#fff;color:#333}body{margin:0;display:flow-root;font:14px Arial,Helvetica,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}a{color:#0000ee;text-decoration:underline}</style></head><body>' + clean + "</body></html>"
  return (
    <iframe
      title="Formatted email signature"
      sandbox="allow-same-origin"
      srcDoc={srcDoc}
      className="block w-full max-w-full border-0 bg-white"
      style={{ height }}
      onLoad={(event) => {
        const body = event.currentTarget.contentDocument?.body
        if (body) setHeight(Math.max(36, Math.min(420, Math.ceil(body.getBoundingClientRect().height) + 4)))
      }}
    />
  )
}
