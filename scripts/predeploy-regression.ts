// Production deployment gate. Runs only against the disposable build database.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

const testUrl = "postgres://postgres@127.0.0.1:55432/bolthub_regression"
async function main() {
  assert.equal(process.env.DATABASE_URL, testUrl, "Refusing to test against any non-fixture database")
  process.env.DISPATCH_PROCESS_ROLE = "web"
  const { db, schema } = await import("../src/server/db")
  const { getBootstrap, listChats } = await import("../src/server/conversations/bootstrap")
  const { loadScope } = await import("../src/server/conversations/scope")
  const { listConversations, getThread } = await import("../src/server/conversations/queries")
  const { managedId } = await import("../src/server/bolthub-managed")
  const { sql } = await import("drizzle-orm")
  const [database] = await db.execute<{ name: string }>(sql`select current_database() as name`)
  assert.equal(database.name, "bolthub_regression")
  const [limits] = await db.execute<{ application_name: string; statement_timeout: string; lock_timeout: string; idle_timeout: string }>(sql`select current_setting('application_name') as application_name, current_setting('statement_timeout') as statement_timeout, current_setting('lock_timeout') as lock_timeout, current_setting('idle_in_transaction_session_timeout') as idle_timeout`)
  assert.equal(limits.application_name, "bolthub-dispatch-web")
  assert.equal(limits.statement_timeout, "1min")
  assert.equal(limits.lock_timeout, "15s")
  assert.equal(limits.idle_timeout, "45s")
  const { createDatabaseProbe } = await import("../src/server/db/health-probe")
  let attempts = 0
  let release!: () => void
  const slow = new Promise<void>(resolve => { release = resolve })
  const probe = createDatabaseProbe(() => { attempts++; return slow }, 20)
  assert.deepEqual(await Promise.all([probe(), probe()]), [false, false])
  assert.equal(await probe(), false)
  assert.equal(attempts, 1, "timed-out probes must not queue more database work")
  release()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(await probe(), true)
  assert.equal(attempts, 2)
  console.log("[regression] PASS: bounded health probe and web database timeout settings")
  const { createBoundedEventQueue } = await import("../src/server/realtime-queue")
  let queuedCount = 0
  let queueFailure = ""
  let releaseQueue!: () => void
  const queueHold = new Promise<void>(resolve => { releaseQueue = resolve })
  const eventQueue = createBoundedEventQueue<number>(async () => {
    queuedCount++
    await queueHold
  }, reason => { queueFailure = reason }, 2)
  eventQueue.push(1)
  await new Promise(resolve => setTimeout(resolve, 0))
  eventQueue.push(2)
  eventQueue.push(3)
  assert.equal(queueFailure, "overflow")
  releaseQueue()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(queuedCount, 1)
  assert.equal(eventQueue.pending(), 0)
  console.log("[regression] PASS: bounded realtime delivery queue")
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
  let permittedChats = [chat.id]
  globalThis.fetch = async (input) => {
    assert.equal(String(input), "https://auth.bolthub.net/api/bolthub/internal/dispatch/managed-policy")
    return authorized ? Response.json({ active: true, managed: true, mail: true, chat: true,
      mailboxes: [allowed.email], chatIds: permittedChats, peerIds: [peer.id] }) : new Response(null, { status: 403 })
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
  // Trash is recoverable and mailbox-scoped. Exercise the actual mutation and
  // refreshed list queries on multiple accounts, with read-only and cross-org controls.
  const { applyConversationPatch } = await import("../src/server/conversations/mutations")
  const { assignmentCandidates } = await import("../src/server/conversations/assignment-access")
  const assignCtx = { ...ctx, permissions: new Set([...perms, "conversations.assign"]) }
  const assignScope = await loadScope(assignCtx)
  assert.deepEqual(await assignmentCandidates(assignCtx, assignScope, [mail.id]), [user.id])
  await assert.rejects(() => applyConversationPatch(assignCtx, assignScope, [mail.id], { addAssigneeIds: [peer.id] }), /already have access/)
  await assert.rejects(() => applyConversationPatch(assignCtx, assignScope, [mail.id], { assigneeIds: [managed.id] }), /already have access/)
  authorized = true
  assert.deepEqual(new Set(await assignmentCandidates(assignCtx, assignScope, [mail.id])), new Set([user.id, managed.id]))
  assert.deepEqual(await assignmentCandidates(assignCtx, assignScope, [mail.id, hiddenMail.id]), [])
  assert.deepEqual((await applyConversationPatch(assignCtx, assignScope, [mail.id], { addAssigneeIds: [managed.id] })).updated, [mail.id])
  authorized = false
  assert.deepEqual(await assignmentCandidates(assignCtx, assignScope, [mail.id]), [user.id])
  assert.deepEqual((await applyConversationPatch(assignCtx, assignScope, [mail.id], { removeAssigneeIds: [managed.id] })).updated, [mail.id])
  console.log("[regression] PASS: verified mailbox assignment candidates, denied unshared and revoked users, allowed authorized assignment, and removal after revocation")
  const [second, third, readOnly] = await db.insert(schema.accounts).values([
    { orgId: org.id, name: "Fixture second", email: "second@example.invalid", status: "active" },
    { orgId: org.id, name: "Fixture third", email: "third@example.invalid", status: "active" },
    { orgId: org.id, name: "Fixture read-only", email: "readonly@example.invalid", status: "active" },
  ]).returning()
  await db.insert(schema.accountAccess).values([
    { accountId: second.id, userId: user.id, level: "reply" },
    { accountId: third.id, userId: user.id, level: "manage" },
    { accountId: readOnly.id, userId: user.id, level: "read" },
  ])
  const [secondMail, thirdMail, readOnlyMail] = await db.insert(schema.conversations).values([
    { orgId: org.id, number: 6, accountId: second.id, subject: "Second fixture email", messageCount: 1 },
    { orgId: org.id, number: 7, accountId: third.id, subject: "Third fixture email", messageCount: 1 },
    { orgId: org.id, number: 8, accountId: readOnly.id, subject: "Read-only fixture email", messageCount: 1 },
  ]).returning()
  await db.insert(schema.messages).values([secondMail, thirdMail, readOnlyMail].map(c => ({
    orgId: c.orgId, conversationId: c.id, accountId: c.accountId, direction: "inbound" as const,
    status: "received" as const, fromEmail: "sender@example.invalid", subject: c.subject, textBody: "Fixture only"
  })))
  const trashCtx = { org, user, permissions: new Set([...perms, "conversations.delete"]) }
  const trashScope = await loadScope(trashCtx)
  const allowedMail = [mail, secondMail, thirdMail]
  const single = await applyConversationPatch(trashCtx, trashScope, [mail.id], { trash: true })
  assert.deepEqual(single.updated, [mail.id])
  const bulk = await applyConversationPatch(trashCtx, trashScope,
    [secondMail.id, thirdMail.id, readOnlyMail.id, hiddenMail.id, externalMail.id, chat.id], { trash: true })
  assert.deepEqual(new Set(bulk.updated), new Set([secondMail.id, thirdMail.id]))
  assert(bulk.skipped.includes(readOnlyMail.id) && bulk.skipped.includes(chat.id))
  const fresh = await loadScope(trashCtx)
  for (const c of allowedMail) {
    const inbox = await listConversations(trashCtx, fresh, { box: { kind: "account", id: c.accountId! }, filters: {} })
    assert(!inbox.items.some(item => item.id === c.id), "Trashed mail still in mailbox")
    const thread = await getThread(trashCtx, fresh, c.id)
    assert.equal(thread?.conversation.isTrash, true)
    assert.equal(thread?.messages.length, 1, "Trash destroyed the original message")
  }
  const trash = await listConversations(trashCtx, fresh, { box: { kind: "static", id: "trash" }, filters: {} })
  assert.deepEqual(new Set(trash.items.map(c => c.id)), new Set(allowedMail.map(c => c.id)))
  assert.equal((await getThread(trashCtx, fresh, readOnlyMail.id))?.conversation.isTrash, false)
  assert.equal((await getThread(trashCtx, fresh, chat.id))?.conversation.isTrash, false)
  await assert.rejects(applyConversationPatch(ctx, await loadScope(ctx), [mail.id], { trash: false }), /permission/i)
  await applyConversationPatch(trashCtx, fresh, allowedMail.map(c => c.id), { trash: false })
  for (const c of allowedMail) {
    const inbox = await listConversations(trashCtx, await loadScope(trashCtx), { box: { kind: "account", id: c.accountId! }, filters: {} })
    assert(inbox.items.some(item => item.id === c.id), "Restored mail missing from original mailbox")
  }
  console.log("[regression] PASS: single and bulk Trash moves across three mailboxes, persistence, restore, and permission boundaries")
  // A managed employee and a workspace administrator must be able to traverse
  // more than two full pages of a shared mailbox, even with tied timestamps.
  const paginationRows = await db.insert(schema.conversations).values(
    Array.from({ length: 125 }, (_, i) => ({
      orgId: org.id, number: 1000 + i, accountId: allowed.id, subject: "Older fixture " + i,
      messageCount: 1, lastActivityAt: new Date(Date.UTC(2024, 0, 1, 0, 0, Math.floor(i / 5))),
    }))
  ).returning()
  const idsExpected = new Set([mail.id, ...paginationRows.map(c => c.id)])
  const adminCtx = { org, user: peer, permissions: new Set([...perms, "inboxes.manage"]) }
  authorized = true
  for (const viewer of [adminCtx, mctx]) {
    for (const sort of ["newest", "oldest"] as const) {
      let cursor: string | null = null
      const seen = new Set<string>()
      let pages = 0
      do {
        // Recompute access per page, just as the HTTP route does.
        const currentScope = await loadScope(viewer)
        assert(currentScope.accountIds.includes(allowed.id))
        const page = await listConversations(viewer, currentScope, {
          box: { kind: "account", id: allowed.id }, filters: { status: "open", sort }, cursor,
        })
        assert(page.items.length > 0)
        for (const item of page.items) {
          assert(idsExpected.has(item.id), "Pagination exposed an unexpected mailbox row")
          assert(!seen.has(item.id), "Pagination duplicated an email")
          seen.add(item.id)
        }
        assert(page.nextCursor === null || page.nextCursor !== cursor, "Pagination cursor did not advance")
        cursor = page.nextCursor
        assert(++pages <= 4, "Pagination failed to terminate")
      } while (cursor)
      assert.equal(pages, 3)
      assert.deepEqual(seen, idsExpected, "Pagination omitted authorized older email")
    }
  }
  const first = await listConversations(mctx, await loadScope(mctx), {
    box: { kind: "account", id: allowed.id }, filters: {}, limit: 50,
  })
  assert(first.nextCursor)
  authorized = false
  const afterRevocation = await listConversations(mctx, await loadScope(mctx), {
    box: { kind: "account", id: allowed.id }, filters: {}, cursor: first.nextCursor,
  })
  assert.deepEqual(afterRevocation.items, [], "A pagination cursor must not preserve revoked access")
  console.log("[regression] PASS: 126 emails across three pages, employee and administrator, both sort directions, tied timestamps and revoked access")
  const [empty, ownOnly, deletedOnly, incoming] = await db.insert(schema.conversations).values(
    ["Empty", "Own only", "Deleted only", "Incoming"].map((subject, i) => ({
      orgId: org.id, number: 2000 + i, kind: "chat" as const, subject,
      chatMemberIds: [managed.id, peer.id], commentCount: i ? 1 : 0,
    }))
  ).returning()
  await db.insert(schema.comments).values([
    { orgId: org.id, conversationId: ownOnly.id, authorId: managed.id, body: "Own message" },
    { orgId: org.id, conversationId: deletedOnly.id, authorId: peer.id, body: "Deleted", deletedAt: new Date() },
    { orgId: org.id, conversationId: incoming.id, authorId: peer.id, body: "Incoming", createdAt: new Date("2025-01-01") },
  ])
  authorized = true
  permittedChats = [empty.id, ownOnly.id, deletedOnly.id, incoming.id]
  const chatScope = await loadScope(mctx)
  const chatBootstrap = await getBootstrap(mctx, chatScope)
  assert.deepEqual(chatBootstrap.chats.filter(c => c.unread).map(c => c.id), [incoming.id])
  assert.equal(chatBootstrap.counts.chats, 1)
  await db.insert(schema.conversationUserState).values({ conversationId: incoming.id, userId: managed.id, lastReadAt: new Date("2025-01-02") })
  const afterRead = await getBootstrap(mctx, await loadScope(mctx))
  assert.equal(afterRead.counts.chats, 0)
  assert(afterRead.chats.every(c => !c.unread))
  await db.insert(schema.comments).values({ orgId: org.id, conversationId: incoming.id, authorId: peer.id, body: "New incoming", createdAt: new Date("2025-01-03") })
  assert.equal((await getBootstrap(mctx, await loadScope(mctx))).counts.chats, 1)
  console.log("[regression] PASS: no unread badge for empty, own-only or deleted-only chats; incoming, read receipt and new message behavior")
  const { recordChatReceipt } = await import("../src/server/conversations/chat-receipts")
  const currentChats = await listChats(mctx)
  const firstUnread = currentChats.find(c => c.id === incoming.id)!.firstUnreadId!
  const [later] = await db.insert(schema.comments).values({ orgId: org.id, conversationId: incoming.id, authorId: peer.id, body: "Later unseen", createdAt: new Date("2025-01-04") }).returning()
  const readScope = await loadScope(mctx)
  assert.equal((await recordChatReceipt(mctx, readScope, incoming.id, {mode:"read",messageId:firstUnread})).unreadCount, 1)
  assert.equal((await recordChatReceipt(mctx, readScope, incoming.id, {mode:"read",messageId:later.id})).unreadCount, 0)
  assert.equal((await recordChatReceipt(mctx, readScope, incoming.id, {mode:"read",messageId:firstUnread})).unreadCount, 0)
  assert.equal((await recordChatReceipt(mctx, readScope, incoming.id, {mode:"unread"})).unreadCount, 1)
  await assert.rejects(() => recordChatReceipt(mctx, readScope, ownOnly.id, {mode:"read",messageId:later.id}), /No matching chat message/)
  assert.equal((await recordChatReceipt(mctx, readScope, incoming.id, {mode:"read",messageId:later.id})).unreadCount, 0)
  console.log("[regression] PASS: bounded monotonic receipts, later unread, manual unread, cross-chat rejection")

  // Discussion uses the existing comment store, with no mailbox grants or external sends.
  const { discussEmail, discussionReply, mirrorDiscussionReply } = await import("../src/server/conversations/discuss")
  const { eq } = await import("drizzle-orm")
  const [discussionChat] = await db.insert(schema.conversations).values({ orgId: org.id, number: 3000, kind: "chat", subject: "Discussion fixture", chatMemberIds: [user.id, peer.id] }).returning()
  const request = { chatId: discussionChat.id, requestId: randomUUID(), note: "@Peer Please review <this>", syncReplies: true, mentions: [{ dispatchUserId: peer.id, name: "Peer", start: 0, end: 5 }] }
  await assert.rejects(() => discussEmail(ctx, scope, mail.id, request), /Everyone/)
  await db.insert(schema.accountAccess).values({ accountId: allowed.id, userId: peer.id, level: "read" })
  const shared = await discussEmail(ctx, scope, mail.id, request)
  assert.equal(shared.created, true)
  const duplicate = await discussEmail(ctx, scope, mail.id, request)
  assert.equal(duplicate.created, false)
  assert.equal(duplicate.chatCommentId, shared.chatCommentId)
  assert.equal(duplicate.emailCommentId, shared.emailCommentId)
  assert.deepEqual(shared.mentionIds, [peer.id])
  assert.deepEqual(duplicate.mentionIds, [peer.id])
  for (const commentId of [shared.chatCommentId, shared.emailCommentId]) {
    const comment = await db.query.comments.findFirst({ where: eq(schema.comments.id, commentId) })
    assert.deepEqual(comment?.mentions, [peer.id])
    assert(comment?.body.includes('data-id="' + peer.id + '"'))
  }
  await assert.rejects(() => discussEmail(ctx, scope, mail.id, { ...request, requestId: randomUUID(), mentions: [{ ...request.mentions[0], dispatchUserId: randomUUID() }] }), /Invalid discussion mention/)
  const peerCtx = { org, user: peer, permissions: new Set(perms) }
  const peerScope = await loadScope(peerCtx)
  assert.equal(await discussionReply(peerCtx, peerScope, discussionChat, null, "Ordinary chat"), null)
  const [chatReply] = await db.insert(schema.comments).values({ orgId: org.id, conversationId: discussionChat.id, authorId: peer.id, body: "Linked reply", parentId: shared.chatCommentId }).returning()
  const mirror = await discussionReply(peerCtx, peerScope, discussionChat, shared.chatCommentId, "Linked reply")
  assert(mirror)
  const mirroredId = await db.transaction(tx => mirrorDiscussionReply(tx, peerCtx, discussionChat, chatReply.id, mirror))
  const mirrored = await db.query.comments.findFirst({ where: eq(schema.comments.id, mirroredId) })
  assert.equal(mirrored?.conversationId, mail.id)
  assert.equal(mirrored?.parentId, shared.emailCommentId)
  assert.equal((await getThread(ctx, scope, mail.id))?.messages.length, 1)
  const noSync = await discussEmail(ctx, scope, mail.id, { ...request, requestId: randomUUID(), syncReplies: false })
  assert.equal(await discussionReply(peerCtx, peerScope, discussionChat, noSync.chatCommentId, "Not mirrored"), null)
  await db.delete(schema.accountAccess).where(eq(schema.accountAccess.userId, peer.id))
  const revokedScope = await loadScope(peerCtx)
  await assert.rejects(() => discussionReply(peerCtx, revokedScope, discussionChat, shared.chatCommentId, "Revoked"), /Everyone|access/)
  console.log("[regression] PASS: atomic email discussion, unauthorized recipient rejection, idempotent share, explicit replies, disabled sync, original email preserved")
  // Targeted draft invitations: check real PostgreSQL queries and mutations.
  const { draftSchema, saveDraft, getDraft, setDraftCollaborators, draftSharingCandidates, discardDraft, getDraftStatus, sendSchema, sendMessage } = await import("../src/server/conversations/messages")
  const { listNotifications } = await import("../src/server/conversations/feed")
  await db.insert(schema.accountAccess).values({ accountId: allowed.id, userId: peer.id, level: "reply" })
  const collaboratorScope = await loadScope(peerCtx)
  const ownerScope = await loadScope(ctx)
  const draftInput = draftSchema.parse({ conversationId: mail.id, mode: "reply", accountId: allowed.id, fromEmail: allowed.email, to: [{email:"sender@example.invalid"}], subject: "Reply fixture", html: "<p>Owner text</p>" })
  const draft = await saveDraft(ctx, ownerScope, null, draftInput)
  assert.equal(draft.isShared, false)
  assert((await draftSharingCandidates(ctx, ownerScope, draft.id)).includes(peer.id))
  await assert.rejects(getDraft(peerCtx, collaboratorScope, draft.id), /belongs/)
  await assert.rejects(setDraftCollaborators(ctx, ownerScope, draft.id, {userIds:[randomUUID()],version:draft.version}), /reply access/)
  const invited = await setDraftCollaborators(ctx, ownerScope, draft.id, {userIds:[peer.id],version:draft.version})
  assert.deepEqual(invited.collaboratorIds,[peer.id])
  assert.equal((await getDraft(peerCtx, collaboratorScope, draft.id)).html, draft.html)
  const otherManagedScope = await loadScope(mctx)
  await assert.rejects(getDraft(mctx, otherManagedScope, draft.id), /belongs/)
  assert(!(await getThread(mctx, otherManagedScope, mail.id))?.drafts.some(d=>d.id===draft.id))
  const alerts = await listNotifications(peerCtx, {unreadOnly:true})
  assert.equal(alerts.items.filter(n=>n.type==="draft_shared" && n.data.draftId===draft.id).length,1)
  await assert.rejects(setDraftCollaborators(peerCtx, collaboratorScope, draft.id, {userIds:[],version:invited.version}), /owner/)
  await assert.rejects(discardDraft(peerCtx, collaboratorScope, draft.id), /owner/)
  const edited = await saveDraft(peerCtx, collaboratorScope, draft.id, {...draftInput,html:"<p>Peer edit</p>",version:invited.version})
  await assert.rejects(saveDraft(ctx, ownerScope, draft.id, {...draftInput,html:"<p>Stale edit</p>",version:invited.version}), /changed/)
  assert.equal((await getDraft(ctx,ownerScope,draft.id)).html, edited.html)
  await setDraftCollaborators(ctx,ownerScope,draft.id,{userIds:[],version:edited.version})
  await assert.rejects(getDraft(peerCtx,collaboratorScope,draft.id),/belongs/)
  assert(!(await listNotifications(peerCtx, {unreadOnly:true})).items.some(n=>n.type==="draft_shared" && n.data.draftId===draft.id))
  assert.equal((await getThread(ctx, ownerScope, mail.id))?.messages.length,1,"Sharing must not modify the original email")
  console.log("[regression] PASS: draft invitations, exact notification, uninvited denial, owner-only permissions, stale edits, revocation and original email preserved")
  // Send only in the disposable build database, scheduled in the future so
  // no SMTP worker can deliver anything. Then simulate confirmed delivery.
  const reInvited = await setDraftCollaborators(ctx, ownerScope, draft.id, {userIds:[peer.id],version:(await getDraft(ctx,ownerScope,draft.id)).version})
  assert.deepEqual(await getDraftStatus(peerCtx,collaboratorScope,draft.id),{status:"draft"})
  const sendInput = sendSchema.parse({...draftInput,draftId:draft.id,version:reInvited.version,html:"<p>Peer final reply</p>",sendAt:new Date(Date.now()+3600000).toISOString()})
  const sent = await sendMessage(peerCtx,collaboratorScope,sendInput)
  assert.equal(sent.message.id,draft.id)
  assert.equal(sent.message.status,"scheduled")
  const finalized = (error: unknown) => (error as {code?: string}).code === "draft_finalized"
  await assert.rejects(getDraftStatus(ctx,ownerScope,draft.id),finalized)
  await assert.rejects(saveDraft(ctx,ownerScope,draft.id,{...draftInput,version:reInvited.version}),finalized)
  await assert.rejects(sendMessage(ctx,ownerScope,sendInput),finalized)
  const sentAt = new Date()
  await db.update(schema.messages).set({status:"sent",sentAt}).where(eq(schema.messages.id,draft.id))
  await assert.rejects(getDraftStatus(ctx,ownerScope,draft.id),finalized)
  const sentBox = {box:{kind:"static" as const,id:"sent" as const},filters:{}}
  const visibleSent = await listConversations(ctx,ownerScope,sentBox)
  const sentRow = visibleSent.items.find(i=>i.id===mail.id)
  assert.equal(sentRow?.sentPreview?.authorId,peer.id,"Owner sees teammate's sent message with correct author")
  assert.equal(sentRow?.sentPreview?.status,"sent")
  assert.equal(sentRow?.sentPreview?.to[0]?.email,"sender@example.invalid")
  assert((await listConversations(peerCtx,collaboratorScope,sentBox)).items.some(i=>i.id===mail.id))
  assert(!(await listConversations(peerCtx,revokedScope,sentBox)).items.some(i=>i.id===mail.id),"Revoked mailbox access must hide sent messages")
  await assert.rejects(getDraftStatus(peerCtx,revokedScope,draft.id),/not found/i)
  await db.insert(schema.messages).values({orgId:org.id,conversationId:hiddenMail.id,accountId:denied.id,direction:"outbound",status:"sent",authorId:peer.id,fromEmail:denied.email,subject:"Hidden sent fixture",sentAt})
  assert(!(await listConversations(ctx,ownerScope,sentBox)).items.some(i=>i.id===hiddenMail.id),"Unauthorized sent mail stays hidden")
  assert.equal((await getThread(ctx,ownerScope,mail.id))?.messages.filter(m=>m.id===draft.id).length,1,"Only one outgoing message exists")
  console.log("[regression] PASS: draft finalized status; stale edit and duplicate send denied; sent mailbox access and teammate attribution")
  await db.$client.end()
}

main().then(() => process.exit(0)).catch(error => {
  console.error("[regression] FAIL", error)
  process.exit(1)
})
