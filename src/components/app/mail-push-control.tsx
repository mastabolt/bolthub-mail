"use client"

import { useEffect, useState } from "react"

type Ready = { registration: ServiceWorkerRegistration; publicKey: string; subscription: PushSubscription | null }
function decodeKey(key: string) {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}
export function MailPushControl({ slug, settings = false }: { slug: string; settings?: boolean }) {
  const [ready, setReady] = useState<Ready | null>(null)
  const [active, setActive] = useState(false)
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [standalone, setStandalone] = useState(false)
  const [supported, setSupported] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [dismissed, setDismissed] = useState(false)
  const url = "/api/w/" + encodeURIComponent(slug) + "/push"

  useEffect(() => {
    const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
    setStandalone(installed)
    if (!installed && !settings) return
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) { setSupported(false); return }
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store" })
        if (!response.ok) throw new Error("Notification settings unavailable")
        const { publicKey, devices } = await response.json() as { publicKey: string; devices: { endpoint_hash: string; preview_enabled: boolean }[] }
        const registration = await navigator.serviceWorker.register("/boltmail-push-sw.js", { scope: "/" })
        await registration.update().catch(() => {})
        await navigator.serviceWorker.ready
        const subscription = await registration.pushManager.getSubscription()
        const hash = subscription ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscription.endpoint))), b => b.toString(16).padStart(2, "0")).join("") : null
        const device = devices?.find(d => d.endpoint_hash === hash)
        if (!cancelled) {
          setReady({ registration, publicKey, subscription })
          setActive(Boolean(device && subscription && Notification.permission === "granted"))
          setPreviewEnabled(Boolean(device?.preview_enabled))
        }
      } catch { if (!cancelled) setMessage("Notifications are unavailable. Close and reopen BoltMail to try again.") }
    })()
    return () => { cancelled = true }
  }, [url, settings])

  async function enable() {
    if (!ready || busy) return
    setBusy(true); setMessage("")
    try {
      // Subscribe directly from the tap gesture, especially important on iOS.
      const sub = ready.subscription ?? await ready.registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: decodeKey(ready.publicKey),
      })
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) })
      if (!response.ok) throw new Error("Server registration failed")
      setReady({ ...ready, subscription: sub })
      setActive(true)
      setPreviewEnabled(false)
      setMessage("Notifications enabled on this device.")
    } catch {
      setMessage(Notification.permission === "denied" ? "Notifications are blocked. Allow BoltMail notifications in your browser or phone settings, then try again." : "Could not enable notifications. Please try again.")
    } finally { setBusy(false) }
  }
  async function disable() {
    if (!ready || busy) return
    setBusy(true); setMessage("")
    try {
      const response = await fetch(url, { method: "DELETE" })
      if (!response.ok) throw new Error("Could not disable notifications")
      await ready.subscription?.unsubscribe()
      setReady({ ...ready, subscription: null })
      setActive(false)
      setPreviewEnabled(false)
      setMessage("Notifications disabled on this device.")
    } catch { setMessage("Could not disable notifications. Please try again.") }
    finally { setBusy(false) }
  }

  async function togglePreview() {
    if (!ready?.subscription || busy || !active) return
    setBusy(true); setMessage("")
    try {
      const keys = ready.subscription.toJSON().keys
      if (!previewEnabled && (!keys?.p256dh || !keys?.auth)) throw new Error("Browser encryption keys unavailable")
      const previewKeys = previewEnabled ? null : { p256dh: keys!.p256dh, auth: keys!.auth }
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: ready.subscription.endpoint, previewKeys }) })
      if (!response.ok) throw new Error("Could not save previews")
      const result = await response.json() as { previewEnabled: boolean }
      setPreviewEnabled(result.previewEnabled)
      setMessage(result.previewEnabled ? "Sender and subject previews enabled on this device." : "Private notifications enabled on this device.")
    } catch { setMessage("Could not change notification previews. Please try again.") }
    finally { setBusy(false) }
  }

  if (!settings && (!standalone || dismissed || active || !supported)) return null
  if (settings && !supported) return <p className="text-sm text-muted-foreground">Install BoltMail on your home screen to enable notifications on supported phones.</p>
  if (!ready && !message) return null
  return (
    <div className={settings ? "space-y-2 rounded-md border p-4" : "flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-3 py-2 text-xs"}>
      <div className={settings ? "text-sm font-medium" : "min-w-0 flex-1"}>
        {settings ? "Device push notifications" : "Get new email alerts on this phone"}
        {settings && <p className="mt-1 text-xs font-normal text-muted-foreground">All new email in inboxes you can access. Choose whether to display sender and subject on this device.</p>}
      </div>
      <button type="button" disabled={!ready || busy} onClick={active ? disable : enable} className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50">
        {busy ? "Please wait…" : active ? "Disable on this device" : "Enable notifications"}
      </button>
      {settings && active && <div className="flex items-center justify-between gap-3 border-t pt-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Show sender and subject</p>
          <p className="text-xs text-muted-foreground">Email details may appear on your lock screen, depending on your phone settings. Message contents remain hidden.</p>
        </div>
        <button type="button" role="switch" aria-checked={previewEnabled} aria-label="Show sender and subject" disabled={busy} onClick={() => void togglePreview()} className="shrink-0 rounded-md border px-3 py-2 text-xs font-medium">
          {previewEnabled ? "On" : "Off"}
        </button>
      </div>}
      {!settings && <button type="button" onClick={() => setDismissed(true)} className="px-2 text-muted-foreground" aria-label="Dismiss notification prompt">×</button>}
      {message && <p className="basis-full text-xs text-muted-foreground" role="status">{message}</p>}
    </div>
  )
}
