"use client"

import { Suspense, useEffect } from "react"
import dynamic from "next/dynamic"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { PanelLeft } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { inboxUI, useInboxUI } from "@/hooks/inbox/store"
import { useHotkeys } from "@/hooks/inbox/use-hotkeys"
import { usePersistentState } from "@/hooks/inbox/use-persistent-state"
import { useRealtime } from "@/hooks/inbox/use-realtime"
import { api, ApiClientError } from "@/lib/api-client"
import { toast } from "sonner"
import type { DraftInfo } from "@/lib/inbox/types"
import { parseAddresses } from "@/lib/inbox/format"
import { keysFor, type ShortcutAction } from "@/lib/inbox/shortcuts"
import type { Bootstrap } from "@/lib/inbox/types"
import { InboxProvider, useInbox } from "./inbox-provider"
import { ResizeHandle } from "./resize-handle"
import { Sidebar } from "./sidebar"
import { buildDriveShareCompose } from "@/lib/inbox/drive-share-compose"
import { BoltHubMailTabs } from "./bolthub-mail-tabs"

const CommandPalette = dynamic(() => import("./command-palette").then((m) => m.CommandPalette), { ssr: false })
const ComposeDialog = dynamic(() => import("./compose-dialog").then((m) => m.ComposeDialog), { ssr: false })
const ShortcutsDialog = dynamic(() => import("./shortcuts-dialog").then((m) => m.ShortcutsDialog), { ssr: false })
const NewChatDialog = dynamic(() => import("./new-chat-dialog").then((m) => m.NewChatDialog), { ssr: false })

const SIDEBAR = { min: 200, max: 360, default: 240 }

/**
 * The mail app chrome: sidebar (resizable & collapsible on desktop, a sheet
 * below `lg`), realtime connection, global shortcuts and app-wide dialogs.
 * Area pages (list + conversation) render as children.
 */
export function MailShell({ slug, bootstrap, children }: { slug: string; bootstrap: Bootstrap; children: React.ReactNode }) {
  return (
    <InboxProvider slug={slug} initialBootstrap={bootstrap}>
      <ShellInner>{children}</ShellInner>
    </InboxProvider>
  )
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const { slug, meId, bootstrap, shortcutsEnabled, shortcutScheme } = useInbox()
  const router = useRouter()
  const [width, setWidth] = usePersistentState("dispatch:sidebar:width", SIDEBAR.default)
  const [collapsed, setCollapsed] = usePersistentState("dispatch:sidebar:collapsed", false)
  const mobileOpen = useInboxUI((s) => s.mobileNavOpen)
  const composeOpen = useInboxUI((s) => s.compose.open)
  const paletteOpen = useInboxUI((s) => s.paletteOpen)
  const shortcutsOpen = useInboxUI((s) => s.shortcutsOpen)
  const newChatOpen = useInboxUI((s) => s.newChatOpen)

  const prefs = bootstrap.me.preferences as { notifications?: { desktop?: boolean; mentions?: boolean; assignments?: boolean } }
  useRealtime(slug, {
    meId,
    notificationPrefs: prefs.notifications,
    onOpenConversation: (id, draftId) => router.push(draftId ? `/w/${slug}/drafts/${id}?draft=${encodeURIComponent(draftId)}` : `/w/${slug}/inbox/${id}`),
  })

  // Only the authenticated BoltHub workspace can notify the trusted parent.
  // Links to other BoltHub services navigate the existing outer shell.
  useEffect(() => {
    if (slug !== "bolthub" || window.parent === window) return
    const parents = ["https://bolthub.net", "https://www.bolthub.net"]
    function send(message: { type: string; area?: string }) {
      for (const origin of parents) window.parent.postMessage(message, origin)
    }
    // Parent is the sole source of a Drive-share prefill. It cannot send mail,
    // change permissions, or replace an existing compose session.
    const completed = new Set<string>()
    function receive(event: MessageEvent) {
      if (!parents.includes(event.origin) || event.source !== window.parent || event.data?.type !== "bolthub:drive-share-compose") return
      const id = event.data.requestId
      if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return
      function reply(ok: boolean) {
        window.parent.postMessage({ type: "bolthub:drive-share-compose-result", requestId: id, ok }, event.origin)
      }
      if (completed.has(id)) { reply(true); return }
      const init = buildDriveShareCompose(event.data)
      if (!init || inboxUI.get().compose.open) { reply(false); return }
      inboxUI.openCompose(init)
      completed.add(id)
      reply(true)
    }
    window.addEventListener("message", receive)
    send({ type: "bolthub:mail-ready" })
    function navigate(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (!(anchor instanceof HTMLAnchorElement)) return
      const url = new URL(anchor.href, window.location.origin)
      if (!parents.includes(url.origin)) return
      const area = url.pathname.match(/^\/bolthub\/(home|tasks|calendar|contacts|drive|chat)\/?$/)?.[1]
      if (!area) return
      event.preventDefault()
      event.stopPropagation()
      send({ type: "bolthub:navigate", area })
    }
    document.addEventListener("click", navigate, true)
    return () => { document.removeEventListener("click", navigate, true); window.removeEventListener("message", receive) }
  }, [slug, meId])

  // Warm up the lazily loaded dialogs so the first ⌘K / compose opens instantly.
  useEffect(() => {
    const warm = () => {
      void import("./command-palette")
      void import("./compose-dialog")
      void import("./shortcuts-dialog")
      void import("./new-chat-dialog")
    }
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback(id)
    }
    const t = setTimeout(warm, 1500)
    return () => clearTimeout(t)
  }, [])

  const go = (box: string) => router.push(`/w/${slug}/${box}`)
  const firstTeam = bootstrap.teams.find((t) => t.isMember) ?? bootstrap.teams[0]
  const k = (action: ShortcutAction) => keysFor(shortcutScheme, action)
  const togglePalette = () => inboxUI.set((s) => ({ paletteOpen: !s.paletteOpen, paletteQuery: "" }))
  useHotkeys(
    [
      { keys: ["mod+k"], allowInInput: true, handler: togglePalette },
      { keys: k("search").filter((key) => key !== "mod+k"), handler: () => inboxUI.set({ paletteOpen: true, paletteQuery: "" }) },
      { keys: k("compose"), handler: () => inboxUI.openCompose() },
      { keys: [...k("help"), "shift+?"], handler: () => inboxUI.set({ shortcutsOpen: true }) },
      { keys: k("goInbox"), handler: () => go("inbox") },
      { keys: k("goAssigned"), handler: () => go("assigned") },
      { keys: k("goStarred"), handler: () => go("starred") },
      { keys: k("goDrafts"), handler: () => go("drafts") },
      { keys: k("goMentions"), handler: () => go("mentions") },
      { keys: k("goChats"), handler: () => go("chats") },
      { keys: k("goSent"), handler: () => go("sent") },
      { keys: k("goAll"), handler: () => go("all") },
      { keys: k("goTeam"), handler: () => (firstTeam ? go(`team.${firstTeam.id}`) : go("unassigned")) },
      { keys: k("newChat"), allowInInput: true, handler: () => inboxUI.set({ newChatOpen: true }) },
    ],
    shortcutsEnabled
  )
  // ⌘K must work even with shortcuts turned off.
  useHotkeys([{ keys: ["mod+k"], allowInInput: true, handler: togglePalette }], !shortcutsEnabled)

  return (
    <div className="flex h-full min-h-0 bg-background">
      {!collapsed && (
        <>
          <aside className="hidden h-full shrink-0 border-r border-sidebar-border lg:block" style={{ width }} aria-label="Sidebar">
            <Sidebar onCollapse={() => setCollapsed(true)} />
          </aside>
          <ResizeHandle
            className="hidden lg:block"
            value={width}
            onChange={setWidth}
            min={SIDEBAR.min}
            max={SIDEBAR.max}
            defaultValue={SIDEBAR.default}
            label="Resize sidebar"
          />
        </>
      )}
      {collapsed && (
        <div className="hidden h-full w-11 shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar py-2 lg:flex">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={() => setCollapsed(false)} aria-label="Expand sidebar">
                <PanelLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Expand sidebar</TooltipContent>
          </Tooltip>
        </div>
      )}

      <Sheet open={mobileOpen} onOpenChange={(open) => inboxUI.set({ mobileNavOpen: open })}>
        <SheetContent side="left" className="w-[85vw] max-w-80 gap-0 p-0 lg:hidden" showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Mailboxes, teams, inboxes, labels and chats</SheetDescription>
          <Sidebar onNavigate={() => inboxUI.set({ mobileNavOpen: false })} />
        </SheetContent>
      </Sheet>

      <main className="flex h-full min-w-0 flex-1 flex-col">{slug === "bolthub" ? <Suspense fallback={children}><BoltHubMailTabs>{children}</BoltHubMailTabs></Suspense> : children}</main>
      <Suspense>
        <ComposeFromUrl />
      </Suspense>

      {paletteOpen && <CommandPalette />}
      {composeOpen && <ComposeDialog />}
      {shortcutsOpen && <ShortcutsDialog />}
      {newChatOpen && <NewChatDialog />}
    </div>
  )
}

/** `?compose=<email>` (links from contacts etc.) opens a new message to that address. */
function ComposeFromUrl() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const to = params.get("compose")
  const { slug } = useInbox()
  const draftId = params.get("draft")
  useEffect(() => {
    if (!draftId || !/^[-a-f0-9]{36}$/i.test(draftId)) return
    let active = true
    void api.get<DraftInfo>(`/api/w/${slug}/drafts/${draftId}`).then(info => {
      if (!active) return
      if (info.mode === "new") inboxUI.openCompose({ draftId: info.id })
      else inboxUI.openComposer(info.conversationId, info.mode, { draft: info })
    }).catch(err => {
      if (!active) return
      if (err instanceof ApiClientError && (err.status === 403 || err.status === 404 || err.code === "draft_finalized")) {
        toast.info("The draft was sent, discarded, or is no longer shared with you. The email conversation is open.")
      } else {
        toast.error("Could not open the shared draft. Please retry the notification.")
      }
    }).finally(() => {
      if (!active) return
      const next = new URLSearchParams(params.toString())
      next.delete("draft")
      const qs = next.toString()
      // Do not trigger a second route transition that can remount the open composer.
      window.history.replaceState(window.history.state, "", `${pathname}${qs ? `?${qs}` : ""}`)
    })
    return () => { active = false }
  }, [draftId, slug, params, pathname, router])
  useEffect(() => {
    if (!to) return
    const emails = parseAddresses(to)
    inboxUI.openCompose(emails.length ? { to: emails } : undefined)
    const next = new URLSearchParams(params.toString())
    next.delete("compose")
    const qs = next.toString()
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false })
  }, [to, params, pathname, router])
  return null
}

/** Hamburger that opens the sidebar sheet below `lg` (also when the desktop sidebar is collapsed). */
export function MobileNavButton({ className }: { className?: string }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className ?? "-ml-1 size-10 lg:hidden"}
      aria-label="Open navigation"
      onClick={() => inboxUI.set({ mobileNavOpen: true })}
    >
      <PanelLeft />
    </Button>
  )
}
