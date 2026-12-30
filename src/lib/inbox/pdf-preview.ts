const MAX_BYTES = 30 * 1024 * 1024

export async function readPreviewPdf(input: string, signal: AbortSignal): Promise<Uint8Array> {
  const url = new URL(input, window.location.origin)
  if (url.origin !== window.location.origin || !/^\/api\/w\/bolthub\/attachments\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url.pathname) || url.searchParams.get("inline") !== "1") throw new Error("Invalid preview address")
  const response = await fetch(url, { credentials: "same-origin", redirect: "error", signal, cache: "no-store" })
  if (!response.ok || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf" || Number(response.headers.get("content-length")) > MAX_BYTES || !response.body) throw new Error("Preview unavailable")
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > MAX_BYTES) { await reader.cancel(); throw new Error("Preview too large") }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-")) throw new Error("Invalid PDF")
  return bytes
}

export function pdfRenderScale(width: number, height: number, available: number, zoom: number, density: number) {
  if (![width, height, available, zoom, density].every(n => Number.isFinite(n) && n > 0)) throw new Error("Invalid page dimensions")
  return Math.min(Math.min(available, 1100) / width * zoom / 100 * density, 4000 / width, 4000 / height, Math.sqrt(8_000_000 / (width * height)))
}

/** Keep the displayed page untouched until its replacement is fully rendered. */
export async function renderPreviewFrame(
  target: HTMLCanvasElement,
  surface: { width: number; height: number },
  display: { width: number; height: number },
  render: (buffer: HTMLCanvasElement) => Promise<unknown>,
  isCurrent: () => boolean,
): Promise<boolean> {
  const buffer = target.ownerDocument.createElement("canvas")
  buffer.width = Math.max(1, Math.floor(surface.width))
  buffer.height = Math.max(1, Math.floor(surface.height))
  try {
    await render(buffer)
    if (!isCurrent()) return false
    const ctx = target.getContext("2d")
    if (!ctx) throw new Error("Canvas unavailable")
    target.width = buffer.width
    target.height = buffer.height
    target.style.width = Math.round(display.width) + "px"
    target.style.height = Math.round(display.height) + "px"
    ctx.drawImage(buffer, 0, 0)
    return true
  } finally {
    // Release the detached bitmap, including after cancellation.
    buffer.width = 0
    buffer.height = 0
  }
}
