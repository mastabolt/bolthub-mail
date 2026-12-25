import { describe, expect, it } from "vitest"
import { sanitizeRichText, sanitizeSignatureHtml } from "../html"
import { renderTemplate } from "@/lib/inbox/templates"

describe("formatted email signatures", () => {
  it("preserves a safe branded two-column layout and dynamic sender details", () => {
    const input = '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:620px;font-family:Arial,Helvetica,sans-serif"><tbody><tr><td width="130" valign="middle" style="padding-right:26px"><img src="https://example.com/logo.png" width="100" height="115"></td><td style="vertical-align:middle"><p style="margin:0;color:#267b19;font-size:24px;font-style:italic"><strong>{{user.name}}</strong></p><p style="border-bottom:2px solid #267b19;padding-bottom:5px">{{user.title}}</p></td></tr></tbody></table>'
    const stored = sanitizeSignatureHtml(input)
    for (const expected of ["<table", 'cellpadding="0"', 'width="130"', "border-collapse:collapse", "max-width:620px", "font-family:Arial,Helvetica,sans-serif", "padding-right:26px", "font-style:italic", "border-bottom:2px solid #267b19", "{{user.name}}", "{{user.title}}"]) {
      expect(stored).toContain(expected)
    }
    expect(renderTemplate(stored, { user: { name: "Jenifer", title: "Support" } })).toContain("Jenifer")
    expect(renderTemplate(stored, { user: { name: "<script>", title: "Support" } })).toContain("&lt;script&gt;")
  })
  it("retains the existing narrower sanitizer for non-signature snippets", () => {
    expect(sanitizeRichText('<p style="padding:10px;color:#267b19">Test</p>')).not.toContain("padding")
  })
  it("drops untrusted styles, handlers, code and unsafe URLs", () => {
    const result = sanitizeSignatureHtml('<p style="position:fixed;background-image:url(https://example.com/pixel);color:#267b19" onclick="alert(1)">Safe</p><script>alert(1)</script><a href="javascript:alert(1)">Link</a>')
    expect(result).toContain("color:#267b19")
    for (const bad of ["position", "background-image", "onclick", "<script", "javascript:"]) expect(result).not.toContain(bad)
  })
})
