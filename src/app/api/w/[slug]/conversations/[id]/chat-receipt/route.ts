import { json, parseJson, route } from "@/server/api"
import { assertUuid, inboxContext } from "@/server/conversations/context"
import { receiptSchema, recordChatReceipt } from "@/server/conversations/chat-receipts"

export const POST = route<{ slug: string; id: string }>(async (req, { params }) => {
  const { slug, id } = await params
  const { ctx, scope } = await inboxContext(req, slug, { write: true })
  return json(await recordChatReceipt(ctx, scope, assertUuid(id, "Chat"), await parseJson(req, receiptSchema)))
})
