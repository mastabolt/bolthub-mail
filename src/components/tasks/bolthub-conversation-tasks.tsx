"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useOrg } from "@/components/app/org-provider"

type Task = { id: string; title: string; status: string; workspace_scope: string; due_date?: string | null }
type Person = { id: string; name: string }
type Priority = "low" | "medium" | "high" | "urgent"
type TaskResponse = { ok: boolean; configured: boolean; scopes: string[]; tasks: Task[]; pendingCount: number; subject?: string; peopleByScope?: Record<string, Person[]>; error?: string }
const scopeName = (scope: string) => (({ "eha-properties": "EHA Properties", "camet-travel": "Camet Travel", nutreevit: "Nutreevit", personal: "Personal", family: "Family" } as Record<string, string>)[scope] || scope)

const taskUrl = (id?: string) => "https://bolthub.net/bolthub/tasks" + (id ? "?task=" + encodeURIComponent(id) : "")
function openTasks(event: React.MouseEvent<HTMLAnchorElement>, id?: string) {
  if (window.parent === window || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  // Only a trusted BoltHub parent receives this request. It validates the iframe and ID.
  for (const origin of ["https://bolthub.net", "https://www.bolthub.net"]) {
    window.parent.postMessage({ type: "bolthub:open-task", taskId: id || null }, origin)
  }
}

export function BoltHubConversationTasks({ conversationId, initialAdding = false }: { conversationId: string; initialAdding?: boolean }) {
  const { user } = useOrg()
  const [data, setData] = useState<TaskResponse | null>(null)
  const [error, setError] = useState("")
  const [adding, setAdding] = useState(false)
  const showInitialForm = useRef(initialAdding)
  const [title, setTitle] = useState("")
  const [scope, setScope] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [priority, setPriority] = useState<Priority>("medium")
  const [assigneeId, setAssigneeId] = useState("")
  const [notice, setNotice] = useState("")
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const guard = useRef(false)
  const url = `https://auth.bolthub.net/api/bolthub/mail/native-tasks/${encodeURIComponent(conversationId)}?dispatchUserId=${encodeURIComponent(user.id)}`

  useEffect(() => {
    const controller = new AbortController()
    setError("")
    fetch(url, { credentials: "include", cache: "no-store", signal: controller.signal })
      .then(async r => {
        const result = await r.json() as TaskResponse
        if (!r.ok || !result.ok) throw new Error(result.error || "Connect your BoltHub account")
        if (!controller.signal.aborted) {
          setData(result)
          if (showInitialForm.current) {
            showInitialForm.current = false
            if (result.configured && result.tasks.length === 0) setAdding(true)
          }
          setTitle(current => current || result.subject || "")
          setScope(current => result.scopes.includes(current) ? current : "")
        }
      }).catch(() => {
        if (!controller.signal.aborted) {
          setData(null)
          setError("BoltHub Tasks unavailable. Sign into BoltHub with the same linked account, then retry.")
        }
      })
    return () => controller.abort()
  }, [url, revision])

  async function addTask(e: React.FormEvent) {
    e.preventDefault()
    if (guard.current || !title.trim() || !data?.configured || !data.scopes.includes(scope) ||
        (assigneeId && !data.peopleByScope?.[scope]?.some(person => person.id === assigneeId))) return
    guard.current = true; setSaving(true); setError(""); setNotice("")
    try {
      const r = await fetch(url, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), scope, dueDate: dueDate || null, priority, assigneeId: assigneeId || null })
      })
      const result = await r.json()
      if (!r.ok || !result.ok) throw new Error(result.error || "Task could not be created")
      setData(current => current && result.task?.id ? { ...current, tasks: [result.task, ...current.tasks.filter(t => t.id !== result.task.id)] } : current)
      setTitle(data.subject || ""); setDueDate(""); setPriority("medium"); setAssigneeId(""); setAdding(false); setNotice("Task created in BoltTasks."); setRevision(n => n + 1)
    } catch (err) { setError(err instanceof Error ? err.message : "Task could not be created") }
    finally { guard.current = false; setSaving(false) }
  }

  return <div className="space-y-2 text-[13px]">
    <div className="flex items-center justify-between gap-2">
      <a href={taskUrl()} onClick={event => openTasks(event)} className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline">View all tasks <ArrowUpRight className="size-3" /></a>
      {!adding && <Button type="button" variant="outline" size="sm" disabled={!data?.configured || !data.scopes.length || saving} onClick={() => { setTitle(data?.subject || ""); setAdding(true) }}><Plus className="size-4" /> {data?.tasks.length ? "Create another task" : "Create task"}</Button>}
    </div>
    {notice && <p role="status" className="text-xs font-medium text-foreground">{notice}</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error} <button type="button" onClick={() => setRevision(n => n + 1)} className="underline">Retry</button></p>}
    {!data && !error && <p className="text-xs text-muted-foreground">Loading tasks…</p>}
    {data && !data.configured && <p className="text-xs text-muted-foreground">Vikunja is not configured. No tasks will be created.</p>}
    {data?.configured && !data.tasks.length && !adding && <p className="text-xs text-muted-foreground">No linked tasks.</p>}
    {data?.tasks.map(t => <a key={t.id} href={taskUrl(t.id)} onClick={event => openTasks(event, t.id)} className="block rounded-md border px-2 py-2 hover:bg-accent focus-visible:outline focus-visible:outline-2" aria-label={"Open task: " + t.title}>
      <div className={t.status === "done" ? "line-through text-muted-foreground" : "font-medium"}>{t.title}</div>
      <div className="text-xs text-muted-foreground">{scopeName(t.workspace_scope)}{t.due_date ? " · " + t.due_date : ""} · {t.status === "done" ? "Completed" : t.status === "in_progress" ? "In progress" : "To do"}</div>
      <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium underline">Open task <ArrowUpRight className="size-3" /></span>
    </a>)}
    {!!data?.pendingCount && <p className="text-xs text-muted-foreground">{data.pendingCount} older tasks awaiting sync.</p>}
    {adding && data?.configured && <form onSubmit={addTask} className="space-y-2 rounded-md border p-2">
      <label className="block space-y-1"><span className="font-medium">Task title</span><input required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} placeholder="Task title" disabled={saving} className="w-full rounded border bg-background px-2 py-1.5"/></label>
      <label className="block space-y-1"><span className="font-medium">Workspace</span><select required value={scope} onChange={e => { setScope(e.target.value); setAssigneeId("") }} disabled={saving} className="w-full rounded border bg-background p-1.5"><option value="">Choose workspace</option>{data.scopes.map(s => <option value={s} key={s}>{scopeName(s)}</option>)}</select></label>
      <label className="block space-y-1"><span className="font-medium">Assignee</span><select value={assigneeId} onChange={e => setAssigneeId(e.target.value)} disabled={!scope || saving || !data.peopleByScope} className="w-full rounded border bg-background p-1.5"><option value="">Unassigned</option>{(data.peopleByScope?.[scope] || []).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1"><span className="font-medium">Priority</span><select value={priority} onChange={e => setPriority(e.target.value as Priority)} disabled={saving} className="w-full rounded border bg-background p-1.5"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
        <label className="block space-y-1"><span className="font-medium">Due date</span><input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} disabled={saving} className="w-full rounded border bg-background p-1.5"/></label>
      </div>
      <p className="text-xs text-muted-foreground">A link to this email will be saved with the task. Choose the appropriate workspace.</p>
      <div className="flex justify-end gap-1"><Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" size="sm" disabled={saving || !title.trim() || !scope}>{saving ? "Creating…" : "Create task"}</Button></div>
    </form>}
  </div>
}

