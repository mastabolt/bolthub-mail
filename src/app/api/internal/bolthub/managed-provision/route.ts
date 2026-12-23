import { z } from "zod"
import { and,eq,sql } from "drizzle-orm"
import { ApiError,json,parseJson,route } from "@/server/api"
import { db,schema } from "@/server/db"
import { safeEqual } from "@/server/crypto"
import { managedId,MANAGED_ROLE,MANAGED_PERMISSIONS,validManagedRole } from "@/server/bolthub-managed"

const inputSchema=z.object({userId:z.string().min(1).max(200),email:z.email().max(254),name:z.string().min(1).max(200),dispatchUserId:z.uuid()})
// Server-only provisioning, existing SSO service credential, production organization only.
// No passwords, API keys, admin permissions or duplicate-email adoption.
export const POST=route(async req=>{
  const secret=process.env.BOLTHUB_DISPATCH_SSO_SECRET?.trim()??""
  if(secret.length<32||!safeEqual(req.headers.get("X-BoltHub-SSO-Secret")||"",secret))throw new ApiError(403,"Invalid integration credential")
  const input=await parseJson(req,inputSchema)
  const id=managedId(input.userId)
  if(id!==input.dispatchUserId)throw new ApiError(403,"Identity mismatch")
  const email=input.email.trim().toLowerCase()
  await db.transaction(async tx=>{
    const [org]=await tx.select().from(schema.organizations).where(eq(schema.organizations.slug,"bolthub")).limit(1)
    if(!org||org.suspendedAt)throw new ApiError(503,"BoltHub workspace unavailable")
    // Lock the identity transaction across retries and concurrent first launches.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"bolthub-managed:"+id}))`)
    const [byEmail]=await tx.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${email}`).limit(1)
    if(byEmail&&byEmail.id!==id)throw new ApiError(409,"Existing Mail account requires an explicit administrative link")
    const [byId]=await tx.select().from(schema.users).where(eq(schema.users.id,id)).limit(1)
    if(byId&&(byId.email.toLowerCase()!==email||byId.isSuperAdmin||byId.status!=="active"))throw new ApiError(409,"Existing Mail identity cannot be adopted")
    await tx.insert(schema.roles).values({orgId:org.id,key:MANAGED_ROLE,name:"BoltHub member",description:"Centrally managed BoltHub access",permissions:MANAGED_PERMISSIONS,isSystem:true,color:"#2563eb"}).onConflictDoNothing()
    const [role]=await tx.select().from(schema.roles).where(and(eq(schema.roles.orgId,org.id),eq(schema.roles.key,MANAGED_ROLE))).limit(1)
    if(!role||!validManagedRole(role))throw new ApiError(409,"Managed role configuration differs")
    const old=await tx.select().from(schema.memberships).where(eq(schema.memberships.userId,id))
    if(byId&&(!old.length||old.some(m=>m.orgId!==org.id||m.roleId!==role.id||m.status!=="active")))throw new ApiError(409,"Existing identity has different access")
    if(!byId){
      await tx.insert(schema.users).values({id,email,name:input.name,isSuperAdmin:false,status:"active"})
      await tx.insert(schema.memberships).values({orgId:org.id,userId:id,roleId:role.id,status:"active",title:"BoltHub member"})
    }
  })
  return json({dispatchUserId:id},{headers:{"Cache-Control":"no-store"}})
})
