import { z } from "zod"
import { ApiError, json, parseJson, requireApiOrg, route } from "@/server/api"
import { assertPermission, assertWritable } from "@/server/authz"
import { assertNotImpersonating, auditAction } from "@/server/workspace/context"
import { getConnectOptions, listInboxes } from "@/server/workspace/queries/inboxes"
import { createInbox, getManagedAccount, permissionFor, requestInboxSync, retestAccount, runConnectionTest, scopeSchema, serverSchema, setInboxPaused } from "@/server/workspace/services/inboxes"
import { isPrivateNetworkBlocked } from "@/server/mail/net-guard"
import { publish } from "@/server/realtime"

// A narrow HTTP bridge over the existing encrypted inbox service. No passwords,
// test tokens, or raw mail server errors are returned to clients.
const credentials = serverSchema.extend({ pass: z.string().min(1).max(1024) })
const connect = z.object({
  action: z.literal("connect"),
  scope: scopeSchema,
  email: z.email().trim().toLowerCase(),
  name: z.string().trim().min(1).max(80),
  fromName: z.string().trim().max(120).default(""),
  imap: credentials,
  smtp: credentials,
  teamId: z.uuid().nullable().default(null),
  syncDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]).default(30),
})
const actionSchema = z.discriminatedUnion("action", [
  connect,
  z.object({ action: z.literal("pause"), scope: scopeSchema, id: z.uuid(), paused: z.boolean() }),
  z.object({ action: z.literal("sync"), scope: scopeSchema, id: z.uuid() }),
  z.object({ action: z.literal("test"), scope: scopeSchema, id: z.uuid() }),
])

export const GET = route<{ slug: string }>(async (req, { params }) => {
  const ctx = await requireApiOrg(req, (await params).slug)
  const personal = ctx.permissions.has("inboxes.connect_personal")
  const shared = ctx.permissions.has("inboxes.manage")
  const [personalItems, sharedItems, options, networkGuard] = await Promise.all([
    personal ? listInboxes(ctx, "personal") : Promise.resolve([]),
    shared ? listInboxes(ctx, "shared") : Promise.resolve([]),
    shared ? getConnectOptions(ctx, "shared") : Promise.resolve(null),
    isPrivateNetworkBlocked(),
  ])
  return json({
    personal, shared, networkGuard,
    accounts: [...personalItems.map(a => ({ id: a.id, name: a.name, email: a.email, status: a.status, provider: a.provider, lastSyncedAt: a.lastSyncedAt, hasSyncError: Boolean(a.lastError), diagnostics: a.diagnostics, scope: "personal" as const, team: a.team })),
      ...sharedItems.map(a => ({ id: a.id, name: a.name, email: a.email, status: a.status, provider: a.provider, lastSyncedAt: a.lastSyncedAt, hasSyncError: Boolean(a.lastError), diagnostics: a.diagnostics, scope: "shared" as const, team: a.team }))],
    teams: options?.teams ?? [],
  }, { headers: { "Cache-Control": "no-store" } })
})

export const POST = route<{ slug: string }>(async (req, { params }) => {
  const ctx = await requireApiOrg(req, (await params).slug)
  const input = await parseJson(req, actionSchema)
  assertPermission(ctx, permissionFor(input.scope))
  assertWritable(ctx)
  assertNotImpersonating(ctx, "manage mailboxes")
  if (input.action === "connect") {
    if (!(await isPrivateNetworkBlocked())) throw new ApiError(409, "Enable the instance private-network connection guard before connecting a mailbox through this API.", "network_guard_required")
    if (input.imap.port !== 993 || !input.imap.secure || ![465, 587].includes(input.smtp.port) || input.smtp.secure !== (input.smtp.port === 465)) {
      throw new ApiError(400, "Use IMAP 993 SSL/TLS and SMTP 465 SSL/TLS or 587 STARTTLS.", "invalid_tls")
    }
    if (input.scope === "personal" && input.teamId) throw new ApiError(400, "Personal inboxes cannot be assigned to a team.")
    const test = await runConnectionTest(ctx, input.imap, input.smtp)
    if (!test.imap.ok || !test.smtp.ok || !test.token) {
      throw new ApiError(400, !test.imap.ok && !test.smtp.ok ? "IMAP and SMTP connection tests failed. Check the servers, username and password." : !test.imap.ok ? "IMAP connection test failed. Check the incoming server and credentials." : "SMTP connection test failed. Check the outgoing server and credentials.", "mail_connection_failed")
    }
    // A shared mailbox is never silently made available to everyone. Dispatch
    // validates team membership IDs and performs the access transaction.
    const grants: Array<{ kind: "user" | "team"; id: string; level: "manage" | "reply" }> = [{ kind: "user", id: ctx.user.id, level: "manage" }]
    if (input.teamId) grants.push({ kind: "team", id: input.teamId, level: "reply" })
    const { id } = await createInbox(ctx, {
      scope: input.scope, email: input.email, imap: input.imap, smtp: input.smtp,
      folders: test.folders, testToken: test.token,
      settings: { name: input.name, fromName: input.fromName, color: "#1764dc", teamId: input.teamId, syncDays: input.syncDays, aliases: [], autoCc: [], autoBcc: [], saveSentCopy: true, markReadOnServer: false },
      access: input.scope === "shared" ? { mode: "specific", grants } : undefined,
    })
    await auditAction(ctx, "inbox.connected", { type: "account", id }, { email: input.email, scope: input.scope, provider: "imap", access: "specific" })
    await publish({ orgId: ctx.org.id, type: "account.updated", actorId: ctx.user.id, ...(input.scope === "personal" ? { userIds: [ctx.user.id] } : {}), data: { accountId: id } })
    return json({ id, status: "pending" }, 201)
  }
  if (input.action === "pause") {
    const { account, changed } = await setInboxPaused(ctx, input.id, input.scope, input.paused)
    if (changed) {
      await auditAction(ctx, input.paused ? "inbox.paused" : "inbox.resumed", { type: "account", id: account.id }, { email: account.email })
      await publish({ orgId: ctx.org.id, type: "account.updated", actorId: ctx.user.id, ...(input.scope === "personal" ? { userIds: [ctx.user.id] } : {}), data: { accountId: account.id } })
    }
    return json({ paused: input.paused })
  }
  if (input.action === "test") {
    const account = await getManagedAccount(ctx, input.id, input.scope)
    const result = await retestAccount(ctx, account)
    // Return only checks, never raw provider responses or credentials.
    return json({ ok: result.imap.ok && result.smtp.ok, imapOk: result.imap.ok, smtpOk: result.smtp.ok })
  }
  const { account } = await requestInboxSync(ctx, input.id, input.scope)
  await auditAction(ctx, "inbox.sync_requested", { type: "account", id: account.id })
  return json({ ok: true })
})
