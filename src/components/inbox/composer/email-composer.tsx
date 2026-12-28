"use client"

import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, Lock, Maximize2, Minimize2, Trash2, Users, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { api } from "@/lib/api-client"
import { purify } from "@/lib/inbox/purify"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useOrg } from "@/components/app/org-provider"
import { AiAssist } from "@/components/ai/ai-assist"
import { firstName, memberName, relative } from "@/lib/inbox/format"
import { purifySignature } from "@/lib/inbox/purify"
import { renderTemplate } from "@/lib/inbox/templates"
import type { AccountSummary, AttachmentInfo, DraftInfo, Participant, SendResult } from "@/lib/inbox/types"
import { cn } from "@/lib/utils"
import { UploadChips } from "../attachments"
import { useInbox } from "../inbox-provider"
import { AttachButton, FromSelect, ResponsePicker, SendButton, SignatureSelect } from "./composer-parts"
import { EditorContent, EditorToolbar, isEditorEmpty, useEmailEditor } from "./editor"
import { RecipientInput } from "./recipient-input"
import { useEmailDraft, type EmailDraftState } from "./use-email-draft"
import { useUploads } from "./use-uploads"

export type EmailComposerProps = {
  initial: EmailDraftState
  initialAttachments?: AttachmentInfo[]
  /** Latest server copy of this draft (shared drafts edited elsewhere) */
  serverDraft?: DraftInfo
  /** Accounts the user can send from */
  accounts: AccountSummary[]
  /** Customer for {{contact.*}} variables in canned responses */
  contact?: Participant | null
  /** Rendered above the address fields (e.g. reply mode switcher) */
  header?: React.ReactNode
  /** Other people currently writing a reply in this conversation */
  coEditors?: string[]
  variant?: "inline" | "dialog"
  autoFocus?: boolean
  expanded?: boolean
  onToggleExpanded?: () => void
  onClose: () => void
  onSent: (result: SendResult, opts: { close: boolean }) => void
  onDiscarded?: () => void
  onActivity?: () => void
  /** Receives every change of the draft state (e.g. to carry it over when switching reply mode) */
  onDraftChange?: (draft: EmailDraftState) => void
  /** Persist the initial state right away (it differs from the saved draft) */
  saveOnMount?: boolean
}

export function EmailComposer({
  initial,
  initialAttachments = [],
  serverDraft,
  accounts,
  contact,
  header,
  coEditors = [],
  variant = "inline",
  autoFocus = true,
  expanded,
  onToggleExpanded,
  onClose,
  onSent,
  onDiscarded,
  onActivity,
  onDraftChange,
  saveOnMount = false,
}: EmailComposerProps) {
  const { slug, bootstrap, member, meId } = useInbox()
  const { org } = useOrg()
  const uploads = useUploads(slug, bootstrap.settings.maxAttachmentMb, initialAttachments)
  const [showCc, setShowCc] = useState(initial.cc.length > 0)
  const [showBcc, setShowBcc] = useState(initial.bcc.length > 0)

  const editor = useEmailEditor({
    content: initial.body,
    placeholder: initial.mode === "forward" ? "Add a note…" : initial.mode === "new" ? "Write your message…" : "Write your reply…",
    autofocus: autoFocus && initial.mode !== "new" && initial.mode !== "forward",
    onChange: (html, ed) => {
      d.update({ body: isEditorEmpty(ed) ? "" : html })
      onActivity?.()
    },
    onSubmit: ({ close }) => void d.send({ close }),
    onFiles: (files) => uploads.add(files),
  })

  const d = useEmailDraft({
    initial,
    saveOnMount,
    attachmentIds: uploads.ids,
    onRemoteContent: (body) => editor?.commands.setContent(body, { emitUpdate: false }),
    onResetAttachments: (info) => uploads.reset(info.attachments),
    onServerAttachments: (info) => uploads.merge(info.attachments),
    onSent: (result, opts) => {
      editor?.commands.clearContent(false)
      uploads.reset()
      onSent(result, opts)
    },
  })
  const { draft, update, syncRemote } = d
  const [sharing, setSharing] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [eligible, setEligible] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const owner = draft.authorId ?? serverDraft?.authorId ?? meId
  const shareLabel = draft.isShared ? draft.collaboratorIds?.length ? `Shared with ${draft.collaboratorIds.map(id => firstName(member(id))).join(", ")}` : "Shared with team" : "Share"
  const openSharing = async () => {
    setShareBusy(true)
    try {
      const saved = await d.ensureSaved()
      const result = await api.get<{ userIds: string[] }>(`/api/w/${slug}/drafts/${saved.id}/sharing`)
      setEligible(result.userIds)
      setSelected(saved.collaboratorIds ?? [])
      setSearch("")
      setSharing(true)
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not load collaborators") }
    finally { setShareBusy(false) }
  }
  const saveSharing = async () => {
    setShareBusy(true)
    try {
      const saved = await d.ensureSaved()
      const info = await api.put<DraftInfo>(`/api/w/${slug}/drafts/${saved.id}/sharing`, { userIds: selected, version: saved.version })
      syncRemote(info)
      setSharing(false)
      toast.success(selected.length ? "Draft sharing updated" : "Draft is private")
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not share draft") }
    finally { setShareBusy(false) }
  }

  useEffect(() => syncRemote(serverDraft), [serverDraft, syncRemote])
  useEffect(() => { if (d.locked) { editor?.setEditable(false); setSharing(false) } }, [d.locked, editor])
  useEffect(() => onDraftChange?.(draft), [draft, onDraftChange])

  // Escape closes the composer (the draft is kept).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      if (target?.closest('[role="dialog"]') && variant === "inline") return
      if (!target?.closest("[data-email-composer]")) return
      e.preventDefault()
      if (d.locked) { onClose(); return }
      if (d.conflict) { toast.warning("Resolve the draft conflict before closing"); return }
      void d.save()
      onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [d, onClose, variant])

  const insertResponse = (body: string, subject: string | null) => {
    const me = bootstrap.me
    const html = renderTemplate(body, { contact, user: { name: me.name, email: me.email, title: me.title }, org: { name: org.name } })
    editor?.chain().focus().insertContent(html).run()
    if (subject && !draft.subject.trim() && (draft.mode === "new" || draft.mode === "forward")) update({ subject })
  }

  const editorsLabel = useMemo(() => {
    const names = coEditors.filter((id) => id !== meId).map((id) => firstName(member(id)))
    if (!names.length) return null
    return `${names.join(", ")} ${names.length === 1 ? "is" : "are"} writing a reply`
  }, [coEditors, meId, member])
  const lastEditor = draft.isShared && serverDraft?.lastEditedBy && serverDraft.lastEditedBy !== meId ? member(serverDraft.lastEditedBy) : undefined
  const canSend = !d.sending && !uploads.uploading && !d.conflict && !d.locked

  if (d.locked) {
    const actor = d.locked.actorId ? (d.locked.actorId === meId ? "you" : memberName(member(d.locked.actorId), "a teammate")) : null
    const status = d.locked.status
    const title = status === "sent" ? "This message has been sent" : status === "scheduled" ? "This message has been scheduled" : status === "failed" ? "Sending failed — the draft is closed" : status === "unavailable" ? "This draft is no longer editable" : "This message is being sent"
    const recovery = editor?.getText() ?? ""
    return <section role="status" aria-live="polite" data-email-composer className="flex min-h-0 flex-col gap-3 overflow-auto rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-semibold">{status === "sent" ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Lock className="size-5 text-muted-foreground" />}{title}</div>
      <p className="text-xs text-muted-foreground">{actor && status !== "unavailable" ? `Sender: ${actor}. ` : ""}This editor is locked to prevent duplicate sending or changes to the outgoing message. {status === "failed" ? "Check the message in Sent for its delivery status." : "You can close this window and view the conversation."}</p>
      {recovery && <details className="rounded-md border p-2 text-xs"><summary className="cursor-pointer font-medium">Recover text from your editor</summary><textarea aria-label="Local draft text" readOnly value={recovery} className="mt-2 min-h-20 w-full resize-y rounded border bg-background p-2" /><p className="text-muted-foreground">Copy anything you still need before closing. This text has not been sent again.</p></details>}
      <div className="flex justify-end"><Button size="sm" onClick={onClose}>Close editor</Button></div>
    </section>
  }

  return (
    <div
      data-email-composer
      className={cn(
        "flex min-h-0 flex-col bg-card",
        variant === "inline" && "rounded-xl border shadow-[0_1px_0_rgba(0,0,0,0.02),0_8px_24px_-12px_rgba(0,0,0,0.18)]",
        variant === "dialog" && "h-full"
      )}
    >
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        {header}
        <div className="flex min-w-0 flex-1 items-center gap-1 text-[13px]">
          <span className="shrink-0 text-muted-foreground">From</span>
          <FromSelect
            accounts={accounts}
            accountId={draft.accountId}
            fromEmail={draft.fromEmail}
            onChange={(accountId, fromEmail) => update({ accountId, fromEmail }, { touch: false })}
          />
        </div>
        {editorsLabel && !draft.isShared && (
          <span role="status" className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
            <span className="size-1.5 animate-pulse rounded-full bg-amber-500" /> {editorsLabel}
          </span>
        )}
        <Button variant="ghost" size="sm" disabled={shareBusy || owner !== meId || !!d.conflict} onClick={() => void openSharing()} aria-label={shareLabel} className="h-7 max-w-48 gap-1 px-2 text-xs">
          <Users className="size-3.5" /> <span className="truncate">{shareLabel}</span>
        </Button>
        <Dialog open={sharing} onOpenChange={open => { if (!shareBusy) setSharing(open) }}>
          <DialogContent className="max-w-md">
            <DialogTitle>Share draft</DialogTitle>
            <DialogDescription>Choose teammates who can edit this draft. They will receive a notification. No email will be sent.</DialogDescription>
            <Input placeholder="Search teammates…" value={search} onChange={e => setSearch(e.target.value)} />
            <div className="max-h-64 overflow-auto space-y-1">
              {eligible.filter(id => { const m = member(id); return (m?.name || m?.email || "").toLowerCase().includes(search.toLowerCase()) }).map(id => <label key={id} className="flex items-center gap-3 rounded border px-3 py-2 cursor-pointer">
                <input type="checkbox" checked={selected.includes(id)} onChange={e => setSelected(prev => e.target.checked ? [...prev, id] : prev.filter(value => value !== id))} />
                <span>{memberName(member(id))}</span><span className="ml-auto text-xs text-muted-foreground">Can edit</span>
              </label>)}
              {!eligible.length && <p className="text-sm text-muted-foreground">No other teammates have reply access to this mailbox.</p>}
            </div>
            {draft.isShared && draft.collaboratorIds == null && <p className="text-xs text-muted-foreground">This draft was previously shared with the team. Saving replaces that access with the selected teammates.</p>}
            <div className="flex justify-end gap-2"><Button variant="outline" disabled={shareBusy} onClick={() => setSharing(false)}>Cancel</Button><Button disabled={shareBusy} onClick={() => void saveSharing()}>{selected.length ? "Save sharing" : "Make private"}</Button></div>
          </DialogContent>
        </Dialog>
        {onToggleExpanded && (
          <Button variant="ghost" size="icon-sm" className="max-md:hidden" onClick={onToggleExpanded} aria-label={expanded ? "Shrink composer" : "Expand composer"}>
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => {
            if (d.conflict) { toast.warning("Resolve the draft conflict before closing"); return }
            void d.save()
            onClose()
          }}
          aria-label="Close composer (draft is saved)"
        >
          <X />
        </Button>
      </div>

      {draft.isShared && editorsLabel && <div role="status" aria-live="polite" className="flex shrink-0 items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
        <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-amber-500" />
        <span><strong>{editorsLabel}.</strong> Coordinate before editing; your changes are protected if the draft changes.</span>
      </div>}
      {d.conflict && <div className="border-b bg-amber-50 p-3 text-sm text-amber-950">
        <strong>Someone else edited this draft. Your changes are not saved yet.</strong>
        <details className="mt-1"><summary>Review their saved version</summary><div className="max-h-32 overflow-auto border p-2" dangerouslySetInnerHTML={{ __html: purify(d.conflict.html) }}/></details>
        <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => d.resolveConflict(false)}>Use saved version</Button><Button size="sm" onClick={() => d.resolveConflict(true)}>Replace with my version</Button></div>
      </div>}
      <RecipientInput
        label="To"
        value={draft.to}
        onChange={(to) => update({ to })}
        autoFocus={autoFocus && (draft.mode === "new" || draft.mode === "forward")}
        trailing={
          <span className="mt-0.5 flex shrink-0 gap-1 text-xs text-muted-foreground">
            {!showCc && (
              <button type="button" className="rounded px-1 hover:text-foreground" onClick={() => setShowCc(true)}>
                Cc
              </button>
            )}
            {!showBcc && (
              <button type="button" className="rounded px-1 hover:text-foreground" onClick={() => setShowBcc(true)}>
                Bcc
              </button>
            )}
          </span>
        }
      />
      {showCc && <RecipientInput label="Cc" value={draft.cc} onChange={(cc) => update({ cc })} />}
      {showBcc && <RecipientInput label="Bcc" value={draft.bcc} onChange={(bcc) => update({ bcc })} />}
      {(draft.mode === "new" || draft.mode === "forward") && (
        <div className="flex items-center gap-2 border-b px-3">
          <label htmlFor="composer-subject" className="w-8 shrink-0 text-[13px] text-muted-foreground">
            Subj.
          </label>
          <Input
            id="composer-subject"
            value={draft.subject}
            onChange={(e) => update({ subject: e.target.value })}
            placeholder="Subject"
            className="h-9 border-0 bg-transparent px-0 text-[13px] shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
        </div>
      )}

      <div tabIndex={0} aria-label="Email body and signature" className={cn("min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]", variant === "inline" && (expanded ? "max-h-[70dvh]" : draft.signatureId ? "max-h-[min(62dvh,520px)] [&_[contenteditable=true]]:min-h-[88px]" : "max-h-[34dvh]"))}>
        <EditorContent editor={editor} />
        {draft.signatureId && (
          <div
            className="mx-3 mb-2 border-t border-dashed pt-2 text-[12.5px] text-muted-foreground [&_img]:max-w-full [&_img]:object-contain [&_p]:my-0"
            dangerouslySetInnerHTML={{ __html: purifySignature(d.signatureHtml(draft.signatureId).replace(/^<div[^>]*><br>/, "<div>")) }}
          />
        )}
        {draft.mode !== "new" && (
          <p className="px-3 pb-2 text-[11.5px] text-muted-foreground">
            {draft.mode === "forward" ? "The original message and its attachments are included below your note." : "The previous message will be quoted below your reply."}
          </p>
        )}
      </div>

      {uploads.items.length > 0 && (
        <div className="border-t px-3 py-2">
          <UploadChips items={uploads.items} onRemove={uploads.remove} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 border-t px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <EditorToolbar editor={editor} className="max-md:hidden" />
        <span className="mx-1 h-4 w-px bg-border max-md:hidden" aria-hidden />
        <AttachButton onFiles={uploads.add} />
        <ResponsePicker onPick={(r) => insertResponse(r.body, r.subject)} />
        <AiAssist
          slug={slug}
          conversationId={draft.conversationId}
          getDraftText={() => editor?.getText() ?? ""}
          onInsert={(html) => editor?.chain().focus().insertContent(html).run()}
          onReplace={(html) => editor?.commands.setContent(html, { emitUpdate: true })}
        />
        <SignatureSelect value={draft.signatureId} accountId={draft.accountId} onChange={(signatureId) => update({ signatureId })} />
        <span className="ml-auto flex items-center gap-1.5">
          <span className="font-mono text-[10.5px] text-muted-foreground max-sm:hidden" aria-live="polite">
            {d.saving ? "Saving…" : lastEditor ? `Edited by ${memberName(lastEditor)}` : d.lastSavedAt ? `Saved ${relative(d.lastSavedAt.toISOString())}` : ""}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={owner !== meId}
                aria-label="Discard draft"
                onClick={async () => {
                  try {
                    await d.discard()
                    editor?.commands.clearContent(false)
                    uploads.reset()
                    onDiscarded?.()
                    onClose()
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not discard the draft")
                  }
                }}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Discard draft</TooltipContent>
          </Tooltip>
          <SendButton onSend={(opts) => void d.send(opts)} disabled={!canSend} pending={d.sending} allowClose={draft.mode !== "new"} />
        </span>
      </div>
    </div>
  )
}
