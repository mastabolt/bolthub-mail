import { describe, it, expect } from "vitest"
import { canAccessDraft, draftCollaboratorIds, DRAFT_COLLABORATORS } from "../draft-sharing"

describe("draft collaboration", () => {
  const selected = { authorId: "owner", isSharedDraft: true, headers: { [DRAFT_COLLABORATORS]: "invited" } }
  it("permits only selected teammates with current reply access", () => {
    expect(canAccessDraft(selected, "owner", true)).toBe(true)
    expect(canAccessDraft(selected, "invited", true)).toBe(true)
    expect(canAccessDraft(selected, "other", true)).toBe(false)
    expect(canAccessDraft(selected, "invited", false)).toBe(false)
  })
  it("preserves previously shared drafts without broadening private drafts", () => {
    expect(draftCollaboratorIds({...selected, headers:{}})).toBeNull()
    expect(canAccessDraft({...selected, headers:{}}, "other", true)).toBe(true)
    expect(canAccessDraft({...selected, isSharedDraft:false}, "invited", true)).toBe(false)
    expect(canAccessDraft({...selected, headers:{[DRAFT_COLLABORATORS]:""}}, "invited", true)).toBe(false)
  })
})
