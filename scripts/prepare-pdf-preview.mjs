import { cp, mkdir } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const require = createRequire(import.meta.url)
const root = dirname(require.resolve("pdfjs-dist/package.json"))
const target = "public/pdf-preview-v6-5-438"
await mkdir(target, { recursive: true })
await cp(join(root, "build/pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"))
for (const directory of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  await cp(join(root, directory), join(target, directory), { recursive: true })
}
