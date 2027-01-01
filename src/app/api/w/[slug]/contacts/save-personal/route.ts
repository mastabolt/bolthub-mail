import { z } from "zod"
import { and, eq, isNull } from "drizzle-orm"
import { db, schema } from "@/server/db"
import { ApiError, json, parseJson, requireApiOrg, route } from "@/server/api"
import { assertApiScope } from "@/server/conversations/context"
import { assertWritable } from "@/server/authz"
import { cleanDisplayName, contactDto, findEmailConflict, getContact, isValidEmail, normalizeEmail } from "@/server/contacts"

type P = { slug: string }
const input = z.object({ email: z.string().trim().max(254), name: z.string().trim().max(200).optional(), phone: z.string().trim().max(60).optional() })

/** Explicit personal save; never modifies or promotes shared contacts. */
export const POST = route<P>(async (req, { params }) => {
  const ctx = await requireApiOrg(req, (await params).slug)
  assertApiScope(ctx, "contacts.read")
  assertWritable(ctx)
  const body = await parseJson(req, input)
  const email = normalizeEmail(body.email)
  if (!isValidEmail(email)) throw new ApiError(400, "Enter a valid email address", "validation_error")
  const findExisting = async () => {
    const existing = await findEmailConflict(ctx, email, { isPrivate: true, allowSharedCopy: true })
    if (!existing) return null
    const contact = await getContact(ctx, existing.id)
    return contact?.ownerUserId === ctx.user.id ? contact : null
  }
  const existing = await findExisting()
  if (existing) {
    if (body.phone && existing.phone && body.phone !== existing.phone) throw new ApiError(409, "This contact already has a different phone number. Open Contacts to edit it.", "conflict")
    if (body.phone && !existing.phone) {
      const [updated] = await db.update(schema.contacts).set({ phone: body.phone }).where(and(eq(schema.contacts.id, existing.id), eq(schema.contacts.ownerUserId, ctx.user.id), isNull(schema.contacts.phone))).returning()
      if (!updated) throw new ApiError(409, "Contact changed. Please retry.", "conflict")
      return json({ contact: contactDto(updated, ctx), created: false })
    }
    return json({ contact: contactDto(existing, ctx), created: false })
  }
  const [created] = await db.insert(schema.contacts).values({
    orgId: ctx.org.id,
    ownerUserId: ctx.user.id,
    email,
    name: cleanDisplayName(body.name, email),
    phone: body.phone || null,
  }).onConflictDoNothing().returning()
  if (created) return json({ contact: contactDto(created, ctx), created: true }, 201)
  const concurrent = await findExisting()
  if (concurrent) return json({ contact: contactDto(concurrent, ctx), created: false })
  throw new ApiError(409, "Could not save the contact. Please try again.", "conflict")
})
