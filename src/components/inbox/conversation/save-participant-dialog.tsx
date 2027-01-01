"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { contactKeys, type ContactDto } from "@/components/contacts/use-contacts"
import { api } from "@/lib/api-client"
import { useMessageBody } from "@/hooks/inbox/queries"
import { contactPhoneSuggestions } from "@/lib/inbox/contact-phones"
import type { Participant, ThreadMessage } from "@/lib/inbox/types"

type Destination = { key: string; label: string }
const HUB = "https://bolthub.net"
function hubContactRequest<T>(operation: "options" | "save", payload?: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID()
    const finish = () => { window.clearTimeout(timer); window.removeEventListener("message", receive) }
    const receive = (event: MessageEvent) => {
      if (event.origin !== HUB || event.source !== window.parent || event.data?.type !== "bolthub:contact-result" || event.data.requestId !== requestId) return
      finish()
      if (event.data.ok === true) resolve(event.data.result as T)
      else reject(new Error(typeof event.data.error === "string" ? event.data.error : "Could not save contact"))
    }
    const timer = window.setTimeout(() => { finish(); reject(new Error("Contacts connection timed out. Refresh BoltHub and try again.")) }, operation === "save" ? 25000 : 8000)
    window.addEventListener("message", receive)
    window.parent.postMessage({ type: "bolthub:contact-" + operation, requestId, payload }, HUB)
  })
}
export function canSaveAddress(participant: Participant, ownAddresses: ReadonlySet<string>) {
  const email = participant.email.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(email) && !ownAddresses.has(email)
}
export function SaveParticipantDialog({ slug, participant, message, conversationId, mailboxName, onClose }: { slug: string; participant: Participant; message: ThreadMessage; conversationId: string; mailboxName?: string; onClose: () => void }) {
  const [name, setName] = useState((participant.name || "").trim().slice(0, 200))
  const [phone, setPhone] = useState("")
  const [editedPhone, setEditedPhone] = useState(false)
  const [destination, setDestination] = useState("")
  const email = participant.email.trim().toLowerCase()
  const embedded = typeof window !== "undefined" && window.parent !== window
  const qc = useQueryClient()
  const options = useQuery({ queryKey: ["bolthub-contact-destinations", slug], queryFn: () => hubContactRequest<Destination[]>("options"), enabled: embedded, staleTime: 0, gcTime: 0, retry: false })
  const destinations = embedded ? options.data || [] : [{ key: "personal", label: "Personal Contacts" }]
  const selected = destination || destinations.find(d => d.label.toLowerCase() === mailboxName?.toLowerCase())?.key || destinations.find(d => d.key === "personal")?.key || ""
  const validDestination = destinations.some(d => d.key === selected)
  const body = useMessageBody(slug, message.id, false, message.hasBody)
  const suggestions = contactPhoneSuggestions(body.data?.html || "")
  const isSender = email === message.fromEmail.trim().toLowerCase()
  const inferred = isSender && suggestions.length === 1 ? suggestions[0] : ""
  useEffect(() => { if (!editedPhone && inferred) setPhone(inferred) }, [editedPhone, inferred])
  const save = useMutation({
    mutationFn: async () => {
      if (!validDestination) throw new Error("Choose an authorized contact list.")
      if (embedded) return hubContactRequest<{ created: boolean }>("save", { email, name: name.trim(), phone: phone.trim(), workspaceScope: selected, conversationId, messageId: message.id })
      return api.post<{ contact: ContactDto; created: boolean }>(`/api/w/${slug}/contacts/save-personal`, { email, name: name.trim(), phone: phone.trim() })
    },
    onSuccess: ({ created }) => {
      void qc.invalidateQueries({ queryKey: contactKeys.all(slug) })
      toast.success(created ? "Contact saved" : "Contact saved in this list")
      onClose()
    },
  })
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogContent showCloseButton={!save.isPending}>
        <DialogHeader>
          <DialogTitle>Add to contacts</DialogTitle>
          <DialogDescription>Choose where to save this contact. Review the details before saving.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!save.isPending && validDestination) save.mutate() }}>
          <label className="block space-y-1"><span className="text-xs font-medium">Save to</span>
            <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={selected} onChange={e => setDestination(e.target.value)} disabled={save.isPending || !destinations.length}>
              {!destinations.length && <option value="">{options.isError ? "Contacts unavailable" : "Loading contact lists…"}</option>}
              {destinations.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
            {validDestination && <span className="text-xs text-muted-foreground">{selected === "personal" ? "Only you can see this contact." : "Shared with authorized members of this workspace."}</span>}
          </label>
          {options.isError && embedded && <p role="alert" className="text-xs text-destructive">{options.error.message} <button type="button" className="underline" onClick={() => void options.refetch()}>Retry</button></p>}
          <label className="block space-y-1"><span className="text-xs font-medium">Name</span><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} disabled={save.isPending} autoFocus /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Email</span><Input value={email} readOnly type="email" /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Phone</span><Input value={phone} onChange={e => { setEditedPhone(true); setPhone(e.target.value) }} maxLength={60} type="tel" placeholder="Optional" disabled={save.isPending} /></label>
          {suggestions.length > 0 && <div className="space-y-1"><p className="text-xs text-muted-foreground">Numbers detected in this message — confirm the correct one.</p><div className="flex flex-wrap gap-1">{suggestions.map(p => <button key={p} type="button" disabled={save.isPending} className="rounded border px-2 py-1 text-xs hover:bg-muted" onClick={() => { setEditedPhone(true); setPhone(p) }}>{p}</button>)}</div></div>}
          {body.isLoading && message.hasBody && <p className="text-xs text-muted-foreground">Checking this email for phone numbers…</p>}
          {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message || "Could not save contact. Please try again."}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending || !validDestination}>{save.isPending ? "Saving…" : "Save contact"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
