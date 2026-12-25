import { z } from "zod"
import type { NextRequest } from "next/server"
import { sql } from "drizzle-orm"
import { db } from "@/server/db"
import { ApiError, json, parseJson, requireApiOrg, route } from "@/server/api"
import { encrypt, hashToken } from "@/server/crypto"
import { pushPublicKey, validPushEndpoint } from "@/server/push-vapid"

async function context(req: NextRequest, slug: string) {
  const ctx = await requireApiOrg(req, slug)
  if (ctx.via !== "session" || ctx.session.impersonatorId || ctx.locked || (!ctx.permissions.has("conversations.read") && !ctx.permissions.has("conversations.reply"))) {
    throw new ApiError(403, "Notifications require an active mail session", "forbidden")
  }
  return ctx
}
export const GET = route<{ slug: string }>(async (req, { params }) => {
  const ctx = await context(req, (await params).slug)
  const rows = await db.execute<{ endpoint_hash: string }>(sql`select endpoint_hash from boltmail_push_subscriptions where session_id = ${ctx.session.id}::uuid and org_id = ${ctx.org.id}::uuid`)
  return json({ publicKey: pushPublicKey(), registered: rows.length > 0 }, { headers: { "Cache-Control": "no-store" } })
})
export const POST = route<{ slug: string }>(async (req, { params }) => {
  const ctx = await context(req, (await params).slug)
  const { endpoint } = await parseJson(req, z.object({ endpoint: z.string().max(2048) }))
  if (!validPushEndpoint(endpoint)) throw new ApiError(400, "This browser's push service is not supported", "unsupported_push")
  // An endpoint can be associated with only one authenticated device session.
  await db.execute(sql`insert into boltmail_push_subscriptions (endpoint_hash, endpoint_enc, session_id, org_id)
    values (${hashToken(endpoint)}, ${encrypt(endpoint)}, ${ctx.session.id}::uuid, ${ctx.org.id}::uuid)
    on conflict (endpoint_hash) do update set endpoint_enc = excluded.endpoint_enc, session_id = excluded.session_id, org_id = excluded.org_id, created_at = now()`)
  return json({ enabled: true })
})
export const DELETE = route<{ slug: string }>(async (req, { params }) => {
  const ctx = await context(req, (await params).slug)
  await db.execute(sql`delete from boltmail_push_subscriptions where session_id = ${ctx.session.id}::uuid and org_id = ${ctx.org.id}::uuid`)
  return json({ enabled: false })
})
