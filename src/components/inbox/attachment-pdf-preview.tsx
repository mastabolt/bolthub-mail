"use client"

import { useEffect, useRef, useState } from "react"
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist"
import { readPreviewPdf, pdfRenderScale, renderPreviewFrame } from "@/lib/inbox/pdf-preview"

const assets = "/pdf-preview-v6-5-438/"

export function AttachmentPdfPreview({ url, filename }: { url: string; filename: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState("")
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [width, setWidth] = useState(640)
  const [rendering, setRendering] = useState(true)
  const [renderedPage, setRenderedPage] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const node = viewport.current
    if (!node) return
    const measure = () => setWidth(Math.max(1, node.clientWidth - 32))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let active = true
    let task: PDFDocumentLoadingTask | undefined
    const controller = new AbortController()
    setDoc(null); setError(""); setPage(1); setZoom(100); setRendering(true); setRenderedPage(null)
    void (async () => {
      try {
        const data = await readPreviewPdf(url, controller.signal)
        const pdf = await import("pdfjs-dist")
        if (!active) return
        pdf.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs"
        task = pdf.getDocument({
          data, cMapUrl: assets + "cmaps/", cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/", wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/", enableXfa: false,
          maxImageSize: 32_000_000, canvasMaxAreaInBytes: 64_000_000,
        })
        const result = await task.promise
        if (!active) return
        if (!result.numPages) throw new Error("Empty document")
        setDoc(result)
      } catch {
        if (active) { setError("Unable to preview this PDF. It may be unavailable, password-protected, damaged or too large. Download it to open it."); setRendering(false) }
      }
    })()
    return () => {
      active = false; controller.abort()
      if (task) void task.destroy().catch(() => {})
    }
  }, [url, attempt])

  useEffect(() => {
    if (!doc) return
    let active = true
    let task: RenderTask | undefined
    const target = canvas.current
    setRendering(true); setError("")
    void (async () => {
      try {
        const current = await doc.getPage(page)
        if (!active || !target) return
        const original = current.getViewport({ scale: 1 })
        const cssScale = pdfRenderScale(original.width, original.height, width, zoom, 1)
        const pixelScale = pdfRenderScale(original.width, original.height, width, zoom, Math.min(2, window.devicePixelRatio || 1))
        const display = current.getViewport({ scale: cssScale })
        const surface = current.getViewport({ scale: pixelScale })
        // Render into a detached canvas. A cancelled or superseded render must
        // never clear the visible page or share a canvas with the next task.
        const committed = await renderPreviewFrame(target, surface, display, buffer => {
          // Canvas only: never attach annotation actions, forms, links or PDF scripting.
          task = current.render({ canvas: buffer, viewport: surface, annotationMode: 0 })
          return task.promise
        }, () => active)
        if (committed && active) { setRenderedPage(page); setRendering(false) }
      } catch {
        if (active) { setError("This page could not be displayed. Try another page or download the PDF."); setRendering(false) }
      }
    })()
    return () => { active = false; task?.cancel() }
  }, [doc, page, zoom, width])

  const control = "rounded border bg-background px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-40"
  return <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label={filename}>
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b p-2">
      <button className={control} disabled={!doc || page <= 1} onClick={() => setPage(n => n - 1)}>Previous</button>
      <span className="min-w-20 text-center text-xs" aria-live="polite">{doc ? page + " / " + doc.numPages : "Page —"}</span>
      <button className={control} disabled={!doc || page >= doc.numPages} onClick={() => setPage(n => n + 1)}>Next</button>
      <button className={control} disabled={!doc || zoom <= 75} aria-label="Zoom out" onClick={() => setZoom(n => Math.max(75, n - 25))}>−</button>
      <button className={control} disabled={!doc} aria-label="Fit to width" onClick={() => setZoom(100)}>{zoom}%</button>
      <button className={control} disabled={!doc || zoom >= 250} aria-label="Zoom in" onClick={() => setZoom(n => Math.min(250, n + 25))}>+</button>
    </div>
    <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-scroll bg-muted/30 p-4" style={{ scrollbarGutter: "stable" }} aria-busy={rendering}>
      {error && <div role="alert" className="mx-auto max-w-md rounded border bg-background p-4 text-center text-sm"><p>{error}</p><button className={control + " mt-3"} onClick={() => setAttempt(n => n + 1)}>Retry</button></div>}
      {!error && rendering && <p role="status" className={renderedPage === null ? "p-3 text-center text-sm text-muted-foreground" : "sr-only"}>{renderedPage === null ? "Loading PDF…" : "Updating PDF page…"}</p>}
      <canvas ref={canvas} role="img" aria-label={"PDF page " + (renderedPage ?? page)} aria-hidden={renderedPage === null || !!error} className="mx-auto block max-w-none bg-white shadow" style={{ visibility: !error && renderedPage !== null ? "visible" : "hidden" }}/>
    </div>
  </div>
}
