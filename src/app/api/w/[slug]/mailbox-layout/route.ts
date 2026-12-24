import { eq } from "drizzle-orm"
import { z } from "zod"
import { ApiError, json, parseJson, route } from "@/server/api"
import { inboxContext } from "@/server/conversations/context"
import { db, schema } from "@/server/db"
import type { MailboxLayout } from "@/lib/inbox/mailbox-layout"

const inputSchema = z.object({
  accountIds: z.array(z.uuid()).max(500).refine((ids) => new Set(ids).size === ids.length, "Duplicate mailbox"),
  inboxesFirst: z.boolean(),
}).strict()

/** A browser session can reorder its own visible mailboxes only.
 * The existing JSON preferences column needs no database migration. */
export const PATCH = route<{ slug: string }>(async (req, { params }) => {
  const { ctx, scope } = await inboxContext(req, (await params).slug)
  if (ctx.via !== "session" || ctx.session.impersonatorId) throw new ApiError(403, "Only your own signed-in account can change its mailbox layout", "forbidden")
  const layout: MailboxLayout = await parseJson(req, inputSchema)
  const authorized = new Set(scope.accountIds)
  if (layout.accountIds.some((id) => !authorized.has(id))) throw new ApiError(403, "Your mailbox access changed. Refresh and try again.", "forbidden")

  await db.transaction(async (tx) => {
    const [row] = await tx.select({ preferences: schema.users.preferences }).from(schema.users).where(eq(schema.users.id, ctx.user.id)).for("update")
    if (!row) throw new ApiError(404, "User not found", "not_found")
    const previous = row.preferences ?? {}
    await tx.update(schema.users).set({
      preferences: {
        ...previous,
        mailboxLayoutByWorkspace: { ...previous.mailboxLayoutByWorkspace, [ctx.org.id]: layout },
      },
    }).where(eq(schema.users.id, ctx.user.id))
  })

  return json({ layout })
})
