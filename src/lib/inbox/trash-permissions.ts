/** Reversible Trash rights do not imply permanent deletion. */
export function canChangeEmailTrash(email: {kind:string;accountId:string|null}, level:"read"|"reply"|"manage", permanentDelete:boolean, softTrash:boolean):boolean {
  return email.kind==="email" && (level==="reply" || level==="manage") && (permanentDelete || (softTrash && !!email.accountId))
}
export function emailListAccess(email:{accountId:string|null},accounts:readonly {id:string;level:"read"|"reply"|"manage"}[],canReply:boolean):"read"|"reply"|"manage" {
  return email.accountId ? accounts.find(a=>a.id===email.accountId)?.level ?? "read" : canReply ? "reply" : "read"
}
