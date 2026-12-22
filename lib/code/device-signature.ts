import { createHash, createHmac, timingSafeEqual, verify } from "node:crypto";
import {
  REMOTE_NONCE_CACHE_MAX_ENTRIES,
  REMOTE_REQUEST_TIMESTAMP_WINDOW_MS,
} from "./bridge-config";

/**
 * Vérification cryptographique des appareils CLI (Ed25519) et signature
 * anti-rejeu des commandes serveur mAI ↔ appareil (SEC-2).
 */

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  const normalized = publicKeyPem.trim();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function buildSignedCanonicalPayload(params: {
  method: string;
  path: string;
  timestampMs: number;
  nonce: string;
  bodySha256: string;
}): string {
  return [
    params.method.toUpperCase(),
    params.path,
    String(params.timestampMs),
    params.nonce,
    params.bodySha256,
  ].join("\n");
}

export function sha256Hex(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * Vérifie une signature Ed25519 émise par la clé privée d'un appareil CLI.
 */
export function verifyDeviceEd25519Signature(params: {
  publicKeyPem: string;
  payload: string;
  signatureBase64: string;
}): boolean {
  try {
    const signature = Buffer.from(params.signatureBase64, "base64");
    return verify(
      null,
      Buffer.from(params.payload, "utf8"),
      params.publicKeyPem,
      signature
    );
  } catch {
    return false;
  }
}

/**
 * Signe une requête serveur mAI → appareil via HMAC-SHA256 avec le secret de
 * relais propre à l'appareil (jamais transmis au navigateur).
 */
export function signRelayRequest(params: {
  relaySecret: string;
  method: string;
  path: string;
  body: string;
  timestampMs: number;
  nonce: string;
}): {
  signature: string;
  headers: Record<string, string>;
} {
  const bodySha256 = sha256Hex(params.body);
  const canonical = buildSignedCanonicalPayload({
    bodySha256,
    method: params.method,
    nonce: params.nonce,
    path: params.path,
    timestampMs: params.timestampMs,
  });
  const signature = createHmac("sha256", params.relaySecret)
    .update(canonical, "utf8")
    .digest("base64url");
  return {
    headers: {
      "X-Mai-Body-Sha256": bodySha256,
      "X-Mai-Nonce": params.nonce,
      "X-Mai-Relay-Signature": signature,
      "X-Mai-Timestamp": String(params.timestampMs),
    },
    signature,
  };
}

/**
 * Cache anti-rejeu borné en RAM (fenêtre temporelle ±60 s).
 */
export class RemoteNonceReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly windowMs: number;
  private readonly maxEntries: number;

  constructor(
    windowMs = REMOTE_REQUEST_TIMESTAMP_WINDOW_MS,
    maxEntries = REMOTE_NONCE_CACHE_MAX_ENTRIES
  ) {
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
  }

  consume(
    scopeKey: string,
    nonce: string,
    timestampMs: number,
    nowMs = Date.now()
  ): { ok: true } | { ok: false; reason: string } {
    if (!nonce || nonce.length < 12 || nonce.length > 128) {
      return { ok: false, reason: "Nonce manquant ou invalide." };
    }
    if (!Number.isFinite(timestampMs)) {
      return { ok: false, reason: "Horodatage invalide." };
    }
    if (Math.abs(nowMs - timestampMs) > this.windowMs) {
      return {
        ok: false,
        reason: "Requête expirée (hors fenêtre temporelle anti-rejeu).",
      };
    }

    // Purge paresseuse des nonces expirés pour borner l'empreinte mémoire.
    if (this.seen.size >= this.maxEntries) {
      for (const [key, expiresAt] of this.seen) {
        if (expiresAt <= nowMs) {
          this.seen.delete(key);
        }
      }
      if (this.seen.size >= this.maxEntries) {
        const oldest = this.seen.keys().next().value as string | undefined;
        if (oldest) {
          this.seen.delete(oldest);
        }
      }
    }

    const composite = `${scopeKey}:${nonce}`;
    const existingExpiry = this.seen.get(composite);
    if (existingExpiry !== undefined && existingExpiry > nowMs) {
      return { ok: false, reason: "Rejeu de nonce détecté et bloqué." };
    }

    this.seen.set(composite, nowMs + this.windowMs * 2);
    return { ok: true };
  }
}

export function verifyRelayRequest(params: {
  relaySecret: string;
  method: string;
  path: string;
  body: string;
  timestampMs: number;
  nonce: string;
  signature: string;
  replayGuard: RemoteNonceReplayGuard;
  scopeKey: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  const replay = params.replayGuard.consume(
    params.scopeKey,
    params.nonce,
    params.timestampMs,
    params.nowMs
  );
  if (!replay.ok) {
    return replay;
  }
  const expected = signRelayRequest({
    body: params.body,
    method: params.method,
    nonce: params.nonce,
    path: params.path,
    relaySecret: params.relaySecret,
    timestampMs: params.timestampMs,
  }).signature;

  const actualBuf = Buffer.from(params.signature, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return { ok: false, reason: "Signature de relais invalide." };
  }
  return { ok: true };
}
