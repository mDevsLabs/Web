import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  createSign,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { safeExternalUrl } from "@/lib/web/ssrf";

/**
 * Primitives pures Web Push (RFC 8292 VAPID ES256 + RFC 8291 chiffrement
 * `aes128gcm`) en `node:crypto` natif, sans dépendance externe.
 */

export type ValidatedPushSubscription = {
  endpoint: string;
  keys: {
    auth: string;
    p256dh: string;
  };
};

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

function encodeBase64Url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/[=]+$/g, "");
}

/**
 * Valide une PushSubscription soumise par le navigateur :
 * - endpoint HTTPS public non privé (SSRF bloqué) ;
 * - clé p256dh P-256 non compressée (65 octets, préfixe 0x04) ;
 * - secret auth de 16 octets.
 */
export function validatePushSubscriptionInput(raw: unknown):
  | { ok: true; subscription: ValidatedPushSubscription }
  | {
      ok: false;
      message: string;
    } {
  if (!raw || typeof raw !== "object") {
    return { message: "Souscription push invalide.", ok: false };
  }
  const obj = raw as Record<string, unknown>;
  const endpointRaw =
    typeof obj.endpoint === "string" ? obj.endpoint.trim() : "";
  if (!endpointRaw || endpointRaw.length > 2048) {
    return { message: "Endpoint push manquant ou trop long.", ok: false };
  }

  const checked = safeExternalUrl(endpointRaw);
  if (!("url" in checked) || checked.url.protocol !== "https:") {
    return {
      message: "Endpoint push refusé : HTTPS public obligatoire.",
      ok: false,
    };
  }
  const parsedUrl = checked.url;

  const keysObj =
    obj.keys && typeof obj.keys === "object"
      ? (obj.keys as Record<string, unknown>)
      : null;
  const p256dh =
    typeof keysObj?.p256dh === "string" ? keysObj.p256dh.trim() : "";
  const auth = typeof keysObj?.auth === "string" ? keysObj.auth.trim() : "";

  if (!p256dh || !auth) {
    return { message: "Clés de chiffrement push manquantes.", ok: false };
  }

  const p256dhBytes = decodeBase64Url(p256dh);
  const authBytes = decodeBase64Url(auth);
  if (p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04) {
    return { message: "Clé publique p256dh invalide.", ok: false };
  }
  if (authBytes.length !== 16) {
    return { message: "Secret d'authentification push invalide.", ok: false };
  }

  return {
    ok: true,
    subscription: {
      endpoint: parsedUrl.toString(),
      keys: {
        auth: encodeBase64Url(authBytes),
        p256dh: encodeBase64Url(p256dhBytes),
      },
    },
  };
}

/**
 * Construit un en-tête `Authorization: vapid t=<jwt>, k=<pub>` conforme RFC 8292.
 */
export function buildVapidAuthorizationHeader(params: {
  endpoint: string;
  nowSeconds?: number;
  privateKeyBase64Url: string;
  publicKeyBase64Url: string;
  subject: string;
}): string {
  const origin = new URL(params.endpoint).origin;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = now + 12 * 3600;

  const headerB64 = encodeBase64Url(
    Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT" }), "utf8")
  );
  const payloadB64 = encodeBase64Url(
    Buffer.from(
      JSON.stringify({ aud: origin, exp, sub: params.subject }),
      "utf8"
    )
  );
  const signingInput = `${headerB64}.${payloadB64}`;

  const pubBytes = decodeBase64Url(params.publicKeyBase64Url);
  const privBytes = decodeBase64Url(params.privateKeyBase64Url);
  if (
    pubBytes.length !== 65 ||
    pubBytes[0] !== 0x04 ||
    privBytes.length !== 32
  ) {
    throw new Error("Paire de clés VAPID P-256 invalide.");
  }

  const x = encodeBase64Url(pubBytes.subarray(1, 33));
  const y = encodeBase64Url(pubBytes.subarray(33, 65));
  const d = encodeBase64Url(privBytes);

  const privateKey = createPrivateKey({
    format: "jwk",
    key: { crv: "P-256", d, kty: "EC", x, y },
  });

  const signer = createSign("SHA256");
  signer.update(signingInput);
  const signature = signer.sign({
    dsaEncoding: "ieee-p1363",
    key: privateKey,
  });

  return `vapid t=${signingInput}.${encodeBase64Url(signature)}, k=${params.publicKeyBase64Url}`;
}

/**
 * Chiffre une charge utile Web Push au format RFC 8291 (`aes128gcm`).
 */
export function encryptWebPushPayload(params: {
  authBase64Url: string;
  p256dhBase64Url: string;
  payload: string | Buffer;
}): Buffer {
  const clientPublicKey = decodeBase64Url(params.p256dhBase64Url);
  const authSecret = decodeBase64Url(params.authBase64Url);
  const plaintext = Buffer.isBuffer(params.payload)
    ? params.payload
    : Buffer.from(params.payload, "utf8");

  const serverEcdh = createECDH("prime256v1");
  serverEcdh.generateKeys();
  const serverPublicKey = serverEcdh.getPublicKey();
  const sharedSecret = serverEcdh.computeSecret(clientPublicKey);

  const salt = randomBytes(16);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    clientPublicKey,
    serverPublicKey,
  ]);
  const ikm = Buffer.from(
    hkdfSync("sha256", sharedSecret, authSecret, keyInfo, 32)
  );
  const cek = Buffer.from(
    hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0", "utf8"),
      16
    )
  );
  const nonce = Buffer.from(
    hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: nonce\0", "utf8"),
      12
    )
  );

  // Délimiteur de dernier enregistrement RFC 8188 (0x02).
  const padded = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(padded), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // En-tête aes128gcm : salt (16) || rs (4, 4096) || idlen (1, 65) || keyid (65)
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096, 0);
  const header = Buffer.concat([
    salt,
    recordSize,
    Buffer.from([serverPublicKey.length]),
    serverPublicKey,
  ]);

  return Buffer.concat([header, encrypted, authTag]);
}

/** Résume un endpoint pour la journalisation sans jamais exposer le jeton d'URL. */
export function redactPushEndpoint(endpoint: string): string {
  try {
    const parsed = new URL(endpoint);
    const hash = createHash("sha256")
      .update(endpoint)
      .digest("hex")
      .slice(0, 10);
    return `${parsed.origin}/…#${hash}`;
  } catch {
    return "endpoint-invalide";
  }
}
