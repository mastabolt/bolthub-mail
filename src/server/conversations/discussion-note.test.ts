import { describe, expect, it } from "vitest"
import { renderDiscussionNote } from "./discussion-note"

describe("email discussion mentions", () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const member = "22222222-2222-4222-8222-222222222222"
  const mention = { dispatchUserId: member, name: "Team Member", start: 0, end: 12 }
  const text = "@Team Member <please review>"
  it("creates safe mention HTML with the authorized member ID", () => {
    const output = renderDiscussionNote(text, [mention], [actor, member], actor)
    expect(output.ids).toEqual([member])
    expect(output.note).toContain('data-id="' + member + '"')
    expect(output.note).toContain("&lt;please review&gt;")
  })
  it("rejects unauthorized, self, edited and overlapping mentions", () => {
    expect(() => renderDiscussionNote(text, [mention], [actor], actor)).toThrow()
    expect(() => renderDiscussionNote(text, [{ ...mention, dispatchUserId: actor }], [actor, member], actor)).toThrow()
    expect(() => renderDiscussionNote("@Other Name", [mention], [actor, member], actor)).toThrow()
    expect(() => renderDiscussionNote(text, [mention, mention], [actor, member], actor)).toThrow()
  })
  it("preserves ordinary text without creating mentions", () => {
    expect(renderDiscussionNote(text, [], [actor, member], actor)).toEqual({ note: "@Team Member &lt;please review&gt;", ids: [] })
  })
})
