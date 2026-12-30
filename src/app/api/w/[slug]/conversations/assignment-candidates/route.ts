import { z } from "zod"
import { json, parseJson, route } from "@/server/api"
import { inboxContext } from "@/server/conversations/context"
import { assignmentCandidates } from "@/server/conversations/assignment-access"

const input = z.object({ ids: z.array(z.uuid()).min(1).max(500) })
export const POST = route<{ slug: string }>(async (req, { params }) => {
  const { ctx, scope } = await inboxContext(req, (await params).slug)
  const { ids } = await parseJson(req, input)
  return json({ ids: await assignmentCandidates(ctx, scope, ids) })
})
