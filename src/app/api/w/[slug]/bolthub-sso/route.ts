import { z } from "zod"
import { ApiError, json, parseJson, requireApiOrg, route } from "@/server/api"
import { db, schema } from "@/server/db"
import { hashToken, hmac, randomToken, safeEqual } from "@/server/crypto"
import { rateLimit } from "@/server/rate-limit"
import { isManagedId,managedPolicy } from "@/server/bolthub-managed"

const schemaInput = z.object({ dispatchUserId: z.string().uuid(), email: z.email().max(254), sessionHash: z.string().regex(/^[a-f0-9]{64}$/).optional() })
/** Private server-to-server exchange. A Dispatch API key alone must never mint a browser session. */
export const POST = route<{ slug: string }>(async (req, { params }) => {
  const secret = process.env.BOLTHUB_DISPATCH_SSO_SECRET?.trim() ?? ""
  if (secret.length < 32) throw new ApiError(503, "BoltHub sign-in is not configured")
  if (!safeEqual(req.headers.get("x-bolthub-sso-secret") || "", secret)) throw new ApiError(403, "Invalid integration credential")
  const { slug } = await params
  if (slug !== "bolthub") throw new ApiError(404, "Workspace not found")
  const ctx = await requireApiOrg(req, slug)
  if (ctx.via !== "api_key" || (isManagedId(ctx.user.id) ? !(await managedPolicy(ctx.user.id))?.mail : ctx.role.permissions.some(p => !ctx.permissions.has(p))))
    throw new ApiError(403, "Full linked user authorization is required")
  const input = await parseJson(req, schemaInput)
  if (ctx.user.id !== input.dispatchUserId || ctx.user.email.trim().toLowerCase() !== input.email.trim().toLowerCase())
    throw new ApiError(403, "Linked identity does not match")
  if(isManagedId(ctx.user.id)&&(!input.sessionHash||!(await managedPolicy(ctx.user.id,input.sessionHash))?.mail))throw new ApiError(403,"A current BoltHub session is required")
  const limit = await rateLimit("bolthub-sso:" + ctx.user.id, 10, 60)
  if (!limit.ok) throw new ApiError(429, "Please try again shortly")
  const ticket = randomToken(32)
  // Separate hash namespace from ordinary magic links. The random code hash is unusable.
  await db.insert(schema.loginTokens).values({
    email: "bolthub-sso:" + ctx.user.email.trim().toLowerCase(), tokenHash: hmac(ticket, "bolthub-sso"),
    codeHash: hashToken(randomToken(32)), redirectTo: "/w/bolthub/inbox#" + ctx.user.id + (isManagedId(ctx.user.id)?":"+input.sessionHash:""),
    expiresAt: new Date(Date.now() + 90_000)
  })
  return json({ ticket }, { headers: { "Cache-Control": "no-store" } })
})
