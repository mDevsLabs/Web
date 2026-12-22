import { createHash, createHmac, timingSafeEqual } from "node:crypto"

/**
 * Vérification côté serveur local des requêtes signées par le relais serveur mAI
 * (SEC-2 : HMAC-SHA256 + fenêtre temporelle ±60 s + anti-rejeu de nonces).
 */

const TIMESTAMP_WINDOW_MS = 60_000
const MAX_NONCES = 10_000

export class LocalRelayVerifier {
  private readonly seen = new Map<string, number>()
  private revoked = false

  constructor(private readonly relaySecret: string) {}

  revoke(): void {
    this.revoked = true
    this.seen.clear()
  }

  isRevoked(): boolean {
    return this.revoked
  }

  verify(input: {
    readonly method: string
    readonly path: string
    readonly body: string
    readonly timestampHeader?: string
    readonly nonceHeader?: string
    readonly signatureHeader?: string
    readonly nowMs?: number
  }): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
    if (this.revoked) {
      return { ok: false, reason: "Appareil révoqué : accès distant coupé." }
    }
    const nowMs = input.nowMs ?? Date.now()
    const timestampMs = Number(input.timestampHeader)
    const nonce = (input.nonceHeader ?? "").trim()
    const signature = (input.signatureHeader ?? "").trim()

    if (!Number.isFinite(timestampMs) || Math.abs(nowMs - timestampMs) > TIMESTAMP_WINDOW_MS) {
      return { ok: false, reason: "Horodatage hors fenêtre anti-rejeu." }
    }
    if (nonce.length < 12 || nonce.length > 128) {
      return { ok: false, reason: "Nonce absent ou invalide." }
    }
    const existing = this.seen.get(nonce)
    if (existing !== undefined && existing > nowMs) {
      return { ok: false, reason: "Rejeu de nonce détecté." }
    }

    const bodySha256 = createHash("sha256").update(input.body, "utf8").digest("hex")
    const canonical = [input.method.toUpperCase(), input.path, String(timestampMs), nonce, bodySha256].join("\n")
    const expected = createHmac("sha256", this.relaySecret).update(canonical, "utf8").digest("base64url")
    const actualBuf = Buffer.from(signature, "utf8")
    const expectedBuf = Buffer.from(expected, "utf8")
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      return { ok: false, reason: "Signature de relais serveur invalide." }
    }

    if (this.seen.size >= MAX_NONCES) {
      for (const [k, exp] of this.seen) {
        if (exp <= nowMs) this.seen.delete(k)
      }
      if (this.seen.size >= MAX_NONCES) {
        const oldest = this.seen.keys().next().value as string | undefined
        if (oldest) this.seen.delete(oldest)
      }
    }
    this.seen.set(nonce, nowMs + TIMESTAMP_WINDOW_MS * 2)
    return { ok: true }
  }
}
