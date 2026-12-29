import { isEmail, parseAddresses } from "./format"
import type { ComposeInit } from "@/hooks/inbox/store"

const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))

export function buildDriveShareCompose(value: unknown): ComposeInit | null {
  if (!value || typeof value !== "object") return null
  const { to, subject, body } = value as Record<string, unknown>
  if (typeof to !== "string" || to.length > 320 || !isEmail(to) || /[\r\n]/.test(to) ||
    typeof subject !== "string" || !subject.length || subject.length > 1024 ||
    typeof body !== "string" || !body.length || body.length > 32768) return null
  const recipients = parseAddresses(to)
  if (recipients.length !== 1 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(recipients[0].email)) return null
  const lines = body.split(/\r?\n/)
  const html = lines.map(line => {
    try {
      const url = new URL(line)
      if (url.origin === "https://drive.bolthub.net" && !url.username && !url.password) return '<a href="' + escape(url.href) + '">' + escape(line) + '</a>'
    } catch { /* plain text */ }
    return escape(line)
  }).join("<br>")
  return { to: recipients, subject: subject.replace(/[\r\n]+/g, " "), html }
}
