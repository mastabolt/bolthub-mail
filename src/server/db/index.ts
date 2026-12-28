import "server-only"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import { getDatabaseUrl } from "@/server/env"
import * as schema from "./schema"

type DB = ReturnType<typeof createDb>

function createDb() {
  const role = process.env.DISPATCH_PROCESS_ROLE
  const client = postgres(getDatabaseUrl(), {
    max: Number(process.env.DB_POOL_SIZE || 10),
    idle_timeout: 30,
    connect_timeout: 15,
    onnotice: () => {},
    connection: {
      application_name: role === "web" ? "bolthub-dispatch-web" : role === "worker" ? "bolthub-dispatch-worker" : "bolthub-dispatch",
      // Only bound interactive web work; bulk IMAP imports and migrations keep their existing limits.
      ...(role === "web" ? { statement_timeout: 60_000, lock_timeout: 15_000, idle_in_transaction_session_timeout: 45_000 } : {}),
    },
  })
  return drizzle(client, { schema, casing: undefined })
}

const globalForDb = globalThis as unknown as { __dispatchDb?: DB }

/** Singleton Drizzle client (survives HMR in development). */
export const db: DB = (globalForDb.__dispatchDb ??= createDb())

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0]
export type DbOrTx = DB | Tx

export { schema }
