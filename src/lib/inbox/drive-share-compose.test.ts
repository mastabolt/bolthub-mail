import { describe, expect, it } from "vitest"
import { buildDriveShareCompose } from "./drive-share-compose"

describe("Drive share Classic compose", () => {
  it("prefills one recipient, subject, escaped text and the original Drive link", () => {
    const result = buildDriveShareCompose({ to: "coworker@example.test", subject: "Shared from BoltDrive: fixture.pdf", body: "A <file>\nhttps://drive.bolthub.net/s/example?foo=1&bar=2" })
    expect(result?.to?.[0].email).toBe("coworker@example.test")
    expect(result?.subject).toBe("Shared from BoltDrive: fixture.pdf")
    expect(result?.html).toContain("A &lt;file&gt;<br>")
    expect(result?.html).toContain('href="https://drive.bolthub.net/s/example?foo=1&amp;bar=2"')
  })
  it("rejects invalid and multi-recipient requests and never inserts raw HTML", () => {
    expect(buildDriveShareCompose({ to: "bad", subject: "test", body: "test" })).toBeNull()
    expect(buildDriveShareCompose({ to: "one@example.test, two@example.test", subject: "test", body: "test" })).toBeNull()
    expect(buildDriveShareCompose({ to: "one@example.test", subject: "test", body: '<script>alert(1)</script>\nhttps://external.example/a' })?.html).not.toContain("<script>")
  })
})
