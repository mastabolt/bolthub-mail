"use client"

import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api-client"
import { useInbox } from "../inbox-provider"

/** No org-wide fallback when loading or when an access check fails. */
export function useCommentMentionMembers(conversationId: string, isChat: boolean) {
  const { slug, members } = useInbox()
  const candidates = useQuery({
    queryKey: ["mail-mention-candidates", slug, conversationId],
    queryFn: () => api.get<{ ids: string[] }>(`/api/w/${slug}/conversations/${conversationId}/mention-candidates`),
    enabled: !isChat,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 30000,
    retry: false,
  })
  if (isChat) return members
  if (candidates.isError || !candidates.data) return []
  const ids = new Set(candidates.data.ids)
  return members.filter(member => ids.has(member.id))
}
