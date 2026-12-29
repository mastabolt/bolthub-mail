import { describe, expect, it, vi } from "vitest"
import { pdfRenderScale, readPreviewPdf } from "./pdf-preview"

describe("attachment preview", () => {
  it("caps bitmap dimensions and pixels even for large pages", () => {
    const scale = pdfRenderScale(20000, 15000, 1000, 250, 2)
    expect(20000 * scale).toBeLessThanOrEqual(4000)
    expect(Math.floor(20000 * scale) * Math.floor(15000 * scale)).toBeLessThanOrEqual(8_000_000)
    expect(() => pdfRenderScale(0, 200, 400, 100, 1)).toThrow()
  })
  it("uses the authorized attachment API and rejects HTML and external URLs", async () => {
    vi.stubGlobal("window", { location: { origin: "https://mail.example.test" } })
    const fetcher = vi.fn().mockResolvedValueOnce(new Response("%PDF-1.7\nfixture", { headers: { "content-type": "application/pdf" } }))
      .mockResolvedValueOnce(new Response("<html>sign in</html>", { headers: { "content-type": "text/html" } }))
      .mockResolvedValueOnce(new Response("not a PDF", { headers: { "content-type": "application/pdf" } }))
    vi.stubGlobal("fetch", fetcher)
    try {
      const path = "/api/w/bolthub/attachments/00000000-0000-4000-8000-000000000001?inline=1"
      const signal = new AbortController().signal
      expect(new TextDecoder().decode(await readPreviewPdf(path, signal))).toContain("%PDF-")
      await expect(readPreviewPdf(path, signal)).rejects.toThrow()
      await expect(readPreviewPdf(path, signal)).rejects.toThrow()
      await expect(readPreviewPdf("https://external.example" + path, signal)).rejects.toThrow()
      expect(fetcher).toHaveBeenCalledTimes(3)
      expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: "same-origin", redirect: "error", cache: "no-store" })
    } finally { vi.unstubAllGlobals() }
  })
})
