import { NextResponse, type NextRequest } from "next/server"
import { and, eq, gt, isNull, sql } from "drizzle-orm"
import { db, schema } from "@/server/db"
import { hmac } from "@/server/crypto"
import { createSession, getCurrentSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session"
import { getAppUrl } from "@/server/env"
import {isManagedId,managedPolicy,sessionHashFromLabel} from "@/server/bolthub-managed"

const allowedOrigins = new Set(["https://bolthub.net", "https://www.bolthub.net"])
function fail(status = 403) {
  return new NextResponse("Unable to sign into BoltHub Mail. Return to BoltHub and try again.", { status, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } })
}
/** The browser sends a one-time ticket in the POST body, never the URL. */
export async function POST(req: NextRequest) {
  if (!allowedOrigins.has(req.headers.get("origin") || "") || (process.env.BOLTHUB_DISPATCH_SSO_SECRET?.trim().length ?? 0) < 32) return fail()
  try {
    const form = await req.formData()
    const ticket = form.get("ticket")
    const conversation = form.get("conversation")
    // Optional destination is an ID only, never a caller-supplied URL. The
    // conversation page/API still enforces normal Mail membership and access.
    if (conversation !== null && (typeof conversation !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(conversation))) return fail(400)
    if (typeof ticket !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) return fail()
    const hash = hmac(ticket, "bolthub-sso")
    const row = await db.query.loginTokens.findFirst({ where: and(eq(schema.loginTokens.tokenHash, hash), isNull(schema.loginTokens.usedAt), gt(schema.loginTokens.expiresAt, new Date())) })
    const link = row?.redirectTo?.match(/^\/w\/bolthub\/inbox#([a-f0-9-]{36})(?::([a-f0-9]{64}))?$/i)
    const subject=link?.[1],sessionHash=link?.[2]
    if (!row || !subject || !row.email.startsWith("bolthub-sso:")) return fail()
    const [match] = await db.select({ user: schema.users }).from(schema.users)
      .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
      .where(and(eq(schema.users.id, subject), sql`lower(${schema.users.email}) = ${row.email.slice("bolthub-sso:".length)}`, eq(schema.users.status, "active"), eq(schema.memberships.status, "active"), eq(schema.organizations.slug, "bolthub")))
      .limit(1)
    if (!match) return fail()
    if(isManagedId(match.user.id)&&(!sessionHash||!(await managedPolicy(match.user.id,sessionHash))?.mail))return fail()
    const existing = await getCurrentSession()
    if (existing && (existing.user.id !== match.user.id || existing.session.impersonatorId)) return new NextResponse("A different Mail account is signed in. Sign out of Mail first, then return to BoltHub.", { status: 409, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" } })
    // Atomically claim the unexpired token. Concurrent requests cannot replay it.
    const [claimed] = await db.update(schema.loginTokens).set({ usedAt: new Date() })
      .where(and(eq(schema.loginTokens.id, row.id), isNull(schema.loginTokens.usedAt), gt(schema.loginTokens.expiresAt, new Date())))
      .returning({ id: schema.loginTokens.id })
    if (!claimed) return fail()
    const response = NextResponse.redirect(new URL(conversation ? "/w/bolthub/all/" + conversation : "/w/bolthub/inbox", getAppUrl()), 303)
    response.headers.set("Cache-Control", "no-store")
    response.headers.set("Referrer-Policy", "no-referrer")
    if (!existing || (isManagedId(match.user.id)&&sessionHashFromLabel(existing.session.deviceLabel)!==sessionHash)) {
      const { token } = await createSession(match.user.id, { userAgent: req.headers.get("user-agent"), bolthubSessionHash: sessionHash })
      response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions())
    }
    return response
  } catch { return fail(500) }
}

