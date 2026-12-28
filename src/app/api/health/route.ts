import { sql } from "drizzle-orm"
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

export async function GET() {
  const dbOk = await checkDatabase()
  return Response.json(
    { status: dbOk ? "ok" : "error", version: pkg.version, db: dbOk ? "ok" : "error", uptime: Math.round(process.uptime()) },
    { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  )
}
