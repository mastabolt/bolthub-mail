"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  AtSign,
  ArrowDown,
  ArrowUp,
  GripVertical,
  ListOrdered,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Clock,
  Contact,
  FilePen,
  Hash,
  Inbox,
  Layers,
  PanelLeftClose,
  Plus,
  Send,
  Settings,
  ShieldAlert,
  SquareCheckBig,
  SquarePen,
  Star,
  Trash2,
  TriangleAlert,
  UserCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { UserMenu, WorkspaceSwitcher } from "@/components/app/user-menu"
import { UserAvatar } from "@/components/app/user-avatar"
import { useOrg } from "@/components/app/org-provider"
import { inboxKeys, useChats, useCounts } from "@/hooks/inbox/queries"
import { api } from "@/lib/api-client"
import { moveMailbox, orderMailboxes, readMailboxLayout, type MailboxLayout } from "@/lib/inbox/mailbox-layout"
import { inboxUI } from "@/hooks/inbox/store"
import { usePersistentState } from "@/hooks/inbox/use-persistent-state"
import { memberName } from "@/lib/inbox/format"
import type { Bootstrap, LabelSummary } from "@/lib/inbox/types"
import { cn } from "@/lib/utils"
import { useInbox } from "./inbox-provider"
import { NotificationsButton } from "./notifications-popover"
import { useShortcutHint } from "./shortcut-hint"

const PRIMARY: { box: string; label: string; icon: LucideIcon; count?: "unread" | "total" }[] = [
  { box: "inbox", label: "Inbox", icon: Inbox, count: "unread" },
  { box: "assigned", label: "Assigned to me", icon: UserCheck, count: "unread" },
  { box: "assigned-others", label: "Assigned to others", icon: Users, count: "total" },
  { box: "mentions", label: "Mentions", icon: AtSign, count: "unread" },
  { box: "starred", label: "Starred", icon: Star },
  { box: "snoozed", label: "Snoozed", icon: Clock },
  { box: "drafts", label: "Drafts", icon: FilePen, count: "total" },
  { box: "scheduled", label: "Scheduled", icon: CalendarClock, count: "total" },
  { box: "sent", label: "Sent", icon: Send },
]

const MORE: { box: string; label: string; icon: LucideIcon; count?: "unread" }[] = [
  { box: "unassigned", label: "Unassigned", icon: CircleDashed, count: "unread" },
  { box: "all", label: "All conversations", icon: Layers },
  { box: "closed", label: "Closed", icon: CircleCheck },
  { box: "spam", label: "Spam", icon: ShieldAlert },
  { box: "trash", label: "Trash", icon: Trash2 },
]

function CountBadge({ value, tone = "muted" }: { value?: number; tone?: "muted" | "brand" }) {
  if (!value) return null
  return (
    <span
      className={cn(
        "ml-auto min-w-5 shrink-0 rounded-full px-1.5 text-center font-mono text-[10.5px] leading-5 tabular-nums",
        tone === "brand" ? "bg-brand/15 font-semibold text-foreground dark:bg-brand/20" : "text-muted-foreground"
      )}
    >
      {value > 999 ? "999+" : value}
    </span>
  )
}

function NavItem({
  href,
  active,
  icon: Icon,
  label,
  count,
  tone,
  dot,
  trailing,
  onNavigate,
  title,
}: {
  href: string
  active: boolean
  icon?: LucideIcon
  label: string
  count?: number
  tone?: "muted" | "brand"
  dot?: string
  trailing?: React.ReactNode
  onNavigate?: () => void
  title?: string
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      onClick={onNavigate}
      title={title}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/nav flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground/80 outline-none transition-colors",
        "hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring max-lg:h-10 max-lg:text-sm",
        active && "bg-sidebar-accent font-medium text-sidebar-foreground"
      )}
    >
      {Icon ? (
        <Icon className={cn("size-4 shrink-0 text-muted-foreground group-hover/nav:text-foreground", active && "text-foreground")} />
      ) : dot ? (
        <span className="flex size-4 shrink-0 items-center justify-center">
          <span className="size-2 rounded-full" style={{ backgroundColor: dot }} />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
      <CountBadge value={count} tone={tone} />
    </Link>
  )
}

function Section({
  id,
  title,
  action,
  children,
  forceOpen = false,
}: {
  id: string
  title: string
  action?: React.ReactNode
  forceOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = usePersistentState(`dispatch:sidebar:${id}`, true)
  return (
    <div className="mt-4">
      <div className="group/section flex h-7 items-center gap-1 px-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open || forceOpen}
          className="flex min-w-0 flex-1 items-center gap-1 rounded font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className={cn("size-3 shrink-0 transition-transform", (open || forceOpen) && "rotate-90")} />
          <span className="truncate">{title}</span>
        </button>
        {action}
      </div>
      {(open || forceOpen) && <div className="mt-0.5 flex flex-col gap-px">{children}</div>}
    </div>
  )
}

type LabelNode = LabelSummary & { children: LabelNode[] }

function labelTree(labels: LabelSummary[]): LabelNode[] {
  const visible = labels.filter((l) => l.showInSidebar)
  const nodes = new Map<string, LabelNode>(visible.map((l) => [l.id, { ...l, children: [] }]))
  const roots: LabelNode[] = []
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined
    if (parent) parent.children.push(n)
    else roots.push(n)
  }
  return roots
}

export function Sidebar({ onNavigate, onCollapse }: { onNavigate?: () => void; onCollapse?: () => void }) {
  const { slug, bootstrap, member, meId } = useInbox()
  const [embedded, setEmbedded] = useState<boolean | null>(null)
  const [activeChatIds, setActiveChatIds] = useState<string[] | null>(null)
  useEffect(() => { setEmbedded(window.parent !== window) }, [])
  const { can, org, impersonating } = useOrg()
  const qc = useQueryClient()
  const hint = useShortcutHint()
  const params = useParams<{ box?: string; conversationId?: string }>()
  const current = params.box ? decodeURIComponent(params.box) : ""
  const conversationId = params.conversationId
  const { data: counts = bootstrap.counts } = useCounts(slug, bootstrap.counts)
  const { data: chats = bootstrap.chats } = useChats(slug, bootstrap.chats)
  // Authoritative BoltChat navigation only: intersection, never a grant of access.
  // Standalone Dispatch retains its own list. The trusted parent supplies IDs only.
  useEffect(() => {
    if (!embedded || slug !== "bolthub") return
    setActiveChatIds(null)
    const origin = "https://bolthub.net"
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent || event.data?.type !== "bolthub:mail-chat-visibility") return
      const ids = event.data.ids
      if (ids !== null && (!Array.isArray(ids) || ids.length > 200 || !ids.every((id: unknown) => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))) return
      setActiveChatIds(previous => {
        if (ids === null) return null
        const next = [...new Set<string>(ids)].sort()
        return previous && previous.length === next.length && previous.every((id, i) => id === next[i]) ? previous : next
      })
    }
    window.addEventListener("message", receive)
    window.parent.postMessage({ type: "bolthub:mail-chat-visibility-request" }, origin)
    return () => window.removeEventListener("message", receive)
  }, [embedded, slug, meId])
  useEffect(() => {
    if (embedded && slug === "bolthub" && activeChatIds !== null) void qc.invalidateQueries({ queryKey: inboxKeys.chats(slug) })
  }, [activeChatIds, embedded, qc, slug])
  const chatListReady = embedded !== null && (!embedded || slug !== "bolthub" || activeChatIds !== null)
  const visibleChats = !chatListReady ? [] : embedded && slug === "bolthub"
    ? chats.filter(chat => activeChatIds?.includes(chat.id))
    : chats
  const [showMore, setShowMore] = usePersistentState("dispatch:sidebar:more", false)
  const base = `/w/${slug}`
  const tree = useMemo(() => labelTree(bootstrap.labels), [bootstrap.labels])
  const moreActive = MORE.some((m) => m.box === current)
  const savedLayout = readMailboxLayout(bootstrap.me.preferences, org.id)
  const [draft, setDraft] = useState<MailboxLayout | null>(null)
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)
  const [layoutError, setLayoutError] = useState("")
  const [dragged, setDragged] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const orderedAccounts = orderMailboxes(bootstrap.accounts, (draft ?? savedLayout).accountIds)
  const startReorder = () => {
    setLayoutError("")
    setDraft({ accountIds: orderedAccounts.map((a) => a.id), inboxesFirst: savedLayout.inboxesFirst })
  }
  const move = (sourceId: string, targetId: string) => {
    if (saving) return
    setDraft((current) => current && ({
      ...current, accountIds: moveMailbox(orderMailboxes(bootstrap.accounts, current.accountIds).map((a) => a.id), sourceId, targetId),
    }))
  }
  const saveLayout = async () => {
    if (!draft || saveLock.current) return
    saveLock.current = true
    setSaving(true)
    setLayoutError("")
    try {
      await qc.cancelQueries({ queryKey: inboxKeys.bootstrap(slug) })
      const { layout } = await api.patch<{ layout: MailboxLayout }>(`/api/w/${slug}/mailbox-layout`, {
        accountIds: orderedAccounts.map((a) => a.id),
        inboxesFirst: draft.inboxesFirst,
      })
      qc.setQueryData<Bootstrap>(inboxKeys.bootstrap(slug), (previous) => {
        if (!previous) return previous
        const preferences = previous.me.preferences
        const all = preferences.mailboxLayoutByWorkspace
        const layouts = all && typeof all === "object" && !Array.isArray(all) ? all : {}
        return { ...previous, me: { ...previous.me, preferences: { ...preferences, mailboxLayoutByWorkspace: { ...layouts, [org.id]: layout } } } }
      })
      setDraft(null)
      void qc.invalidateQueries({ queryKey: inboxKeys.bootstrap(slug) })
    } catch (err) {
      setLayoutError(err instanceof Error ? err.message : "Could not save mailbox order. Try again.")
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }
  useEffect(() => {
    setDraft(null)
    setLayoutError("")
    setDragged(null)
    setDropTarget(null)
  }, [org.id, meId])


  const renderLabel = (l: LabelNode, depth: number): React.ReactNode => (
    <div key={l.id}>
      <div style={{ paddingLeft: depth * 12 }}>
        <NavItem
          href={`${base}/label.${l.id}`}
          active={current === `label.${l.id}`}
          label={l.name}
          dot={l.color}
          count={counts[`label.${l.id}`]}
          onNavigate={onNavigate}
          trailing={l.visibility === "private" ? <UserRound className="size-3 text-muted-foreground" aria-label="Private label" /> : null}
        />
      </div>
      {l.children.map((c) => renderLabel(c, depth + 1))}
    </div>
  )

  const inboxSection = bootstrap.accounts.length > 0 ? (
          <Section
            id="inboxes"
            title="Inboxes"
            forceOpen={Boolean(draft)}
            action={<>
              {!impersonating && !draft && <Button variant="ghost" size="icon-sm" className="size-6 max-lg:size-8" aria-label="Rearrange mailboxes" title="Rearrange mailboxes" onClick={startReorder}><ListOrdered className="size-4" /></Button>}
              { (can("inboxes.manage") || can("inboxes.connect_personal")) && (
                <Link
                  href={`${base}/settings/inboxes`}
                  onClick={onNavigate}
                  aria-label="Connect an inbox"
                  className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 outline-none group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring max-lg:opacity-100"
                >
                  <Plus className="size-3.5" />
                </Link>
              )}
            </>}
          >
            {draft ? <>
              <div className="px-2 py-1 text-xs text-muted-foreground">Drag mailboxes or use the arrows to reorder.</div>
              {orderedAccounts.map((a, index) => (
                <div key={a.id} className={cn("flex min-w-0 items-center gap-1 rounded px-1 py-1", dragged === a.id && "opacity-50", dropTarget === a.id && "bg-sidebar-accent ring-1 ring-ring")}
                  onDragOver={(e) => { if (!dragged || saving) return; e.preventDefault(); setDropTarget(a.id); e.dataTransfer.dropEffect = "move" }}
                  onDrop={(e) => { e.preventDefault(); if (dragged && !saving) move(dragged, a.id); setDragged(null); setDropTarget(null) }}>
                  <span draggable={!saving} title={`Drag ${a.name} to reorder`} onDragStart={(e) => { e.dataTransfer.setData("text/plain", a.id); e.dataTransfer.effectAllowed = "move"; setDragged(a.id) }} onDragEnd={() => { setDragged(null); setDropTarget(null) }} className="cursor-grab shrink-0 touch-none p-1 text-muted-foreground"><GripVertical className="size-4" /></span>
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: a.color }} />
                  <span className="min-w-0 flex-1 truncate text-[13px]" title={a.name}>{a.name}</span>
                  <Button variant="ghost" size="icon-sm" className="size-7 max-lg:size-9" disabled={saving || index === 0} aria-label={`Move ${a.name} up`} onClick={() => move(a.id, orderedAccounts[index - 1]!.id)}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon-sm" className="size-7 max-lg:size-9" disabled={saving || index === orderedAccounts.length - 1} aria-label={`Move ${a.name} down`} onClick={() => move(a.id, orderedAccounts[index + 1]!.id)}><ArrowDown /></Button>
                </div>
              ))}
              <label className="flex items-center gap-2 px-2 py-1.5 text-xs"><input type="checkbox" checked={draft.inboxesFirst} disabled={saving} onChange={(e) => setDraft({ ...draft, inboxesFirst: e.target.checked })} />Show Inboxes above folders</label>
              {layoutError && <p role="alert" className="px-2 text-xs text-destructive">{layoutError}</p>}
              <div className="flex gap-1 px-2 py-1"><Button size="sm" className="flex-1" disabled={saving} onClick={() => void saveLayout()}>{saving ? "Saving…" : "Save order"}</Button><Button size="sm" variant="outline" disabled={saving} onClick={() => { setDraft(null); setLayoutError(""); setDragged(null); setDropTarget(null) }}>Cancel</Button></div>
            </> : orderedAccounts.map((a) => (
              <NavItem
                key={a.id}
                href={`${base}/inbox.${a.id}`}
                active={current === `inbox.${a.id}`}
                label={a.name}
                title={`${a.name} · ${a.email}`}
                dot={a.color}
                count={counts[`inbox.${a.id}`]}
                tone="brand"
                onNavigate={onNavigate}
                trailing={
                  a.status === "error" ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <TriangleAlert className="size-3.5 shrink-0 text-destructive" aria-label="Sync error" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-64">{a.lastError || "This inbox has a connection problem."}</TooltipContent>
                    </Tooltip>
                  ) : a.isPersonal ? (
                    <UserRound className="size-3 shrink-0 text-muted-foreground" aria-label="Personal inbox" />
                  ) : null
                }
              />
            ))}
          </Section>
        ) : null

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-12 shrink-0 items-center gap-1 px-2 pt-[env(safe-area-inset-top)]">
        <WorkspaceSwitcher className="min-w-0 flex-1" />
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={onCollapse} aria-label="Collapse sidebar">
                <PanelLeftClose />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Collapse sidebar</TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="flex shrink-0 gap-1.5 px-2 pb-2">
        <Button
          className="h-8 flex-1 justify-start gap-2 max-lg:h-10"
          onClick={() => {
            onNavigate?.()
            inboxUI.openCompose()
          }}
        >
          <SquarePen />
          Compose
          {hint("compose") && <Kbd className="ml-auto bg-primary-foreground/15 text-primary-foreground/80 max-lg:hidden">{hint("compose")}</Kbd>}
        </Button>
      </div>

      <nav aria-label="Mailboxes" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {savedLayout.inboxesFirst && inboxSection}
        <div className="flex flex-col gap-px">
          {PRIMARY.filter((item) => item.box !== "assigned-others" || can("members.manage")).map((item) => (
            <NavItem
              key={item.box}
              href={`${base}/${item.box}`}
              active={current === item.box}
              icon={item.icon}
              label={item.label}
              count={item.count ? counts[item.box] : undefined}
              tone={(item.count === "unread" && item.box !== "mentions") || item.box === "assigned-others" ? "brand" : "muted"}
              onNavigate={onNavigate}
            />
          ))}
          <button
            type="button"
            onClick={() => setShowMore(!showMore)}
            aria-expanded={showMore || moreActive}
            className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-lg:h-10"
          >
            <ChevronRight className={cn("size-4 transition-transform", (showMore || moreActive) && "rotate-90")} />
            {showMore || moreActive ? "Less" : "More"}
          </button>
          {(showMore || moreActive) &&
            MORE.map((item) => (
              <NavItem
                key={item.box}
                href={`${base}/${item.box}`}
                active={current === item.box}
                icon={item.icon}
                label={item.label}
                count={item.count ? counts[item.box] : undefined}
                onNavigate={onNavigate}
              />
            ))}
        </div>

        {!savedLayout.inboxesFirst && inboxSection}

        {tree.length > 0 && (
          <Section id="labels" title="Labels">
            {tree.map((l) => renderLabel(l, 0))}
          </Section>
        )}

        <Section
          id="chats"
          title="Chats"
          action={
            can("chats.create") && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.()
                  inboxUI.set({ newChatOpen: true })
                }}
                aria-label="New chat"
                className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 outline-none group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring max-lg:opacity-100"
              >
                <Plus className="size-3.5" />
              </button>
            )
          }
        >
          {!chatListReady ? <p className="px-2 py-1 text-xs text-muted-foreground">Connecting chats…</p> : visibleChats.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No chats yet.</p>}
          {visibleChats.slice(0, 30).map((chat) => {
            const other = chat.isDirect ? member(chat.memberIds.find((id) => id !== meId)) : undefined
            const name = chat.isDirect ? memberName(other, "Direct message") : chat.name || "Group chat"
            const active = current === "chats" && conversationId === chat.id
            return (
              <Link
                key={chat.id}
                href={`${base}/chats/${chat.id}`}
                prefetch={false}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground/80 outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring max-lg:h-10 max-lg:text-sm",
                  active && "bg-sidebar-accent font-medium text-sidebar-foreground",
                  chat.unread && "font-semibold text-sidebar-foreground"
                )}
              >
                {chat.isDirect ? (
                  <UserAvatar name={other?.name} email={other?.email} src={other?.avatarUrl} size="xs" className="size-4 text-[8px]" />
                ) : (
                  <Hash className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {chat.unread && <span className="size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
              </Link>
            )
          })}
        </Section>
        {slug === "bolthub" && embedded === false && (
          <Section id="bolthub-services" title="BoltHub">
            <a href="https://bolthub.net/bolthub/home" className="group/nav flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground/80 outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <Layers className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">BoltHub Home</span>
            </a>
            {[
              { href: "tasks", label: "BoltHub Tasks", icon: SquareCheckBig },
              { href: "calendar", label: "Calendar", icon: CalendarClock },
              { href: "drive", label: "Drive", icon: Layers },
              { href: "contacts", label: "BoltHub Contacts", icon: Contact },
              { href: "chat", label: "BoltHub Chat", icon: Hash },
            ].map(({ href, label, icon: Icon }) => (
              <a key={href} href={`https://bolthub.net/bolthub/${href}`} className="group/nav flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground/80 outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </a>
            ))}
          </Section>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-0.5 border-t border-sidebar-border px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <UserMenu compact className="mr-auto" />
        <NotificationsButton onNavigate={onNavigate} />
        <Tooltip>
          <TooltipTrigger asChild>
            {slug === "bolthub" ? <Button type="button" variant="ghost" size="icon-sm" className="max-lg:size-10" aria-label="Tasks" onClick={() => { window.dispatchEvent(new Event("bolthub:open-email-tasks")); onNavigate?.() }}><SquareCheckBig /></Button> : <Button variant="ghost" size="icon-sm" asChild className="max-lg:size-10"><Link href={`${base}/tasks`} onClick={onNavigate} aria-label="Tasks"><SquareCheckBig /></Link></Button>}
          </TooltipTrigger>
          <TooltipContent>Tasks</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" asChild className="max-lg:size-10">
              <Link href={`${base}/contacts`} onClick={onNavigate} aria-label="Contacts">
                <Contact />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Contacts</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" asChild className="max-lg:size-10">
              <Link href={`${base}/settings`} onClick={onNavigate} aria-label="Settings">
                <Settings />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}


