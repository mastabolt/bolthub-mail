import { json, route } from "@/server/api"
import { assertUuid, inboxContext } from "@/server/conversations/context"
import { deleteComment } from "@/server/conversations/comments"

/** Chat-only message moderation; membership and exact message/chat binding are checked server-side. */
export const DELETE = route<{ slug: string; id: string; messageId: string }>(async (req, { params }) => {
  const { slug, id, messageId } = await params
  const { ctx, scope } = await inboxContext(req, slug, { write: true })
  const chatId = assertUuid(id, "Chat")
  const commentId = assertUuid(messageId, "Message")
  await deleteComment(ctx, scope, commentId, chatId)
  return json({ deletedId: commentId })
})
