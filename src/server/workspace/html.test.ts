import { describe, expect, it } from "vitest"
import { sanitizeRichText } from "./html"
import { sanitizeComposerHtml } from "../conversations/sanitize"

describe("HTML email signatures", () => {
  const sample = '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tbody><tr><td width="140" valign="middle" style="width:140px;text-align:center"><img src="https://example.com/logo.png" width="100" height="100" style="border-radius:50px"></td><td style="border-bottom:2px solid rgb(29,133,16);padding:0 0 6px"><span style="font-family:Verdana,sans-serif;font-size:14pt;color:rgb(29,133,16)">Support</span></td></tr></tbody></table>'
  it("retains email table formatting through settings and composer sanitization", () => {
    const saved = sanitizeRichText(sample, { signature: true })
    const sent = sanitizeComposerHtml(saved)
    for (const html of [saved, sent]) {
      expect(html).toContain('cellpadding="0"')
      expect(html).toContain('valign="middle"')
      expect(html).toContain("border-collapse:collapse")
      expect(html).toMatch(/border-bottom:\s*2px solid rgb\(\s*29,\s*133,\s*16\s*\)/)
      expect(html).toContain("border-radius:50px")
      expect(html).toContain("font-size:14pt")
      expect(html).toContain("font-family:Verdana,sans-serif")
    }
  })
  it("does not relax active-content or layout-injection protections", () => {
    const saved = sanitizeRichText('<div style="position:fixed;z-index:999;background-image:url(https://evil.example);font-family:expression(alert(1));color:#123" onclick="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">Link</a></div>', { signature: true })
    expect(saved).not.toMatch(/position:|z-index:|background-image:|expression\(|onclick|<script|javascript:/i)
    expect(saved).toContain("color:#123")
  })
  it("keeps other rich-text settings on their existing allowlist", () => {
    expect(sanitizeRichText(sample)).not.toContain("border-radius")
    expect(sanitizeRichText(sample)).not.toContain("14pt")
  })
})
