import "server-only"
import { and, eq, inArray } from "drizzle-orm"
import { db, schema } from "@/server/db"
import { getAccountAccess } from "@/server/access"
import { atLeast, loadAccessible, type Ctx, type InboxScope } from "./scope"

type MailTarget = { kind: string; accountId: string | null; createdBy?: string | null }

/** Resolve existing mailbox access, never access gained by an assignment or mention. */
export async function eligibleAssignmentIds(orgId: string, targets: MailTarget[], userIds?: string[]): Promise<string[]> {
  if (!targets.length || targets.some(t => t.kind !== "email" || !t.accountId) || (userIds && !userIds.length)) return []
  const members = await db.select({ id: schema.users.id, permissions: schema.roles.permissions })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .innerJoin(schema.roles, eq(schema.roles.id, schema.memberships.roleId))
    .where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.status, "active"), eq(schema.users.status, "active"), userIds ? inArray(schema.users.id, userIds) : undefined))
  const accounts = [...new Set(targets.map(t => t.accountId!))]
  const eligible = await Promise.all(members.map(async m => {
    const access = await getAccountAccess({ org: { id: orgId }, user: { id: m.id }, permissions: new Set(m.permissions) })
    return accounts.every(id => access.has(id)) ? m.id : null
  }))
  return eligible.filter((id): id is string => id !== null)
}

export async function assignmentCandidates(ctx: Ctx, scope: InboxScope, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)]
  const rows = await loadAccessible(ctx, scope, unique)
  if (rows.length !== unique.length || rows.some(r => !atLeast(r.level, "reply"))) return []
  return eligibleAssignmentIds(ctx.org.id, rows.map(r => r.conversation), ctx.permissions.has("conversations.assign") ? undefined : [ctx.user.id])
}
