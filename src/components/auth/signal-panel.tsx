import { Check } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Dark graphite brand panel with a green dot-matrix "signal" visual. Always
 * dark (independent of the theme) — it sits beside the form on wide screens.
 */

const COLS = 28
const ROWS = 18

// BoltHub lightning silhouette on the dot matrix.
function isMarkCell(x: number, y: number) {
  const points = [[16, 1], [7, 10], [13, 10], [11, 17], [21, 7], [15, 7]]
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

// Tiny deterministic PRNG so server and client render the same field.
function noise(x: number, y: number) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}

export function DotMatrix({ className }: { className?: string }) {
  const cells: React.ReactNode[] = []
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const mark = isMarkCell(x, y)
      const n = noise(x, y)
      const sparkle = !mark && n > 0.965
      cells.push(
        <circle
          key={`${x}-${y}`}
          cx={x * 10 + 5}
          cy={y * 10 + 5}
          r={mark ? 2.6 : 1.5}
          className={cn(
            mark ? "fill-blue-400" : sparkle ? "fill-blue-400/70 animate-pulse-dot" : "fill-white/[0.09]"
          )}
          style={
            mark
              ? { opacity: 0.55 + n * 0.45 }
              : sparkle
                ? { animationDelay: `${Math.round(n * 4000)}ms` }
                : undefined
          }
        />
      )
    }
  }
  return (
    <svg
      viewBox={`0 0 ${COLS * 10} ${ROWS * 10}`}
      className={cn("h-auto w-full", className)}
      role="img"
      aria-label="BoltHub Mail signal"
    >
      {cells}
    </svg>
  )
}

const FEATURES = [
  "Shared inboxes on Gmail, Outlook or any IMAP mailbox",
  "Internal comments, @mentions and assignments",
  "Rules, analytics and a full REST API",
  "Integrated with your BoltHub workspace",
]

export function SignalPanel({ productName = "BoltHub Mail", className }: { productName?: string; className?: string }) {
  return (
    <div
      className={cn(
        "relative flex h-full flex-col justify-between overflow-hidden bg-[#141414] p-10 text-white xl:p-14",
        className
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            "radial-gradient(60% 50% at 70% 30%, color-mix(in oklch, var(--brand) 16%, transparent), transparent 70%)",
        }}
      />
      <div className="relative font-mono text-[11px] uppercase tracking-wider text-white/50">
        {productName} · Collaborative inbox
      </div>

      <div className="relative mx-auto w-full max-w-md py-10">
        <DotMatrix />
      </div>

      <div className="relative max-w-md">
        <p className="text-2xl leading-snug font-medium tracking-tight text-balance">
          Email is a team sport.{" "}
          <span className="text-white/45">Assign, discuss and resolve — without forwarding a single message.</span>
        </p>
        <ul className="mt-8 space-y-2.5">
          {FEATURES.map((f) => (
            <li key={f} className="flex items-start gap-2.5 text-sm text-white/70">
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-brand/15">
                <Check className="size-2.5 text-brand" strokeWidth={3} />
              </span>
              {f}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
