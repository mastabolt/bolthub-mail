type DiscussionMention = { dispatchUserId: string; name: string; start: number; end: number }
export function renderDiscussionNote(text: string, mentions: DiscussionMention[], memberIds: string[], actorId: string) {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const plain = (value: string) => escape(value).replace(/\r?\n/g, "<br>")
  const mentionIds = new Set<string>()
  let cursor = 0
  let note = ""
  for (const mention of [...mentions].sort((a, b) => a.start - b.start)) {
    if (!memberIds.includes(mention.dispatchUserId) || mention.dispatchUserId === actorId || mention.start < cursor || mention.end > text.length || text.slice(mention.start, mention.end) !== "@" + mention.name) throw new Error("Invalid discussion mention. Select a member of the target chat.")
    note += plain(text.slice(cursor, mention.start)) + '<span data-type="mention" data-id="' + mention.dispatchUserId + '" class="mention">' + plain(text.slice(mention.start, mention.end)) + '</span>'
    cursor = mention.end
    mentionIds.add(mention.dispatchUserId)
  }
  note += plain(text.slice(cursor))
  return { note, ids: [...mentionIds] }
}
