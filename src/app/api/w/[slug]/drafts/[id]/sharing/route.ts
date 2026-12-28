import { z } from "zod"
import { json, parseJson, route } from "@/server/api"
import { assertUuid, inboxContext } from "@/server/conversations/context"
import { draftSharingCandidates, setDraftCollaborators } from "@/server/conversations/messages"

type P = { slug: string; id: string }
export const GET = route<P>(async (req, { params }) => {
  const { slug, id } = await params
  const { ctx, scope } = await inboxContext(req, slug)
  return json({ userIds: await draftSharingCandidates(ctx, scope, assertUuid(id, "Draft")) })
})
export const PUT = route<P>(async (req, { params }) => {
  const { slug, id } = await params
  const { ctx, scope } = await inboxContext(req, slug, { write: true })
  const input = await parseJson(req, z.object({ userIds: z.array(z.uuid()).max(50), version: z.number().int().min(0) }))
  return json(await setDraftCollaborators(ctx, scope, assertUuid(id, "Draft"), input))
})
