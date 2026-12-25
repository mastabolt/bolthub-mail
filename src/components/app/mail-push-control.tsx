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
        const { publicKey, registered } = await response.json() as { publicKey: string; registered: boolean }
        const registration = await navigator.serviceWorker.register("/boltmail-push-sw.js", { scope: "/" })
        await navigator.serviceWorker.ready
        const subscription = await registration.pushManager.getSubscription()
        if (!cancelled) {
          setReady({ registration, publicKey, subscription })
          setActive(Boolean(registered && subscription && Notification.permission === "granted"))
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
      setMessage("Notifications disabled on this device.")
    } catch { setMessage("Could not disable notifications. Please try again.") }
    finally { setBusy(false) }
  }

  if (!settings && (!standalone || dismissed || active || !supported)) return null
  if (settings && !supported) return <p className="text-sm text-muted-foreground">Install BoltMail on your home screen to enable notifications on supported phones.</p>
  if (!ready && !message) return null
  return (
    <div className={settings ? "space-y-2 rounded-md border p-4" : "flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-3 py-2 text-xs"}>
      <div className={settings ? "text-sm font-medium" : "min-w-0 flex-1"}>
        {settings ? "Device push notifications" : "Get new email alerts on this phone"}
        {settings && <p className="mt-1 text-xs font-normal text-muted-foreground">All new email in inboxes you can access. Previews are hidden on the lock screen.</p>}
      </div>
      <button type="button" disabled={!ready || busy} onClick={active ? disable : enable} className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50">
        {busy ? "Please wait…" : active ? "Disable on this device" : "Enable notifications"}
      </button>
      {!settings && <button type="button" onClick={() => setDismissed(true)} className="px-2 text-muted-foreground" aria-label="Dismiss notification prompt">×</button>}
      {message && <p className="basis-full text-xs text-muted-foreground" role="status">{message}</p>}
    </div>
  )
}
