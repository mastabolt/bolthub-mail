"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { contactKeys, type ContactDto } from "@/components/contacts/use-contacts"
import { api } from "@/lib/api-client"
import type { Participant } from "@/lib/inbox/types"

export function canSaveAddress(participant: Participant, ownAddresses: ReadonlySet<string>) {
  const email = participant.email.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(email) && !ownAddresses.has(email)
}

export function SaveParticipantDialog({ slug, participant, onClose }: { slug: string; participant: Participant; onClose: () => void }) {
  const [name, setName] = useState((participant.name || "").trim().slice(0, 200))
  const email = participant.email.trim().toLowerCase()
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: () => api.post<{ contact: ContactDto; created: boolean }>(`/api/w/${slug}/contacts/save-personal`, { email, name: name.trim() }),
    onSuccess: ({ created }) => {
      void qc.invalidateQueries({ queryKey: contactKeys.all(slug) })
      toast.success(created ? "Added to your personal contacts" : "Already in your personal contacts")
      onClose()
    },
  })
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogContent showCloseButton={!save.isPending}>
        <DialogHeader>
          <DialogTitle>Add to contacts</DialogTitle>
          <DialogDescription>Save this address to your personal BoltHub Contacts. It won't be shared with teammates.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate() }}>
          <label className="block space-y-1"><span className="text-xs font-medium">Name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} disabled={save.isPending} autoFocus />
          </label>
          <label className="block space-y-1"><span className="text-xs font-medium">Email</span>
            <Input value={email} readOnly type="email" />
          </label>
          {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message || "Could not save contact. Please try again."}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save contact"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
