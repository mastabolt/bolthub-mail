import "server-only"
import { createECDH, createPrivateKey, sign } from "node:crypto"
import { hmac } from "@/server/crypto"
import { getAppUrl } from "@/server/env"
import { encryptPushPreview, type PushPreviewKeys } from "./push-preview"

/** VAPID (RFC 8292). Stable device subscription key derived from the same
 * persistent master secret shared between app and worker, never exposed. */
function keys() {
  const ec = createECDH("prime256v1")
  for (let i = 0; ; i++) {
    try {
      ec.setPrivateKey(Buffer.from(hmac("boltmail-vapid-v1:" + i, "web-push"), "hex"))
      break
    } catch { /* Extremely rare out-of-range P-256 scalar: derive another. */ }
  }
  const pub = ec.getPublicKey(undefined, "uncompressed")
  const d = ec.getPrivateKey()
  const privateKey = createPrivateKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"),
    y: pub.subarray(33, 65).toString("base64url"),
    d: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url"),
  } })
  return { publicKey: pub.toString("base64url"), privateKey }
}
let cached: ReturnType<typeof keys> | undefined
const getKeys = () => (cached ??= keys())
export const pushPublicKey = () => getKeys().publicKey

/** Do not send server requests to arbitrary subscriber-controlled hosts. */
export function validPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash || endpoint.length > 2048) return false
    return (u.hostname === "fcm.googleapis.com" && u.pathname.startsWith("/fcm/send/")) ||
      (u.hostname === "updates.push.services.mozilla.com" && u.pathname.startsWith("/wpush/")) ||
      (u.hostname === "web.push.apple.com" && u.pathname.length > 1)
  } catch { return false }
}

/** Generic alerts remain payloadless; opted-in preview content is encrypted for the browser. */
export async function sendMailPush(endpoint: string, preview?: { keys: PushPreviewKeys; sender: string; subject: string }): Promise<number> {
  if (!validPushEndpoint(endpoint)) throw new Error("Unsupported web push endpoint")
  const { publicKey, privateKey } = getKeys()
  const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url")
  const jwt = b64({ typ: "JWT", alg: "ES256" }) + "." + b64({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600,
    sub: new URL(getAppUrl()).origin,
  })
  const signature = sign("sha256", Buffer.from(jwt), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")
  const body = preview ? encryptPushPreview(JSON.stringify({ sender: preview.sender, subject: preview.subject }), preview.keys) : undefined
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "vapid t=" + jwt + "." + signature + ", k=" + publicKey, TTL: "300", Urgency: "normal", ...(body ? { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" } : {}) },
    ...(body ? { body: new Uint8Array(body) } : {}),
  })
  await response.body?.cancel().catch(() => {})
  return response.status
}
