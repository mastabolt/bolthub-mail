import { describe, expect, it, vi } from "vitest"
import { skipNativeChatMentionEmail } from "../chat-mention-email-policy"

describe("native Chat mention email policy", () => {
  const mention = { type: "mention", conversationId: "c1" }

  it.each(["true", "1", " TRUE "])("suppresses Chat mentions with %s", async (flag) => {
    const lookup = vi.fn(async () => "chat")
    expect(await skipNativeChatMentionEmail(mention, lookup, flag)).toBe(true)
    expect(lookup).toHaveBeenCalledWith("c1")
  })

  it.each(["", "false", "0", "yes"])("preserves native behavior with %s", async (flag) => {
    const lookup = vi.fn(async () => "chat")
    expect(await skipNativeChatMentionEmail(mention, lookup, flag)).toBe(false)
    expect(lookup).not.toHaveBeenCalled()
  })

  it("preserves email-thread mentions and unrelated notification types", async () => {
    expect(await skipNativeChatMentionEmail(mention, async () => "email", "true")).toBe(false)
    for (const type of ["assigned", "chat", "comment", "reply", "reminder", "task"]) {
      const lookup = vi.fn(async () => "chat")
      expect(await skipNativeChatMentionEmail({ ...mention, type }, lookup, "true")).toBe(false)
      expect(lookup).not.toHaveBeenCalled()
    }
  })

  it("preserves unrelated and unknown conversations", async () => {
    const lookup = vi.fn(async () => undefined)
    expect(await skipNativeChatMentionEmail({ ...mention, conversationId: null }, lookup, "true")).toBe(false)
    expect(lookup).not.toHaveBeenCalled()
    expect(await skipNativeChatMentionEmail(mention, lookup, "true")).toBe(false)
  })

  it("lets lookup failures retry rather than sending an uncontrolled email", async () => {
    await expect(skipNativeChatMentionEmail(mention, async () => { throw new Error("db unavailable") }, "true")).rejects.toThrow("db unavailable")
  })
})
