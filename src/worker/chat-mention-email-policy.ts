/**
 * BoltHub can own Chat mention activity emails while Dispatch continues
 * delivering mail-thread mentions, assignments, and all regular mail.
 * Check at delivery time so already queued/retried jobs respect the switch.
 */
export async function skipNativeChatMentionEmail(
  notification: { type: string; conversationId: string | null },
  getConversationKind: (conversationId: string) => Promise<string | undefined>,
  flag = process.env.DISABLE_CHAT_MENTION_EMAILS,
): Promise<boolean> {
  if (!["true", "1"].includes((flag ?? "").trim().toLowerCase())) return false
  if (notification.type !== "mention" || !notification.conversationId) return false
  return (await getConversationKind(notification.conversationId)) === "chat"
}
