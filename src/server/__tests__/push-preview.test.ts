import { describe, expect, it } from "vitest"
import { encryptPushPreview, validPreviewKeys } from "../push-preview"

describe("Web Push preview encryption", () => {
  it("matches the RFC 8291 section 5 known-answer vector", () => {
    const keys = {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    }
    expect(validPreviewKeys(keys)).toBe(true)
    const result = encryptPushPreview("When I grow up, I want to be a watermelon", keys,
      Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
      Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"))
    expect(result.toString("base64url")).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")
  })
  it("rejects invalid browser keys", () => {
    expect(validPreviewKeys({ p256dh: "bad", auth: "bad" })).toBe(false)
  })
})
