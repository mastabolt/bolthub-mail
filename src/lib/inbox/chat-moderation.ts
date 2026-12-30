/** Called only after the message is verified to belong to a chat the caller is a member of. */
export function canDeleteChatMessage(own: boolean, managed: boolean, permissions: ReadonlySet<string>): boolean {
  if (own) return true
  // Managed users must have a fresh central admin policy AND an authenticated proxy request.
  if (managed) return permissions.has("bolthub.managed.chatModeration") && permissions.has("bolthub.managed.proxy")
  return permissions.has("conversations.delete")
}
