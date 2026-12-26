// Production deployment gate. Runs only against the disposable build database.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

const testUrl = "postgres://postgres@127.0.0.1:55432/bolthub_regression"
async function main() {
  assert.equal(process.env.DATABASE_URL, testUrl, "Refusing to test against any non-fixture database")
  const { db, schema } = await import("../src/server/db")
  const { getBootstrap, listChats } = await import("../src/server/conversations/bootstrap")
  const { loadScope } = await import("../src/server/conversations/scope")
  const { listConversations, getThread } = await import("../src/server/conversations/queries")
  const { managedId } = await import("../src/server/bolthub-managed")
  const { sql } = await import("drizzle-orm")
  const [database] = await db.execute<{ name: string }>(sql`select current_database() as name`)
  assert.equal(database.name, "bolthub_regression")
  const [org, otherOrg] = await db.insert(schema.organizations).values([
    { name: "Fixture", slug: "bolthub" }, { name: "Other fixture", slug: "other-fixture" }
  ]).returning()
  const [user, peer, managed] = await db.insert(schema.users).values([
    { email: "member@example.invalid", name: "Member" },
    { email: "peer@example.invalid", name: "Peer" },
    { id: managedId(randomUUID()), email: "managed@example.invalid", name: "Managed" },
  ]).returning()
  const perms = ["conversations.read", "conversations.reply"]
  const [role] = await db.insert(schema.roles).values({ orgId: org.id, name: "Fixture member", key: "member", permissions: perms }).returning()
  await db.insert(schema.memberships).values([user, peer, managed].map(u => ({ orgId: org.id, userId: u.id, roleId: role.id })))
  const [allowedTeam, deniedTeam] = await db.insert(schema.teams).values([
    { orgId: org.id, name: "Allowed fixture" }, { orgId: org.id, name: "Denied fixture" }
  ]).returning()
  await db.insert(schema.teamMembers).values({ teamId: allowedTeam.id, userId: user.id })
  const [allowed, denied, external] = await db.insert(schema.accounts).values([
    { orgId: org.id, teamId: allowedTeam.id, name: "Allowed", email: "allowed@example.invalid", status: "active" },
    { orgId: org.id, teamId: deniedTeam.id, name: "Denied", email: "denied@example.invalid", status: "active" },
    { orgId: otherOrg.id, name: "External", email: "external@example.invalid", status: "active" },
  ]).returning()
  await db.insert(schema.accountAccess).values({ accountId: allowed.id, teamId: allowedTeam.id, level: "reply" })
  const [mail, hiddenMail, externalMail, chat, privateChat, externalChat, policyDeniedChat] = await db.insert(schema.conversations).values([
    { orgId: org.id, number: 1, accountId: allowed.id, subject: "Allowed mail", messageCount: 1 },
    { orgId: org.id, number: 2, accountId: denied.id, subject: "Denied mail", messageCount: 1 },
    { orgId: otherOrg.id, number: 1, accountId: external.id, subject: "External mail", messageCount: 1 },
    { orgId: org.id, number: 3, kind: "chat", subject: "Allowed chat", chatMemberIds: [user.id, peer.id, managed.id], commentCount: 2 },
    { orgId: org.id, number: 4, kind: "chat", subject: "Private chat", chatMemberIds: [peer.id] },
    { orgId: otherOrg.id, number: 2, kind: "chat", subject: "External chat", chatMemberIds: [user.id, managed.id] },
    { orgId: org.id, number: 5, kind: "chat", subject: "Policy denied chat", chatMemberIds: [managed.id, peer.id] },
  ]).returning()
  await db.insert(schema.messages).values([mail, hiddenMail, externalMail].map(c => ({
    orgId: c.orgId, conversationId: c.id, accountId: c.accountId, direction: "inbound" as const,
    status: "received" as const, fromEmail: "sender@example.invalid", subject: c.subject, textBody: "Fixture only"
  })))
  const [surviving] = await db.insert(schema.comments).values([
    { orgId: org.id, conversationId: chat.id, authorId: peer.id, body: "<p>Surviving preview</p>", createdAt: new Date("2025-01-01T00:00:00Z") },
    { orgId: org.id, conversationId: chat.id, authorId: user.id, body: "<p>Deleted preview</p>", createdAt: new Date("2025-01-02T00:00:00Z"), deletedAt: new Date("2025-01-03T00:00:00Z") }
  ]).returning()
  const ctx = { org, user, permissions: new Set(perms) }
  const scope = await loadScope(ctx)
  assert.deepEqual(scope.accountIds, [allowed.id])
  const check = await getBootstrap(ctx, scope)
  assert.deepEqual(check.accounts.map(a => a.id), [allowed.id])
  assert.equal(check.counts[`inbox.${allowed.id}`], 1)
  assert.deepEqual(check.chats.map(c => c.id), [chat.id])
  assert.equal(check.chats[0].snippet, "Peer: Surviving preview")
  assert.equal(check.chats[0].lastMessageOwn, false)
  assert.equal(check.chats[0].lastActivityAt, surviving.createdAt.toISOString())
  const mailPage = await listConversations(ctx, scope, { box: { kind: "account", id: allowed.id }, filters: {} })
  assert.deepEqual(mailPage.items.map(c => c.id), [mail.id])
  assert.equal((await getThread(ctx, scope, mail.id))?.messages.length, 1)
  assert.deepEqual((await getThread(ctx, scope, chat.id))?.comments.map(c => c.id), [surviving.id])
  for (const c of [hiddenMail, externalMail, privateChat, externalChat, policyDeniedChat]) {
    assert.equal(await getThread(ctx, scope, c.id), null, "Unauthorized thread was exposed")
  }
  console.log("[regression] PASS: real Mail/Chat bootstrap, inbox, thread, counts, deleted previews, team and cross-workspace access")

  // Exercise the actual managed policy consumer without a network request or live credentials.
  process.env.BOLTHUB_DISPATCH_SSO_SECRET = "fixture-only-not-a-real-credential-00000000"
  let authorized = true
  globalThis.fetch = async (input) => {
    assert.equal(String(input), "https://auth.bolthub.net/api/bolthub/internal/dispatch/managed-policy")
    return authorized ? Response.json({ active: true, managed: true, mail: true, chat: true,
      mailboxes: [allowed.email], chatIds: [chat.id], peerIds: [peer.id] }) : new Response(null, { status: 403 })
  }
  const mctx = { org, user: managed, permissions: new Set(perms) }
  const mscope = await loadScope(mctx)
  const managedBootstrap = await getBootstrap(mctx, mscope)
  assert.deepEqual(managedBootstrap.accounts.map(a => a.id), [allowed.id])
  assert.deepEqual(managedBootstrap.chats.map(c => c.id), [chat.id])
  for (const c of [hiddenMail, externalMail, privateChat, externalChat, policyDeniedChat]) {
    assert.equal(await getThread(mctx, mscope, c.id), null)
  }
  authorized = false
  const revoked = await loadScope(mctx)
  assert.deepEqual(revoked.accountIds, [])
  assert.deepEqual(await listChats(mctx), [])
  assert.equal(await getThread(mctx, revoked, mail.id), null)
  assert.equal(await getThread(mctx, revoked, chat.id), null)
  console.log("[regression] PASS: managed permissions, private chats, and fail-closed policy revocation")
  await db.$client.end()
}

main().then(() => process.exit(0)).catch(error => {
  console.error("[regression] FAIL", error)
  process.exit(1)
})
