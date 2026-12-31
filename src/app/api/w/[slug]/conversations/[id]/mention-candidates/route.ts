import { json, route } from "@/server/api"
import { assertUuid, inboxContext } from "@/server/conversations/context"
import { mailMentionCandidates } from "@/server/conversations/comments"

export const GET = route<{ slug: string; id: string }>(async (req, { params }) => {
  const { slug, id } = await params
  const { ctx, scope } = await inboxContext(req, slug)
  return json({ ids: await mailMentionCandidates(ctx, scope, assertUuid(id, "Conversation")) })
})
