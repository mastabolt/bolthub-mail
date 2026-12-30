"use client"

import Link from "next/link"
import { memo, useEffect, useState } from "react"
import { CircleCheck, Clock, Flag, Hash, MessageSquare, Paperclip, RotateCcw, Star } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { UserAvatar } from "@/components/app/user-avatar"
import { listTime, memberName, participantName, shortName, untilLabel } from "@/lib/inbox/format"
import type { ConversationListItem } from "@/lib/inbox/types"
import { cn } from "@/lib/utils"
import { inboxUI } from "@/hooks/inbox/store"
import { useNow } from "@/hooks/inbox/use-now"
import { useInbox } from "../inbox-provider"

import { RowTouchGesture, SWIPE_TRIGGER } from "@/lib/inbox/row-touch-gesture"

export type RowProps = {
  item: ConversationListItem
  href: string
  active: boolean
  cursor: boolean
  selected: boolean
  selectionMode: boolean
  onClick: (e: React.MouseEvent, item: ConversationListItem) => void
  onToggleSelect: (item: ConversationListItem, shift: boolean) => void
  onSwipe?: (item: ConversationListItem, direction: "right" | "left") => void
}

function Senders({ item }: { item: ConversationListItem }) {
  const { account } = useInbox()
  const participants = item.sentPreview?.to ?? item.participants
  const names = participants.slice(0, 3).map((p) => (participants.length > 1 ? shortName(p) : participantName(p)))
  if (names.length) {
    const more = participants.length - names.length
    return (
      <>
        {(item.sentPreview || item.lastDirection === "outbound") && <span className="font-normal text-muted-foreground">To: </span>}
        {names.join(", ")}
        {more > 0 && <span className="font-normal text-muted-foreground"> +{more}</span>}
      </>
    )
  }
  if (item.lastFrom) return <>{participantName(item.lastFrom)}</>
  return <>{account(item.accountId)?.name ?? "Draft"}</>
}

export const ConversationRow = memo(function ConversationRow({
  item,
  href,
  active,
  cursor,
  selected,
  selectionMode,
  onClick,
  onToggleSelect,
  onSwipe,
}: RowProps) {
  const { member, label, account, meId } = useInbox()
  const [dx, setDx] = useState(0)
  const [gesture] = useState(() => new RowTouchGesture())
  useEffect(() => () => gesture.reset(), [gesture])

  const isChat = item.kind === "chat"
  const acc = account(item.accountId)
  const now = useNow()
  const snoozed = item.snoozedUntil && new Date(item.snoozedUntil).getTime() > now
  const labels = item.labelIds.map((id) => label(id)).filter(Boolean)
  const assigneeNames = item.assigneeIds.map(id => id === meId ? "Me" : memberName(member(id), "Unavailable member"))
  const lead = item.sentPreview?.to[0] ?? item.participants[0] ?? item.lastFrom
  const sentBy = item.sentPreview?.authorId ? memberName(member(item.sentPreview.authorId), "Unavailable member") : "Not recorded"
  const sentLabel = item.sentPreview?.status === "sent" ? "Sent by" : item.sentPreview?.status === "failed" ? "Failed send by" : "Sending by"

  const directMember = isChat && !item.subject ? member(item.chatMemberIds.find((id) => id !== meId)) : undefined
  const chatTitle = isChat ? (item.subject ? item.subject : memberName(directMember, "Direct message")) : ""

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch") {
      gesture.reset()
      setDx(0)
      return
    }
    if (!e.isPrimary) {
      gesture.cancel()
      setDx(0)
      return
    }
    // Holding an email enters the existing bulk selection mode. In that
    // mode, taps toggle rows and swipes cannot perform an unrelated action.
    if (isChat) return
    gesture.start(e.pointerId, e.clientX, e.clientY,
      selectionMode ? undefined : () => onToggleSelect(item, false),
      !selectionMode && !!onSwipe)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const offset = gesture.move(e.pointerId, e.clientX, e.clientY)
    if (offset !== null) setDx(offset)
  }
  const onPointerEnd = (e: React.PointerEvent) => {
    const direction = gesture.end(e.pointerId)
    setDx(0)
    if (direction) onSwipe?.(item, direction)
  }
  const onPointerCancel = (e: React.PointerEvent) => {
    gesture.cancel(e.pointerId)
    setDx(0)
  }

  const reveal = Math.min(1, Math.abs(dx) / SWIPE_TRIGGER)

  return (
    <div
      role="option"
      aria-selected={active || selected}
      data-cursor={cursor || undefined}
      className="relative overflow-hidden border-b border-border/60"
    >
      {dx !== 0 && (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center px-6 text-sm font-medium text-white",
            dx > 0 ? "justify-start bg-brand" : "justify-end bg-amber-500"
          )}
          style={{ opacity: 0.35 + reveal * 0.65 }}
        >
          {dx > 0 ? (
            <span className="flex items-center gap-2">
              {item.status === "closed" ? <RotateCcw className="size-5" /> : <CircleCheck className="size-5" />}
              {item.status === "closed" ? "Reopen" : "Close"}
            </span>
          ) : (
            <span className="flex items-center gap-2">
              Snooze <Clock className="size-5" />
            </span>
          )}
        </div>
      )}
      <Link
        href={href}
        prefetch={false}
        draggable={false}
        onClickCapture={(e) => {
          if (gesture.consumeClick()) {
            e.preventDefault()
            e.stopPropagation()
          }
        }}
        onKeyDown={() => gesture.reset()}
        onContextMenu={(e) => {
          if (gesture.shouldSuppressContextMenu()) e.preventDefault()
        }}
        onClick={(e) => onClick(e, item)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        className={cn(
          "group/row relative flex touch-pan-y gap-3 bg-card py-2.5 pr-3 pl-4 outline-none transition-[background-color] select-none max-md:py-3",
          dx === 0 && "transition-transform",
          "hover:bg-muted/60 focus-visible:bg-muted/60",
          active && "bg-accent hover:bg-accent",
          selected && "bg-brand-soft/60 hover:bg-brand-soft/80 dark:bg-brand-soft/40",
          cursor && !active && "shadow-[inset_2px_0_0_var(--brand)]"
        )}
      >
        {item.unread && <span className="absolute top-[18px] left-1.5 size-1.5 rounded-full bg-brand" aria-label="Unread" />}
        <div
          className="relative mt-0.5 shrink-0"
          onClick={(e) => {
            if (!selectionMode && !(e.target as HTMLElement).closest("[data-select]")) return
            e.preventDefault()
            e.stopPropagation()
            onToggleSelect(item, e.shiftKey)
          }}
        >
          <div className={cn("transition-opacity", (selectionMode || selected) && "opacity-0", "md:group-hover/row:opacity-0")}>
            {isChat ? (
              directMember ? (
                <UserAvatar name={directMember.name} email={directMember.email} src={directMember.avatarUrl} size="md" />
              ) : (
                <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <Hash className="size-4" />
                </span>
              )
            ) : (
              <UserAvatar name={lead?.name} email={lead?.email ?? acc?.email} size="md" />
            )}
          </div>
          <div
            data-select
            className={cn(
              "absolute inset-0 flex items-center justify-center opacity-0 transition-opacity",
              (selectionMode || selected) && "opacity-100",
              "md:group-hover/row:opacity-100"
            )}
          >
            <Checkbox
              checked={selected}
              aria-label={selected ? "Deselect conversation" : "Select conversation"}
              tabIndex={-1}
              className="size-[18px] bg-card"
            />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", item.unread ? "font-semibold text-foreground" : "font-medium text-foreground/85")}>
              {isChat ? chatTitle : <Senders item={item} />}
              {!isChat && item.messageCount > 1 && <span className="ml-1 font-normal text-muted-foreground">{item.messageCount}</span>}
            </span>
            {acc && !isChat && (
              <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: acc.color }} title={acc.name} aria-hidden />
            )}
            <time className={cn("shrink-0 font-mono text-[11px] tabular-nums", item.unread ? "text-foreground" : "text-muted-foreground")} dateTime={item.sentPreview?.at ?? item.lastActivityAt}>
              {listTime(item.sentPreview?.at ?? item.lastActivityAt)}
            </time>
          </div>

          {!isChat && (
            <div className="mt-0.5 flex items-center gap-1.5">
              {item.priority && <Flag className="size-3 shrink-0 fill-red-500 text-red-500" aria-label="Priority" />}
              {item.hasDraft && <span className="shrink-0 text-[12px] font-medium text-red-600 dark:text-red-400">Draft</span>}
              {item.hasScheduled && <Clock className="size-3 shrink-0 text-info" aria-label="Scheduled" />}
              <span className={cn("min-w-0 truncate text-[13px]", item.unread ? "font-medium text-foreground" : "text-foreground/80")}>
                {item.subject || <span className="text-muted-foreground italic">(no subject)</span>}
              </span>
            </div>
          )}

          <div className="mt-0.5 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{item.sentPreview?.snippet || item.snippet || " "}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
              {snoozed && (
                <span className="flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400" title={`Snoozed until ${untilLabel(item.snoozedUntil)}`}>
                  <Clock className="size-3" />
                  <span className="max-md:hidden">{untilLabel(item.snoozedUntil)}</span>
                </span>
              )}
              {item.starred && <Star className="size-3 fill-amber-400 text-amber-400" aria-label="Starred" />}
              {item.hasAttachments && <span title="View conversation attachments" className="cursor-pointer" onClick={e => { if (!selectionMode && !e.shiftKey && !e.metaKey && !e.ctrlKey) window.dispatchEvent(new CustomEvent("bolthub:reveal-thread-attachments", { detail: item.id })) }}><Paperclip className="size-3" aria-label="View conversation attachments" /></span>}
              {item.commentCount > 0 && !isChat && (
                <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400" title={`${item.commentCount} internal comments`} aria-label={`${item.commentCount} comments`} onClick={() => { if (!selectionMode) inboxUI.openComposer(item.id, "comment") }}>
                  <MessageSquare className="size-4" />
                  {item.commentCount}
                </span>
              )}
            </span>
          </div>

          {item.sentPreview && <div className="mt-1 truncate text-[11px] font-medium text-muted-foreground" title={`${sentLabel} ${sentBy}`}>{sentLabel} {sentBy}</div>}

          {(labels.length > 0 || (!isChat && item.assigneeIds.length > 0)) && (
            <div className="mt-1.5 flex items-center gap-1">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                {labels.slice(0, 3).map((l) => (
                  <span
                    key={l!.id}
                    className="inline-flex max-w-28 shrink-0 items-center gap-1 truncate rounded-full border border-border/80 px-1.5 py-px text-[10.5px] leading-4 text-foreground/80"
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: l!.color }} />
                    <span className="truncate">{l!.name}</span>
                  </span>
                ))}
                {labels.length > 3 && <span className="text-[10.5px] text-muted-foreground">+{labels.length - 3}</span>}
              </div>
              {!isChat && item.assigneeIds.length > 0 && (
                <span className="flex min-w-0 max-w-[65%] shrink-0 items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-300" title={`Assigned to ${assigneeNames.join(", ")}`}>
                  <span className="flex shrink-0 -space-x-1">
                    {item.assigneeIds.slice(0, 2).map(id => {
                      const a = member(id)
                      return <UserAvatar key={id} name={a?.name} email={a?.email} src={a?.avatarUrl} size="xs" className="ring-2 ring-card" />
                    })}
                  </span>
                  <span className="truncate">Assigned to {assigneeNames.join(", ")}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </Link>
    </div>
  )
})
