/** Extract suggestions from the selected message only. No remote requests or quoted history. */
export function contactPhoneSuggestions(html: string): string[] {
  const source = html.slice(0, 250000)
    .replace(/<blockquote\b[\s\S]*?<\/blockquote\s*>/gi, " ")
    .replace(/<(?:script|style|head)\b[\s\S]*?<\/(?:script|style|head)\s*>/gi, " ")
    .split(/(?:<div[^>]*class=["'][^"']*(?:gmail_quote|yahoo_quoted)|<hr[^>]*id=["']?stopSpelling)/i)[0] || ""
  const found = new Map<string, string>()
  const add = (raw: string) => {
    const value = raw.trim().replace(/&nbsp;|&#160;/gi, " ").replace(/[ \t]+/g, " ")
    const digits = value.replace(/\D/g, "")
    if (digits.length < 7 || digits.length > 15 || /^(\d)\1+$/.test(digits)) return
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(value)) return
    if (!found.has(digits) && found.size < 8) found.set(digits, value)
  }
  for (const m of source.matchAll(/href\s*=\s*["']tel:([+\d(). \t-]{7,40})["']/gi)) add(m[1]!)
  const text = source.replace(/<\/?(?:br|p|div|tr|li|table)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .split(/\n\s*(?:On .{1,180}wrote:|From:|De:|[- ]*Original Message[- ]*|>)/i)[0] || ""
  for (const m of text.matchAll(/(?:\b(?:phone|telephone|tel|mobile|cell|office|call(?: us| me)?|téléphone|teléfono|telefono|celular|móvil|whatsapp)\b|(?:^|\s)[PCTM])\s*[:.\-]?\s*(\+?\(?\d[\d(). \t-]{5,35}\d)/gim)) add(m[1]!)
  // A clearly formatted number is a suggestion even with no phone label.
  for (const m of text.matchAll(/(?:^|[^\w\d])((?:\+\d{1,3}[ .-])?(?:\(\d{2,4}\)[ .-]?|\d{3}[ .-])\d{3}[ .-]\d{4})(?!\d)/gm)) add(m[1]!)
  return [...found.values()]
}
