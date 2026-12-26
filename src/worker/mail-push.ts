import { and, eq, sql } from "drizzle-orm"
import { db, schema } from "@/server/db"
import { getAccountAccess } from "@/server/access"
import { decrypt, decryptJson, hashToken } from "@/server/crypto"
import { isManagedId, managedPolicy, managedMembershipValid, sessionHashFromLabel } from "@/server/bolthub-managed"
import { sendMailPush } from "@/server/push-vapid"
import type { PushPreviewKeys } from "@/server/push-preview"

type Device = { endpoint_hash: string; endpoint_enc: string; preview_keys_enc: string | null; session_id: string; user_id: string; device_label: string | null; permissions: string[] }
const uuid = /^[0-9a-f-]{36}$/i
export async function handleMailPush(payload: Record<string, unknown>) {
  const { orgId, conversationId, messageId } = payload
  if (typeof orgId !== "string" || typeof conversationId !== "string" || typeof messageId !== "string" || ![orgId, conversationId, messageId].every(x => uuid.test(x))) return
  const message = await db.query.messages.findFirst({ where: and(eq(schema.messages.id, messageId), eq(schema.messages.orgId, orgId), eq(schema.messages.conversationId, conversationId)), columns: { direction: true, createdAt: true, accountId: true, fromName: true, fromEmail: true, subject: true } })
  if (!message || message.direction !== "inbound" || Date.now() - message.createdAt.getTime() > 10 * 60_000) return
  const conv = await db.query.conversations.findFirst({ where: and(eq(schema.conversations.id, conversationId), eq(schema.conversations.orgId, orgId)) })
  if (!conv || conv.kind !== "email" || !conv.accountId || conv.isSpam || conv.isTrash || conv.mergedIntoId || (conv.snoozedUntil && conv.snoozedUntil > new Date())) return
  const devices = await db.execute<Device>(sql`
    select p.endpoint_hash, p.endpoint_enc, p.preview_keys_enc, s.id as session_id, s.user_id, s.device_label, r.permissions
    from boltmail_push_subscriptions p
    join sessions s on s.id = p.session_id and s.expires_at > now() and s.impersonator_id is null
    join users u on u.id = s.user_id and u.status = 'active'
    join memberships m on m.user_id = u.id and m.org_id = p.org_id and m.status = 'active'
    join roles r on r.id = m.role_id
    join organizations o on o.id = p.org_id and o.suspended_at is null
    where p.org_id = ${orgId}::uuid and p.created_at <= ${message.createdAt.toISOString()}::timestamptz
    and not exists (select 1 from conversation_user_state cs where cs.conversation_id = ${conversationId}::uuid and cs.user_id = u.id and cs.muted)
  `)
  for (const device of devices) {
    try {
      // Session-bound central Better Auth policy must still be valid for managed users.
      if (isManagedId(device.user_id)) {
        const sessionHash = sessionHashFromLabel(device.device_label)
        if (!sessionHash || !(await managedPolicy(device.user_id, sessionHash))?.mail || !(await managedMembershipValid(device.user_id))) continue
      }
      const permissions = new Set(device.permissions)
      if (!permissions.has("conversations.read") && !permissions.has("conversations.reply")) continue
      const access = await getAccountAccess({ org: { id: orgId }, user: { id: device.user_id }, permissions })
      if (!access.has(conv.accountId)) continue
      const endpoint = decrypt(device.endpoint_enc)
      if (hashToken(endpoint) !== device.endpoint_hash) continue
      const keys = message.accountId && access.has(message.accountId) ? decryptJson<PushPreviewKeys>(device.preview_keys_enc) : null
      const clean = (s: string) => Array.from(s.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim()).slice(0, 180).join("")
      const preview = keys ? { keys, sender: clean(message.fromName || message.fromEmail) || "New email", subject: clean(message.subject) || "(No subject)" } : undefined
      const status = await sendMailPush(endpoint, preview)
      if (status === 404 || status === 410) {
        await db.execute(sql`delete from boltmail_push_subscriptions where endpoint_hash = ${device.endpoint_hash} and session_id = ${device.session_id}::uuid`)
      } else if (status < 200 || status >= 300) console.warn("[mail-push] provider rejected alert", { status })
      else console.info("[mail-push] provider accepted alert", { status })
    } catch { console.warn("[mail-push] device delivery failed") }
  }
}
