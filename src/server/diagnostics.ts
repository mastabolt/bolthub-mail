import "server-only"
import { appendFile, mkdir, rename, stat } from "node:fs/promises"
import { join } from "node:path"

// Numeric diagnostics only; no message text, user IDs, query text, URLs or secrets.
// Keep a small rolling file on the existing data volume so a redeploy cannot
// erase the last failure. Never block the application on diagnostics I/O.
const state = ((globalThis as unknown as {
  __dispatchDiagnostics?: {
    active: number; peak: number; last: Map<string, number>; writing: boolean
  }
}).__dispatchDiagnostics ??= { active: 0, peak: 0, last: new Map(), writing: false })

export function beginDispatchRequest() {
  state.active++
  state.peak = Math.max(state.active, state.peak)
  const start = performance.now()
  return (operation: string) => {
    state.active = Math.max(0, state.active - 1)
    const elapsedMs = Math.round(performance.now() - start)
    if (elapsedMs >= 2000) recordDispatchDiagnostic("slow_" + operation, { elapsedMs })
  }
}

export function recordDispatchDiagnostic(kind: string, fields: Record<string, number | boolean> = {}) {
  const now = Date.now()
  if (now - (state.last.get(kind) ?? 0) < 60000) return
  state.last.set(kind, now)
  const memory = process.memoryUsage()
  const row = JSON.stringify({
    at: new Date(now).toISOString(), kind, activeRequests: state.active, peakRequests: state.peak,
    rssMb: Math.round(memory.rss / 1048576), heapUsedMb: Math.round(memory.heapUsed / 1048576),
    uptimeSec: Math.round(process.uptime()), ...fields,
  })
  console.warn("[dispatch-diagnostic]", row)
  if (state.writing) return
  state.writing = true
  void (async () => {
    const directory = join(process.env.DATA_DIR || "/data", "diagnostics")
    const file = join(directory, "dispatch-health.jsonl")
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const size = (await stat(file).catch(() => null))?.size ?? 0
    if (size > 256 * 1024) await rename(file, join(directory, "dispatch-health.previous.jsonl"))
    await appendFile(file, row + "\n", { mode: 0o600 })
  })().catch(() => {}).finally(() => { state.writing = false })
}
