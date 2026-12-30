import "server-only"
import crypto from "node:crypto"
import { and, eq } from "drizzle-orm"
import { db, schema } from "@/server/db"

export const MANAGED_ROLE = "bolthub-managed"
export const MANAGED_PERMISSIONS = ["conversations.read","conversations.reply","conversations.assign","conversations.export","chats.create","contacts.read"]
export const MANAGED_SESSION_PREFIX = "BoltHub SSO • "
export function sessionHashFromLabel(label:string|null|undefined) {
  return label?.startsWith(MANAGED_SESSION_PREFIX)?label.slice(MANAGED_SESSION_PREFIX.length).match(/^[a-f0-9]{64}(?= • )/)?.[0]:undefined
}
export const MANAGED_PROXY = "bolthub.managed.proxy"
export const CHAT_PREFIX = "bolthub.managed.chat:"
export const CHAT_MODERATION = "bolthub.managed.chatModeration"
export function managedId(userId:string) {
  const h=crypto.createHash("sha256").update("bolthub-dispatch-managed-v1:"+userId).digest("hex")
  return "b017b001-"+h.slice(0,4)+"-5"+h.slice(4,7)+"-8"+h.slice(7,10)+"-"+h.slice(10,22)
}
export function isManagedId(id:string) { return /^b017b001-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(id) }
export function validManagedRole(role:{key:string|null;permissions:string[]}) {
  return role.key===MANAGED_ROLE && role.permissions.length===MANAGED_PERMISSIONS.length && MANAGED_PERMISSIONS.every(p=>role.permissions.includes(p))
}
type Policy = {active:true; managed:true; mail:boolean;chat:boolean; chatModeration?:boolean; mailboxes:string[]; chatIds:string[];peerIds:string[] }
export function parseManagedPolicy(value:unknown):Policy|null {
  if (!value || typeof value!=="object") return null
  const p=value as Partial<Policy>
  if(p.active!==true||p.managed!==true||typeof p.mail!=="boolean"||typeof p.chat!=="boolean"||
    ![p.mailboxes,p.chatIds,p.peerIds].every(a=>Array.isArray(a)&&a.every(x=>typeof x==="string"))) return null
  return p as Policy
}
// Central policy is authoritative even for already-issued Mail browser cookies.
// Do not cache across HTTP requests or fall back to stale authorization.
export async function managedPolicy(id:string,sessionHash?:string):Promise<Policy|null>{
  if(!isManagedId(id)) return null
  const secret=process.env.BOLTHUB_DISPATCH_SSO_SECRET?.trim()??""
  if(secret.length<32) return null
  try{
    const response=await fetch("https://auth.bolthub.net/api/bolthub/internal/dispatch/managed-policy",{
      method:"POST", headers:{"Content-Type":"application/json","X-BoltHub-SSO-Secret":secret},
      body:JSON.stringify({dispatchUserId:id, ...(sessionHash?{sessionHash}:{})}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)
    })
    return response.ok?parseManagedPolicy(await response.json()):null
  }catch{return null}
}
export async function managedMembershipValid(id:string) {
  const [row]=await db.select({role:schema.roles,membership:schema.memberships,org:schema.organizations})
    .from(schema.memberships).innerJoin(schema.roles,eq(schema.roles.id,schema.memberships.roleId))
    .innerJoin(schema.organizations,eq(schema.organizations.id,schema.memberships.orgId))
    .where(and(eq(schema.memberships.userId,id),eq(schema.organizations.slug,"bolthub"))).limit(1)
  return !!row && row.membership.status==="active" && validManagedRole(row.role) && !row.org.suspendedAt
}
