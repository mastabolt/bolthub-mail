import { json, parseJson, route } from "@/server/api"
import { assertUuid, inboxContext } from "@/server/conversations/context"
import { discussEmail, discussSchema } from "@/server/conversations/discuss"

export const POST = route<{ slug: string; id: string }>(async (req, { params }) => {
  const { slug, id } = await params
  const { ctx, scope } = await inboxContext(req, slug, { write: true })
  return json(await discussEmail(ctx, scope, assertUuid(id, "Email"), await parseJson(req, discussSchema)), 201)
})
