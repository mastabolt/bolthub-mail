import { createECDH, createCipheriv, hkdfSync, randomBytes } from "node:crypto"

export type PushPreviewKeys = { p256dh: string; auth: string }

export function validPreviewKeys(keys: PushPreviewKeys): boolean {
  try {
    const pub = Buffer.from(keys.p256dh, "base64url")
    const auth = Buffer.from(keys.auth, "base64url")
    if (pub.length !== 65 || pub[0] !== 4 || auth.length !== 16) return false
    const ec = createECDH("prime256v1")
    ec.generateKeys()
    ec.computeSecret(pub)
    return true
  } catch { return false }
}

/** RFC 8291 / RFC 8188 single-record aes128gcm Web Push content encoding. */
export function encryptPushPreview(payload: string, keys: PushPreviewKeys, salt = randomBytes(16), senderPrivate?: Buffer): Buffer {
  const ua = Buffer.from(keys.p256dh, "base64url")
  const auth = Buffer.from(keys.auth, "base64url")
  if (ua.length !== 65 || ua[0] !== 4 || auth.length !== 16 || salt.length !== 16) throw new Error("Invalid push keys")
  const ec = createECDH("prime256v1")
  if (senderPrivate) ec.setPrivateKey(senderPrivate)
  else ec.generateKeys()
  const as = ec.getPublicKey(undefined, "uncompressed")
  const secret = ec.computeSecret(ua)
  const ikm = Buffer.from(hkdfSync("sha256", secret, auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua, as]), 32))
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16))
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12))
  const plain = Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])])
  if (plain.length + 16 > 3993) throw new Error("Push preview too large")
  const cipher = createCipheriv("aes-128-gcm", key, nonce)
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()])
  const header = Buffer.alloc(21)
  salt.copy(header)
  header.writeUInt32BE(4096, 16)
  header[20] = as.length
  return Buffer.concat([header, as, encrypted])
}
