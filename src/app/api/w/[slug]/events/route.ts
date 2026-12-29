import type { NextRequest } from "next/server"
import { and, eq, gt, isNull, or } from "drizzle-orm"
import { errorResponse, requireApiOrg } from "@/server/api"
import { SESSION_COOKIE, validateSessionToken } from "@/server/auth/session"
import { subscribe, type RealtimeEvent } from "@/server/realtime"
import { createBoundedEventQueue } from "@/server/realtime-queue"
import { recordDispatchDiagnostic } from "@/server/diagnostics"
import { db, schema } from "@/server/db"
import { getAccountAccess, visibleConversationIds } from "@/server/access"
import { assertApiScope } from "@/server/conversations/context"
import {isManagedId,managedPolicy} from "@/server/bolthub-managed"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const HEARTBEAT_MS = 20_000
const RECHECK_MS = 5 * 60_000
const VISIBILITY_TTL_MS = 30_000

/**
 * GET /api/w/[slug]/events — Server-Sent Events stream of realtime events
 * for this workspace (`data: RealtimeEvent` JSON per message). Events with
 * `userIds` are only delivered to those users; events about a conversation
 * only to members who can see it (cached per connection for 30s). Clients
 * refetch data on events; the regular API enforces visibility as well.
 * Heartbeat comment every 20s; the session and membership are re-validated
 * every 5 minutes.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  let ctx: Awaited<ReturnType<typeof requireApiOrg>>
  try {
    ctx = await requireApiOrg(req, slug)
    assertApiScope(ctx, "conversations.read")
  } catch (err) {
    return errorResponse(err)
  }
  const me = ctx.user.id
  const orgId = ctx.org.id
  const token = req.cookies.get(SESSION_COOKIE)?.value
  const encoder = new TextEncoder()
  let closed = false
  let cleanup = () => {}

  const visibility = new Map<string, { visible: boolean; at: number }>()
  let accounts: { ids: string[]; at: number } | null = null
  const canSee = async (conversationId: string) => {
    const now = Date.now()
    const hit = visibility.get(conversationId)
    if (hit && now - hit.at < VISIBILITY_TTL_MS) return hit.visible
    if (!accounts || now - accounts.at >= VISIBILITY_TTL_MS) accounts = { ids: [...(await getAccountAccess(ctx)).keys()], at: now }
    const visible = (await visibleConversationIds(ctx, [conversationId], accounts.ids)).has(conversationId)
    if (visibility.size >= 5000) visibility.clear()
    visibility.set(conversationId, { visible, at: now })
    return visible
  }
  /** Explicitly addressed events and my own always arrive; other conversation events need visibility. */
  const deliverable = async (event: RealtimeEvent) => {
    if(isManagedId(me)){
      if(!(await managedPolicy(me))?.mail)return false
      if(!event.conversationId)return event.userIds?.includes(me)===true && event.type==="notification.created"
      const fresh=[...(await getAccountAccess(ctx)).keys()]
      return (await visibleConversationIds(ctx,[event.conversationId],fresh)).has(event.conversationId)
    }
    if (!event.conversationId) return true
    if (event.userIds) {
      // Addressed to me about this conversation (assigned, mentioned...): its visibility may have changed.
      visibility.delete(event.conversationId)
      return true
    }
    if (event.actorId === me) return true
    return canSee(event.conversationId).catch(() => false)
  }
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let unsubscribe: (() => void) | undefined
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let recheck: ReturnType<typeof setInterval> | undefined
      let expiry: ReturnType<typeof setTimeout> | undefined
      let rechecking = false
      const send = (chunk: string) => {
        if (closed) return
        if (controller.desiredSize !== null && controller.desiredSize <= -32) {
          recordDispatchDiagnostic("sse_backpressure")
          cleanup()
          return
        }
        try {
          controller.enqueue(encoder.encode(chunk))
        } catch {
          cleanup()
        }
      }
      const queue = createBoundedEventQueue<RealtimeEvent>(async event => {
        if (closed || !(await deliverable(event)) || closed) return
        const { userIds: _recipients, ...payload } = event
        if (isManagedId(me) && !event.conversationId) delete payload.data
        void _recipients
        send(`data: ${JSON.stringify(payload)}\n\n`)
      }, reason => {
        recordDispatchDiagnostic(reason === "overflow" ? "sse_queue_overflow" : "sse_delivery_error", { queued: queue.pending() })
        cleanup()
      })
      cleanup = () => {
        if (closed) return
        closed = true
        queue.stop()
        if (heartbeat) clearInterval(heartbeat)
        if (recheck) clearInterval(recheck)
        if (expiry) clearTimeout(expiry)
        req.signal.removeEventListener("abort", cleanup)
        unsubscribe?.()
        try { controller.close() } catch { /* already closed */ }
      }
      if (req.signal.aborted) { cleanup(); return }
      req.signal.addEventListener("abort", cleanup, { once: true })
      send(`retry: 3000\n\n`)
      send(`event: ready\ndata: ${JSON.stringify({ userId: me, at: new Date().toISOString() })}\n\n`)
      try {
        const remove = await subscribe(event => {
          if (closed || event.orgId !== orgId || (event.userIds && !event.userIds.includes(me))) return
          queue.push(event)
        })
        if (closed) { remove(); return }
        unsubscribe = remove
      } catch {
        recordDispatchDiagnostic("sse_subscribe_error")
        cleanup()
        return
      }
      heartbeat = setInterval(() => send(`: ping ${Date.now()}\n\n`), HEARTBEAT_MS)
      // The bridge uses short-lived signed identities rather than native API keys.
      // Reconnect on expiry so the proxy obtains a fresh identity; never emit logout
      // simply because the bridge token has reached its normal expiry.
      if (ctx.via === "api_key" && !ctx.apiKeyId) {
        expiry = setTimeout(cleanup, Math.max(0, ctx.session.expiresAt.getTime() - Date.now()))
        return
      }
      recheck = setInterval(async () => {
        if (closed || rechecking) return
        rechecking = true
        try {
          const session =
            ctx.via === "session"
              ? await validateSessionToken(token)
              : await db.query.apiKeys.findFirst({
                  where: and(
                    eq(schema.apiKeys.id, ctx.apiKeyId!),
                    isNull(schema.apiKeys.revokedAt),
                    or(isNull(schema.apiKeys.expiresAt), gt(schema.apiKeys.expiresAt, new Date()))
                  ),
                  columns: { id: true },
                })
          const membership = session
            ? await db.query.memberships.findFirst({
                where: and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.userId, me), eq(schema.memberships.status, "active")),
                columns: { id: true },
              })
            : null
          if (!membership) {
            send(`event: logout\ndata: {}\n\n`)
            cleanup()
          }
        } catch {
          // Fail closed on failed revalidation, without logging identity data.
          recordDispatchDiagnostic("sse_revalidation_error")
          cleanup()
        } finally {
          rechecking = false
        }
      }, RECHECK_MS)
    },
    cancel() { cleanup() },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
