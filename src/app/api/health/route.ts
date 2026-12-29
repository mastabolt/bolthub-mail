import { sql } from "drizzle-orm"
import postgres from "postgres"
import { getDatabaseUrl } from "@/server/env"
import { recordDispatchDiagnostic } from "@/server/diagnostics"
import { db } from "@/server/db"
import { createDatabaseProbe } from "@/server/db/health-probe"
import pkg from "../../../../package.json"

/**
 * Liveness/readiness probe for Docker, Coolify and uptime monitors.
 * Public and unauthenticated, so it must never expose anything sensitive.
 *
 *   GET /api/health  →  200 { status: "ok", version, db: "ok", uptime }
 *                    →  503 { status: "error", version, db: "error", uptime }
 */
export const dynamic = "force-dynamic"

const DB_TIMEOUT_MS = 3_000

const checkDatabase = createDatabaseProbe(
  () => db.execute(sql`select 1`),
  DB_TIMEOUT_MS,
  reason => console.error("[health] database check failed:", reason),
)

// A separate one-connection probe distinguishes database reachability from a
// blocked shared web pool. It is diagnostic only: primary readiness stays false.
const diagnosticDb = postgres(getDatabaseUrl(), {
  max: 1, connect_timeout: 2, idle_timeout: 10,
  connection: { application_name: "bolthub-dispatch-diagnostic", statement_timeout: 2000 },
})
const checkIndependent = createDatabaseProbe(() => diagnosticDb`select 1`, 2500)
let lastDiagnostic = 0
export async function GET() {
  const dbOk = await checkDatabase()
  if (!dbOk && Date.now() - lastDiagnostic >= 60000) {
    lastDiagnostic = Date.now()
    void checkIndependent().then(databaseReachable => {
      recordDispatchDiagnostic("readiness_failed", { databaseReachable })
    }).catch(() => recordDispatchDiagnostic("readiness_failed", { databaseReachable: false }))
  }
  return Response.json(
    { status: dbOk ? "ok" : "error", version: pkg.version, db: dbOk ? "ok" : "error", uptime: Math.round(process.uptime()) },
    { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  )
}
