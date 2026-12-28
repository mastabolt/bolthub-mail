import "server-only"
import { and, eq, gt, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm"
import { DRAFT_COLLABORATORS } from "@/lib/inbox/draft-sharing"
import { schema } from "@/server/db"
import { supportsStatusFilter, type ListFilters, type ParsedBox } from "@/lib/inbox/boxes"
import type { Ctx, InboxScope } from "./scope"

/**
 * SQL building blocks for mailboxes. See src/lib/inbox/boxes.ts for the
 * documented semantics. All fragments reference the `conversations` table.
 */
const c = schema.conversations

/**
 * Fully qualified column references for correlated subqueries. Drizzle
 * renders columns unqualified inside select lists, where e.g. `"id"` would
 * bind to the subquery's own table.
 */
export const CONV_ID = sql.raw(`"conversations"."id"`)
const CONV_LAST_ACTIVITY = sql.raw(`"conversations"."last_activity_at"`)

export function unreadSql(userId: string): SQL {
  // A new channel is not a message. Only a surviving incoming chat comment
  // newer than the viewer's receipt is unread; a deleted or own comment
  // must not generate a badge. Keep email's existing activity-based semantics.
  return sql`case when "conversations"."kind" = 'chat' then exists (
    select 1 from comments cm
    where cm.conversation_id = ${CONV_ID}
      and cm.org_id = "conversations"."org_id"
      and cm.deleted_at is null
      and cm.author_id is distinct from ${userId}::uuid
      and not exists (
        select 1 from conversation_user_state s
        where s.conversation_id = ${CONV_ID} and s.user_id = ${userId}
          and s.last_read_at is not null and s.last_read_at >= cm.created_at
      )
  ) else not exists (select 1 from conversation_user_state s where s.conversation_id = ${CONV_ID} and s.user_id = ${userId} and s.last_read_at is not null and s.last_read_at >= ${CONV_LAST_ACTIVITY}) end`
}

export function userFlagSql(userId: string, flag: "starred" | "pinned" | "following" | "muted"): SQL {
  return sql`exists (select 1 from conversation_user_state s where s.conversation_id = ${CONV_ID} and s.user_id = ${userId} and s.${sql.raw(flag)} = true)`
}

export function assignedToSql(userId: string): SQL {
  return sql`exists (select 1 from conversation_assignees ca where ca.conversation_id = ${CONV_ID} and ca.user_id = ${userId})`
}

export const unassignedSql: SQL = sql`not exists (select 1 from conversation_assignees ca where ca.conversation_id = ${CONV_ID})`

export function assignedToOthersSql(userId: string): SQL {
  return sql`exists (select 1 from conversation_assignees ca where ca.conversation_id = ${CONV_ID} and ca.user_id <> ${userId})`
}

export function mentionedSql(userId: string): SQL {
  return sql`exists (select 1 from comments cm where cm.conversation_id = ${CONV_ID} and ${userId}::uuid = any(cm.mentions) and cm.deleted_at is null)`
}

export function myMessageSql(userId: string, statuses: string[], direction?: "outbound"): SQL {
  const list = sql.join(
    statuses.map((s) => sql`${s}`),
    sql`, `
  )
  return sql`exists (select 1 from messages m where m.conversation_id = ${CONV_ID} and m.author_id = ${userId} and m.status::text in (${list})${direction ? sql` and m.direction = ${direction}` : sql``})`
}

/** Sent mail is shared within authorized mailboxes; pending/failed sends remain sender-only. */
export function sentMessageSql(userId: string, accountIds: string[]): SQL {
  if (!accountIds.length) return sql`false`
  const accounts = sql.join(accountIds.map(id => sql`${id}::uuid`), sql`, `)
  return sql`m.conversation_id = ${CONV_ID} and m.org_id = "conversations"."org_id" and m.account_id in (${accounts}) and m.direction = 'outbound' and (m.status = 'sent' or (m.author_id = ${userId} and m.status in ('queued', 'sending', 'failed')))`
}

export function teamSql(orgId: string, teamId: string): SQL {
  return or(
    eq(c.teamId, teamId),
    sql`${c.accountId} in (select a.id from accounts a where a.org_id = ${orgId} and a.team_id = ${teamId})`
  )!
}

export function labelSql(labelId: string): SQL {
  return sql`exists (select 1 from conversation_labels cl where cl.conversation_id = ${CONV_ID} and cl.label_id = ${labelId})`
}

export const activeSql: SQL = and(eq(c.isSpam, false), eq(c.isTrash, false))!
export const awakeSql: SQL = or(isNull(c.snoozedUntil), lte(c.snoozedUntil, sql`now()`))!
export const snoozedSql: SQL = gt(c.snoozedUntil, sql`now()`)
export const emailSql: SQL = eq(c.kind, "email")
export const hasMessagesSql: SQL = gt(c.messageCount, 0)
export const openSql: SQL = eq(c.status, "open")

/** Base condition of a box (without visibility and list filters). */
export function boxBaseSql(ctx: Ctx, scope: InboxScope, box: ParsedBox): SQL {
  const me = ctx.user.id
  const workable = and(emailSql, activeSql, awakeSql, hasMessagesSql)!
  switch (box.kind) {
    case "team":
      return and(workable, teamSql(ctx.org.id, box.id))!
    case "account":
      return and(workable, eq(c.accountId, box.id))!
    case "label":
      return and(activeSql, hasMessagesSql, labelSql(box.id))!
    case "static":
      switch (box.id) {
        case "inbox":
          return and(
            workable,
            or(
              scope.personalAccountIds.length ? inArray(c.accountId, scope.personalAccountIds) : sql`false`,
              assignedToSql(me),
              and(userFlagSql(me, "following"), unreadSql(me))
            )
          )!
        case "assigned":
          return and(workable, assignedToSql(me))!
        case "assigned-others":
          return ctx.permissions.has("members.manage") ? and(workable, assignedToOthersSql(me))! : sql`false`
        case "unassigned":
          return and(workable, unassignedSql)!
        case "mentions":
          return and(activeSql, mentionedSql(me))!
        case "starred":
          return and(eq(c.isTrash, false), hasMessagesSql, userFlagSql(me, "starred"))!
        case "snoozed":
          return and(emailSql, activeSql, snoozedSql)!
        case "drafts":
          return and(eq(c.isTrash, false), or(myMessageSql(me, ["draft"]), sql`exists (select 1 from messages m where m.conversation_id = ${CONV_ID} and m.status = 'draft' and m.is_shared_draft and ${me} = any(string_to_array(m.headers ->> ${DRAFT_COLLABORATORS}, ',')))`))!
        case "scheduled":
          return and(eq(c.isTrash, false), myMessageSql(me, ["scheduled"]))!
        case "sent":
          return and(emailSql, eq(c.isTrash, false), sql`exists (select 1 from messages m where ${sentMessageSql(me, scope.accountIds)})`)!
        case "all":
          return and(emailSql, activeSql, hasMessagesSql)!
        case "closed":
          return and(emailSql, activeSql, hasMessagesSql, eq(c.status, "closed"))!
        case "spam":
          return and(emailSql, eq(c.isSpam, true), eq(c.isTrash, false))!
        case "trash":
          return and(emailSql, eq(c.isTrash, true))!
        case "chats":
          return and(eq(c.kind, "chat"), sql`${me}::uuid = any(${c.chatMemberIds})`)!
        case "search":
          return sql`true`
      }
  }
}

/** Filters from the list header (status, unread only, assignee). */
export function listFilterSql(ctx: Ctx, box: ParsedBox, filters: ListFilters): SQL | undefined {
  const me = ctx.user.id
  const parts: SQL[] = []
  if (supportsStatusFilter(box) && filters.status && filters.status !== "all") parts.push(eq(c.status, filters.status))
  if (filters.unread) parts.push(unreadSql(me))
  switch (filters.assignee) {
    case "me":
      parts.push(assignedToSql(me))
      break
    case "none":
      parts.push(unassignedSql)
      break
    case "others":
      parts.push(assignedToOthersSql(me))
      break
  }
  return parts.length ? and(...parts) : undefined
}
