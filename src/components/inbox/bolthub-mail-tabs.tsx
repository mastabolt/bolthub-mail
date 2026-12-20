"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Download, ExternalLink, MessageCircle, SquareCheckBig, X } from "lucide-react"
import type { AttachmentInfo } from "@/lib/inbox/types"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { BoltHubConversationTasks } from "@/components/tasks/bolthub-conversation-tasks"
import { useInbox } from "./inbox-provider"

const base = "/w/bolthub"
type Tab = { id: string; title: string; href: string; attachment?: AttachmentInfo }
export function openBoltHubAttachment(a: AttachmentInfo) {
  if (!window.location.pathname.startsWith(base + "/")) return false
  const url = new URL(a.url, window.location.origin)
  if (url.origin !== window.location.origin || !/^\/api\/w\/bolthub\/attachments\/[a-f0-9-]{36}$/i.test(url.pathname)) return false
  window.dispatchEvent(new CustomEvent("bolthub:attachment", { detail: a }))
  return true
}

export function BoltHubMailTabs({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { meId, bootstrap } = useInbox()
  const restoredMailbox = useRef(false)
  const path = usePathname()
  // Keep the shared/personal account choice per authenticated user and device.
  // Only redirect the initial generic Inbox route; explicit navigation remains available.
  useEffect(() => {
    const accounts = bootstrap.accounts
    const storageKey = "bolthub.classic.last-mailbox." + meId
    const accountId = path.match(/^\/w\/bolthub\/inbox\.([^/]+)(?:\/|$)/)?.[1]
    if (accountId && accounts.some(a => a.id === accountId)) {
      restoredMailbox.current = true
      try { window.localStorage.setItem(storageKey, accountId) } catch { /* optional preference */ }
      return
    }
    if (restoredMailbox.current || !accounts.length) return
    restoredMailbox.current = true
    if (path !== base + "/inbox" && path !== base + "/inbox/") return
    let last = ""
    try { last = window.localStorage.getItem(storageKey) || "" } catch { /* optional preference */ }
    const target = accounts.find(a => a.id === last) || accounts[0]
    if (target) router.replace(base + "/inbox." + encodeURIComponent(target.id))
  }, [path, meId, bootstrap.accounts, router])
  const query = useSearchParams().toString()
  const href = path + (query ? "?" + query : "")
  const search = path.startsWith(base + "/search") ? new URLSearchParams(query).get("q") || "" : ""
  const searchId = search ? "search:" + search : ""
  const [embedded, setEmbedded] = useState(false)
  useEffect(() => { setEmbedded(window.parent !== window) }, [])
  const conversationId = path.match(/^\/w\/bolthub\/(?:inbox[^/]*|team[^/]*|label[^/]*|assigned[^/]*|all|closed|starred|snoozed|drafts|scheduled|sent|unassigned|mentions|spam|trash|search)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i)?.[1]
  const [taskDialogOpen, setTaskDialogOpen] = useState(false)
  useEffect(() => {
    const open = () => setTaskDialogOpen(true)
    window.addEventListener("bolthub:open-email-tasks", open)
    return () => window.removeEventListener("bolthub:open-email-tasks", open)
  }, [])
  const [tabs, setTabs] = useState<Tab[]>([])
  const [mailHref, setMailHref] = useState(base + "/inbox")
  const [attachmentId, setAttachmentId] = useState("")
  useEffect(() => {
    setAttachmentId("")
    if (searchId) {
      setTabs(prev => [...prev.filter(t => t.id !== searchId), { id: searchId, title: search, href }].slice(-12))
    } else if (!path.startsWith(base + "/search")) {
      setMailHref(href)
    }
  }, [href, path, search, searchId])
  useEffect(() => {
    function open(e: Event) {
      const a = (e as CustomEvent<AttachmentInfo>).detail
      if (!a?.id || !a.url) return
      const id = "attachment:" + a.id
      setTabs(old => [...old.filter(t => t.id !== id), { id, title: a.filename, href: "", attachment: a }].slice(-12))
      setAttachmentId(id)
    }
    window.addEventListener("bolthub:attachment", open)
    return () => window.removeEventListener("bolthub:attachment", open)
  }, [])
  const active = tabs.find(t => t.id === attachmentId)?.attachment
  const goMail = () => { setAttachmentId(""); if (searchId) router.push(mailHref) }
  function close(t: Tab) {
    setTabs(old => old.filter(x => x.id !== t.id))
    if (t.id === attachmentId) setAttachmentId("")
    if (t.id === searchId && !attachmentId) router.push(mailHref)
  }
  return <>
    <Dialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen}><DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{conversationId ? "Tasks for this email" : "BoltHub Tasks"}</DialogTitle><DialogDescription>{conversationId ? "Create a linked follow-up or review this email’s tasks." : "Select an email to create a linked task."}</DialogDescription></DialogHeader>{conversationId ? <BoltHubConversationTasks key={conversationId} conversationId={conversationId} initialAdding/> : <a href="https://bolthub.net/bolthub/tasks" className="text-primary underline">View all tasks</a>}</DialogContent></Dialog>
    {(tabs.length > 0 || (conversationId && !active)) && <div className="flex shrink-0 items-center overflow-x-auto border-b bg-background text-xs">
      {tabs.length > 0 && <button type="button" onClick={goMail} className={`shrink-0 border-b-2 px-4 py-2.5 ${!searchId && !active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground"}`}>Mail</button>}
      {tabs.map(t => <div key={t.id} className={`flex max-w-56 shrink-0 items-center border-b-2 ${(attachmentId || searchId) === t.id ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}>
        <button type="button" className="max-w-44 truncate px-3 py-2.5" title={t.title} onClick={() => {if(t.attachment) setAttachmentId(t.id); else {setAttachmentId(""); router.push(t.href)}}}>{t.attachment ? "" : "Search: "}{t.title}</button>
        <button type="button" className="mr-2 rounded p-1 hover:bg-muted" aria-label={"Close " + t.title} onClick={() => close(t)}><X className="size-3.5"/></button>
      </div>)}
      {conversationId && !active && <button type="button" className="ml-auto flex shrink-0 items-center gap-1.5 px-3 py-2 text-muted-foreground hover:text-foreground" onClick={() => setTaskDialogOpen(true)}><SquareCheckBig className="size-4"/> Tasks</button>}
      {embedded && conversationId && !active && <button type="button" className=" flex shrink-0 items-center gap-1.5 px-3 py-2 text-muted-foreground hover:text-foreground" onClick={() => { for (const origin of ['https://bolthub.net', 'https://www.bolthub.net']) window.parent.postMessage({ type: 'bolthub:share-mail', conversationId }, origin) }}><MessageCircle className="size-4"/> Share in Chat</button>}
    </div>}
    <div className={active ? "hidden" : "flex min-h-0 flex-1 flex-col overflow-hidden"}>{children}</div>
    {active && <AttachmentTab key={active.id} attachment={active}/>}
  </>
}

function AttachmentTab({ attachment: a }: { attachment: AttachmentInfo }) {
  const image = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(a.contentType)
  const pdf = a.contentType === "application/pdf"
  const inlineUrl = a.url + (a.url.includes("?") ? "&" : "?") + "inline=1"
  const [pdfUrl, setPdfUrl] = useState("")
  const [pdfError, setPdfError] = useState(false)
  useEffect(() => {
    if (!pdf) return
    const controller = new AbortController()
    let objectUrl = ""
    setPdfUrl(""); setPdfError(false)
    fetch(inlineUrl, { credentials: "same-origin", signal: controller.signal })
      .then(async response => {
        if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "application/pdf") throw new Error("Preview unavailable")
        if (Number(response.headers.get("content-length")) > 30 * 1024 * 1024) throw new Error("File too large")
        const blob = await response.blob()
        if (controller.signal.aborted) return
        if (blob.size > 30 * 1024 * 1024) throw new Error("File too large")
        objectUrl = URL.createObjectURL(blob); setPdfUrl(objectUrl)
      }).catch(() => { if (!controller.signal.aborted) setPdfError(true) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [inlineUrl, pdf])
  return <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div className="flex items-center gap-3 border-b px-4 py-3 text-sm"><strong className="min-w-0 flex-1 truncate">{a.filename}</strong><a className="flex items-center gap-1 hover:underline" href={a.url} download={a.filename}><Download className="size-4"/>Download</a>{(image || pdf) && <a className="flex items-center gap-1 hover:underline" href={inlineUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4"/>Open separately</a>}</div>
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
      {image ? <img src={inlineUrl} alt={a.filename} className="max-h-full max-w-full object-contain"/> : pdf ? (pdfUrl ? <iframe title={a.filename} src={pdfUrl} sandbox="" className="h-full w-full border-0"/> : <p className="text-sm text-muted-foreground">{pdfError ? "Preview unavailable. Download the PDF or open it separately." : "Loading PDF…"}</p>) : <p className="text-sm text-muted-foreground">Download this file to open it.</p>}
    </div>
  </section>
}
