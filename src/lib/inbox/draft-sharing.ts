/** Server-owned sharing metadata on draft messages only. Missing means legacy team sharing. */
export const DRAFT_COLLABORATORS = "x-bolthub-draft-collaborators"
type DraftAccess = { authorId: string | null; isSharedDraft: boolean; headers: Record<string, string> }
export function draftCollaboratorIds(draft: DraftAccess): string[] | null {
  const value = draft.headers[DRAFT_COLLABORATORS]
  return value === undefined ? null : value.split(",").filter(Boolean)
}
export function canAccessDraft(draft: DraftAccess, userId: string, canReply: boolean): boolean {
  if (draft.authorId === userId) return true
  if (!canReply || !draft.isSharedDraft) return false
  const ids = draftCollaboratorIds(draft)
  return ids === null || ids.includes(userId)
}
