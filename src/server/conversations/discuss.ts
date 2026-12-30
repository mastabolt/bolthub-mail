import "server-only"
import { and, eq, inArray, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { db, schema } from "@/server/db"
import { ApiError } from "@/server/api"
import { getAccountAccess, filterVisibleRecipients } from "@/server/access"
import { publish } from "@/server/realtime"
import { notify } from "@/server/notifications"
import { loadOneAccessible, type Ctx, type InboxScope } from "./scope"
import { actorName } from "./mutations"
import { sanitizeCommentHtml } from "./sanitize"
import { renderDiscussionNote } from "./discussion-note"

export const discussSchema = z.object({ chatId: z.uuid(), requestId: z.uuid(), note: z.string().max(2000).default(""), syncReplies: z.boolean().default(true), mentions: z.array(z.object({ dispatchUserId: z.uuid(), start: z.number().int().nonnegative(), end: z.number().int().positive(), name: z.string().min(1).max(200) })).max(40).default([]) })
type Conv = typeof schema.conversations.$inferSelect
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const eventType = "email_discussion"
const replyType = "email_discussion_reply"
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const link = (area: "mail" | "chat", id: string) => "https://bolthub.net/bolthub/" + area + "?conversation=" + id
const linked = (area: "mail" | "chat", id: string) => { const url = link(area, id); return '<a href="' + url + '">' + url + '</a>' }
const denied = () => new ApiError(403, "Everyone in the selected chat must have access to this email mailbox.", "discussion_access")

async function assertAudience(ctx: Ctx, email: Conv, chat: Conv) {
  if (email.kind !== "email" || !email.accountId || email.messageCount < 1 || chat.kind !== "chat" || !chat.chatMemberIds.includes(ctx.user.id)) throw denied()
  const ids = [...new Set(chat.chatMemberIds)]
  const members = await db.select({ userId: schema.memberships.userId, permissions: schema.roles.permissions })
    .from(schema.memberships).innerJoin(schema.roles, eq(schema.roles.id, schema.memberships.roleId))
    .where(and(eq(schema.memberships.orgId, ctx.org.id), eq(schema.memberships.status, "active"), inArray(schema.memberships.userId, ids)))
  if (members.length !== ids.length) throw denied()
  const allowed = await Promise.all(members.map(async m => {
    const access = await getAccountAccess({ org: ctx.org, user: { id: m.userId }, permissions: new Set(m.permissions) })
    return access.has(email.accountId!)
  }))
  const viewers = await filterVisibleRecipients(ctx.org.id, chat.id, ids)
  if (allowed.some(ok => !ok) || viewers.length !== ids.length) throw denied()
}

async function insertInternal(tx: Tx, ctx: Ctx, conv: Conv, body: string, parentId: string | null = null, mentions: string[] = []) {
  const [comment] = await tx.insert(schema.comments).values({ orgId: ctx.org.id, conversationId: conv.id, authorId: ctx.user.id, body, mentions, parentId }).returning()
  await tx.update(schema.conversations).set({ commentCount: sql`${schema.conversations.commentCount} + 1`, lastActivityAt: new Date(), ...(conv.kind === "chat" ? { snippet: "Discussed an email" } : {}) }).where(eq(schema.conversations.id, conv.id))
  return comment!
}

export async function discussEmail(ctx: Ctx, scope: InboxScope, emailId: string, input: z.infer<typeof discussSchema>) {
  const email = (await loadOneAccessible(ctx, scope, emailId))?.conversation
  const chat = (await loadOneAccessible(ctx, scope, input.chatId))?.conversation
  if (!email || !chat || !email.accountId || !scope.access.has(email.accountId)) throw denied()
  await assertAudience(ctx, email, chat)
  let rendered: ReturnType<typeof renderDiscussionNote>
  try { rendered = renderDiscussionNote(input.note, input.mentions, chat.chatMemberIds, ctx.user.id) }
  catch { throw new ApiError(400, "Invalid discussion mention. Select a member of the target chat.", "invalid_mention") }
  const { note, ids } = rendered
  const chatBody = sanitizeCommentHtml("<p>Discussed BoltHub email: " + linked("mail", email.id) + "</p>" + (input.syncReplies ? "<p>Reply directly to this message to add your reply to the email comments.</p>" : "") + (note ? "<p>" + note + "</p>" : "")).html
  const emailBody = sanitizeCommentHtml("<p>Discussed in BoltChat: " + linked("chat", chat.id) + "</p>" + (note ? "<p>" + note + "</p>" : "")).html
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.requestId}, 0))`)
    const previous = await tx.query.conversationEvents.findFirst({ where: eq(schema.conversationEvents.id, input.requestId) })
    if (previous) {
      if (previous.orgId !== ctx.org.id || previous.actorId !== ctx.user.id || previous.conversationId !== chat.id || previous.type !== eventType || previous.data.emailId !== email.id) throw new ApiError(409, "Discussion request already used", "conflict")
      return { chatCommentId: String(previous.data.chatCommentId), emailCommentId: String(previous.data.emailCommentId), mentionIds: Array.isArray(previous.data.mentionIds) ? previous.data.mentionIds.filter((id): id is string => typeof id === "string" && chat.chatMemberIds.includes(id)) : [], created: false }
    }
    // Lock the target before writing, then reject concurrent membership changes.
    const [current] = await tx.select().from(schema.conversations).where(eq(schema.conversations.id, chat.id)).for("update")
    if (!current || current.chatMemberIds.slice().sort().join(",") !== chat.chatMemberIds.slice().sort().join(",")) throw denied()
    const cm = await insertInternal(tx, ctx, chat, chatBody, null, ids)
    const em = await insertInternal(tx, ctx, email, emailBody, null, ids)
    await tx.insert(schema.conversationEvents).values({ id: input.requestId, orgId: ctx.org.id, conversationId: chat.id, actorId: ctx.user.id, type: eventType, data: { emailId, chatCommentId: cm.id, emailCommentId: em.id, syncReplies: input.syncReplies, mentionIds: ids } })
    return { chatCommentId: cm.id, emailCommentId: em.id, mentionIds: ids, created: true }
  })
  if (result.created) await Promise.allSettled([
    publish({ orgId: ctx.org.id, type: "comment.created", conversationId: chat.id, actorId: ctx.user.id, userIds: chat.chatMemberIds, data: { commentId: result.chatCommentId } }),
    publish({ orgId: ctx.org.id, type: "comment.created", conversationId: email.id, actorId: ctx.user.id, data: { commentId: result.emailCommentId } }),
    notify({ orgId: ctx.org.id, userIds: chat.chatMemberIds.filter(id => id !== ctx.user.id && !ids.includes(id)), type: "chat", title: actorName(ctx) + " wants to discuss an email", body: "Open the linked discussion in BoltChat.", actorId: ctx.user.id, conversationId: chat.id, commentId: result.chatCommentId }),
  ])
  if (result.mentionIds.length) await Promise.allSettled([
    notify({ orgId: ctx.org.id, userIds: result.mentionIds, type: "mention", title: actorName(ctx) + " mentioned you in an email discussion", body: "Open the linked discussion in BoltChat.", actorId: ctx.user.id, conversationId: chat.id, commentId: result.chatCommentId }),
  ])
  return result
}

/** Only a real server-recorded discussion parent can trigger a mirror. */
export async function discussionReply(ctx: Ctx, scope: InboxScope, chat: Conv, parentId: string | null | undefined, text: string) {
  if (chat.kind !== "chat" || !parentId || !text.trim()) return null
  const event = await db.query.conversationEvents.findFirst({ where: and(eq(schema.conversationEvents.orgId, ctx.org.id), eq(schema.conversationEvents.conversationId, chat.id), inArray(schema.conversationEvents.type, [eventType, replyType]), sql`${schema.conversationEvents.data}->>'chatCommentId' = ${parentId}`) })
  if (!event || event.data.syncReplies !== true) return null
  const email = (await loadOneAccessible(ctx, scope, String(event.data.emailId)))?.conversation
  if (!email || !email.accountId || !scope.access.has(email.accountId)) throw denied()
  await assertAudience(ctx, email, chat)
  return { email, emailParentId: String(event.data.emailCommentId), body: sanitizeCommentHtml("<p>Reply in BoltChat: " + linked("chat", chat.id) + "</p><p>" + escape(text).replace(/\r?\n/g, "<br>") + "</p>").html }
}

export async function mirrorDiscussionReply(tx: Tx, ctx: Ctx, chat: Conv, chatCommentId: string, reply: NonNullable<Awaited<ReturnType<typeof discussionReply>>>) {
  const [current] = await tx.select().from(schema.conversations).where(eq(schema.conversations.id, chat.id)).for("update")
  if (!current || current.chatMemberIds.slice().sort().join(",") !== chat.chatMemberIds.slice().sort().join(",")) throw denied()
  const parent = await tx.query.comments.findFirst({ where: and(eq(schema.comments.id, reply.emailParentId), eq(schema.comments.conversationId, reply.email.id), isNull(schema.comments.deletedAt)) })
  if (!parent) throw new ApiError(409, "The linked email comment is no longer available", "discussion_removed")
  const mirror = await insertInternal(tx, ctx, reply.email, reply.body, parent.id)
  await tx.insert(schema.conversationEvents).values({ orgId: ctx.org.id, conversationId: chat.id, actorId: ctx.user.id, type: replyType, data: { emailId: reply.email.id, chatCommentId, emailCommentId: mirror.id, syncReplies: true } })
  return mirror.id
}
