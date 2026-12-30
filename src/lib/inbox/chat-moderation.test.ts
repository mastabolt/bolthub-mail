import { test, expect } from "vitest"
import { canDeleteChatMessage } from "./chat-moderation"

test("chat moderation is denied by default; owners and centrally authorized admins can delete another message", () => {
  expect(canDeleteChatMessage(true, true, new Set())).toBe(true)
  expect(canDeleteChatMessage(true, false, new Set())).toBe(true)
  expect(canDeleteChatMessage(false, false, new Set())).toBe(false)
  expect(canDeleteChatMessage(false, false, new Set(["conversations.delete"]))).toBe(true)
  expect(canDeleteChatMessage(false, true, new Set(["conversations.delete"]))).toBe(false)
  expect(canDeleteChatMessage(false, true, new Set(["bolthub.managed.proxy"]))).toBe(false)
  expect(canDeleteChatMessage(false, true, new Set(["bolthub.managed.chatModeration"]))).toBe(false)
  expect(canDeleteChatMessage(false, true, new Set(["bolthub.managed.proxy", "bolthub.managed.chatModeration"]))).toBe(true)
})
