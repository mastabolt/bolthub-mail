"use client"
import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

export function LogoMark({ className, title = "BoltHub Mail" }: { className?: string; title?: string }) {
  return <svg viewBox="0 0 64 64" fill="none" role="img" aria-label={title === "Dispatch" ? "BoltHub Mail" : title} className={cn("size-7 shrink-0", className)}>
    <rect width="64" height="64" rx="15" fill="#2475df"/>
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" transform="translate(12 12) scale(1.67)" stroke="white" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>
}
export function Logo({ className, markClassName, name = "BoltHub Mail", hideWhenEmbedded = false }: { className?: string; markClassName?: string; name?: string; hideWhenEmbedded?: boolean }) {
  const [embedded, setEmbedded] = useState(false)
  useEffect(() => { setEmbedded(window.parent !== window) }, [])
  if (hideWhenEmbedded && embedded) return null
  const displayName = name === "Dispatch" ? "BoltHub Mail" : name
  return <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}><LogoMark className={markClassName} title={displayName}/><span className="text-[15px] leading-none">{displayName}</span></span>
}
