import "server-only"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db, schema } from "@/server/db"
import { ApiError } from "@/server/api"
import { publish } from "@/server/realtime"
import { loadOneAccessible, type Ctx, type InboxScope } from "./scope"

export const receiptSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("read"), messageId: z.uuid() }),
  z.object({ mode: z.literal("unread") }),
])

export async function recordChatReceipt(ctx: Ctx, scope: InboxScope, id: string, input: z.infer<typeof receiptSchema>) {
  const row = await loadOneAccessible(ctx, scope, id)
  if (!row || row.conversation.kind !== "chat" || !row.conversation.chatMemberIds.includes(ctx.user.id)) throw new ApiError(404, "Chat not found", "not_found")
  const me = ctx.user.id
  const receipt = await db.transaction(async tx => {
    // Serialize read and explicit unread for this member; do not mark later arrivals.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id + ":" + me}, 0))`)
    const condition = input.mode === "read" ? sql`and cm.id = ${input.messageId}::uuid` : sql`and cm.author_id is distinct from ${me}::uuid`
    const result = await tx.execute<{ last_read_at: string }>(sql`
      insert into conversation_user_state (conversation_id, user_id, last_read_at, unread)
      select ${id}::uuid, ${me}::uuid,
        ${input.mode === "read" ? sql`cm.created_at` : sql`cm.created_at - interval '1 millisecond'`},
        ${input.mode === "unread"}
      from comments cm
      where cm.org_id = ${ctx.org.id}::uuid and cm.conversation_id = ${id}::uuid
        and cm.deleted_at is null ${condition}
      order by cm.created_at desc, cm.id desc limit 1
      on conflict (conversation_id, user_id) do update set
        last_read_at = ${input.mode === "read" ? sql`greatest(conversation_user_state.last_read_at, excluded.last_read_at)` : sql`excluded.last_read_at`},
        unread = excluded.unread, updated_at = now()
      returning last_read_at::text
    `)
    if (!result.length) throw new ApiError(400, "No matching chat message", "invalid_message")
    if (input.mode === "read") await tx.execute(sql`
      update notifications n set read_at = now()
      where n.org_id = ${ctx.org.id}::uuid and n.user_id = ${me}::uuid
        and n.conversation_id = ${id}::uuid and n.read_at is null
        and exists (select 1 from comments cm join conversation_user_state st on st.conversation_id = cm.conversation_id and st.user_id = ${me}::uuid
          where cm.id = n.comment_id and cm.created_at <= st.last_read_at)
    `)
    const [state] = await tx.select({ lastReadAt: schema.conversationUserState.lastReadAt }).from(schema.conversationUserState).where(and(eq(schema.conversationUserState.conversationId, id), eq(schema.conversationUserState.userId, me)))
    const [pending] = await tx.execute<{ count: number }>(sql`select count(*)::int as count from comments cm
      where cm.conversation_id = ${id}::uuid and cm.org_id = ${ctx.org.id}::uuid and cm.deleted_at is null
      and cm.author_id is distinct from ${me}::uuid and not exists (select 1 from conversation_user_state s where s.conversation_id = cm.conversation_id and s.user_id = ${me}::uuid and s.last_read_at >= cm.created_at)`)
    return { lastReadAt: state?.lastReadAt?.toISOString() ?? null, unreadCount: Number(pending?.count ?? 0) }
  })
  await publish({ orgId: ctx.org.id, type: "conversation.updated", conversationId: id, actorId: me, userIds: row.conversation.chatMemberIds })
  return receipt
}
