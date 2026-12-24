/** Per-user, per-workspace display preferences only; never an access grant. */
export type MailboxLayout = {
  accountIds: string[]
  inboxesFirst: boolean
}

export function readMailboxLayout(preferences: Record<string, unknown>, orgId: string): MailboxLayout {
  const all = preferences.mailboxLayoutByWorkspace
  const value = all && typeof all === "object" && !Array.isArray(all)
    ? (all as Record<string, unknown>)[orgId]
    : null
  if (!value || typeof value !== "object" || Array.isArray(value)) return { accountIds: [], inboxesFirst: false }
  const raw = value as Partial<MailboxLayout>
  return {
    accountIds: Array.isArray(raw.accountIds) ? raw.accountIds.filter((id): id is string => typeof id === "string") : [],
    inboxesFirst: raw.inboxesFirst === true,
  }
}

/** Only order the actual authorized account objects. Missing and removed ids
 * are ignored; newly connected accounts appear at the end in default order. */
export function orderMailboxes<T extends { id: string }>(accounts: readonly T[], ids: readonly string[]): T[] {
  const remaining = new Map(accounts.map((account) => [account.id, account]))
  const ordered: T[] = []
  for (const id of ids) {
    const account = remaining.get(id)
    if (account) {
      ordered.push(account)
      remaining.delete(id)
    }
  }
  return [...ordered, ...remaining.values()]
}

export function moveMailbox(ids: readonly string[], sourceId: string, targetId: string): string[] {
  const source = ids.indexOf(sourceId)
  const target = ids.indexOf(targetId)
  if (source < 0 || target < 0 || source === target) return [...ids]
  const next = [...ids]
  next.splice(source, 1)
  next.splice(target, 0, sourceId)
  return next
}
