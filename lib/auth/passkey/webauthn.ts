import "server-only";

import {
  constants,
  createHash,
  createPublicKey,
  type JsonWebKeyInput,
  verify as verifySignature,
} from "node:crypto";
import { timingSafeCompare } from "@/lib/security/timing";
import { type CborValue, decodeCbor, decodeCborPrefix } from "./cbor";

/**
 * Moteur de vérification WebAuthn (W3C Level 2/3) côté serveur en TypeScript
 * pur avec `node:crypto`.
 *
 * Prend en charge les algorithmes COSE standards utilisés par les plateformes
 * actuelles (Touch ID / Face ID, Windows Hello, Android Passkeys, 1Password,
 * Bitwarden, YubiKey) : ES256 (-7), ES384 (-35), ES512 (-36), EdDSA (-8),
 * RS256 (-257).
 */

export const SUPPORTED_COSE_ALGORITHMS = [-7, -8, -257, -35, -36] as const;
export type SupportedCoseAlgorithm = (typeof SUPPORTED_COSE_ALGORITHMS)[number];

const AUTH_DATA_MIN_LENGTH = 37;
const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_BE = 0x08;
const FLAG_BS = 0x10;
const FLAG_AT = 0x40;

export type ParsedAuthenticatorData = {
  attestedCredentialData?: {
    aaguid: string;
    cosePublicKeyBytes: Buffer;
    credentialId: Buffer;
  };
  flags: {
    at: boolean;
    be: boolean;
    bs: boolean;
    up: boolean;
    uv: boolean;
  };
  rpIdHash: Buffer;
  signCount: number;
};

export type VerifiedPasskeyRegistration = {
  aaguid: string | null;
  algorithm: SupportedCoseAlgorithm;
  backedUp: boolean;
  counter: number;
  credentialId: string;
  deviceType: "multiDevice" | "singleDevice";
  publicKeySpki: string;
  userVerified: boolean;
};

export type VerifiedPasskeyAuthentication = {
  nextCounter: number;
  userVerified: boolean;
};

export class WebAuthnVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebAuthnVerificationError";
  }
}

export function decodeBase64Url(input: string): Buffer {
  const clean = input.trim();
  if (!clean || !/^[A-Za-z0-9_-]+={0,2}$/.test(clean)) {
    throw new WebAuthnVerificationError("Encodage base64url invalide.");
  }
  return Buffer.from(clean, "base64url");
}

export function encodeBase64Url(buf: Uint8Array): string {
  return Buffer.from(buf).toString("base64url");
}

function sha256(data: string | Uint8Array): Buffer {
  return createHash("sha256").update(data).digest();
}

function formatAaguid(bytes: Uint8Array): string {
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function normalizeEcCoordinate(
  bytes: Uint8Array,
  expectedLength: number
): Buffer {
  if (bytes.length === expectedLength) {
    return Buffer.from(bytes);
  }
  if (bytes.length < expectedLength) {
    const padded = Buffer.alloc(expectedLength);
    Buffer.from(bytes).copy(padded, expectedLength - bytes.length);
    return padded;
  }
  // Certains encodeurs incluent un octet nul de signe en tête.
  const trimmed = Buffer.from(bytes);
  let start = 0;
  while (trimmed.length - start > expectedLength && trimmed[start] === 0) {
    start += 1;
  }
  if (trimmed.length - start !== expectedLength) {
    throw new WebAuthnVerificationError(
      "Coordonnée de clé publique EC de taille invalide."
    );
  }
  return trimmed.subarray(start);
}

function isCborMap(value: CborValue): value is Map<number | string, CborValue> {
  return value instanceof Map;
}

/**
 * Convertit une clé publique COSE_Key (RFC 9052 / 9053) en clé SPKI DER
 * encodée en base64url, prête pour `node:crypto` `createPublicKey`.
 */
export function parseCosePublicKeyToSpki(coseBytes: Uint8Array): {
  algorithm: SupportedCoseAlgorithm;
  publicKeySpki: string;
} {
  const decoded = decodeCborPrefix(coseBytes, 0).value;
  if (!isCborMap(decoded)) {
    throw new WebAuthnVerificationError(
      "Clé publique COSE invalide (dictionnaire attendu)."
    );
  }

  const kty = decoded.get(1);
  const alg = decoded.get(3);

  if (typeof kty !== "number" || typeof alg !== "number") {
    throw new WebAuthnVerificationError(
      "Paramètres kty/alg manquants dans la clé COSE."
    );
  }

  let jwk: JsonWebKeyInput["key"];
  let algorithm: SupportedCoseAlgorithm;

  // kty = 2 : EC2 (ES256, ES384, ES512)
  if (kty === 2) {
    const crv = decoded.get(-1);
    const x = decoded.get(-2);
    const y = decoded.get(-3);
    if (!(x instanceof Uint8Array && y instanceof Uint8Array)) {
      throw new WebAuthnVerificationError("Coordonnées EC2 manquantes.");
    }

    let crvName: "P-256" | "P-384" | "P-521";
    let coordLen: number;
    if (alg === -7 && crv === 1) {
      algorithm = -7;
      crvName = "P-256";
      coordLen = 32;
    } else if (alg === -35 && crv === 2) {
      algorithm = -35;
      crvName = "P-384";
      coordLen = 48;
    } else if (alg === -36 && crv === 3) {
      algorithm = -36;
      crvName = "P-521";
      coordLen = 66;
    } else {
      throw new WebAuthnVerificationError(
        `Algorithme ou courbe EC2 non supporté (alg=${alg}, crv=${String(crv)}).`
      );
    }

    jwk = {
      crv: crvName,
      kty: "EC",
      x: normalizeEcCoordinate(x, coordLen).toString("base64url"),
      y: normalizeEcCoordinate(y, coordLen).toString("base64url"),
    };
  } else if (kty === 3) {
    // kty = 3 : RSA (RS256)
    if (alg !== -257) {
      throw new WebAuthnVerificationError(
        `Algorithme RSA non supporté (${alg}).`
      );
    }
    const n = decoded.get(-1);
    const e = decoded.get(-2);
    if (!(n instanceof Uint8Array && e instanceof Uint8Array)) {
      throw new WebAuthnVerificationError("Paramètres RSA n/e manquants.");
    }
    if (n.length < 256) {
      throw new WebAuthnVerificationError(
        "Taille de clé RSA insuffisante (minimum 2048 bits)."
      );
    }
    algorithm = -257;
    jwk = {
      e: Buffer.from(e).toString("base64url"),
      kty: "RSA",
      n: Buffer.from(n).toString("base64url"),
    };
  } else if (kty === 1) {
    // kty = 1 : OKP (EdDSA / Ed25519)
    const crv = decoded.get(-1);
    const x = decoded.get(-2);
    if (alg !== -8 || crv !== 6 || !(x instanceof Uint8Array)) {
      throw new WebAuthnVerificationError(
        "Clé publique OKP non supportée (Ed25519 attendu)."
      );
    }
    if (x.length !== 32) {
      throw new WebAuthnVerificationError("Clé Ed25519 de longueur invalide.");
    }
    algorithm = -8;
    jwk = {
      crv: "Ed25519",
      kty: "OKP",
      x: Buffer.from(x).toString("base64url"),
    };
  } else {
    throw new WebAuthnVerificationError(
      `Type de clé COSE non supporté (kty=${kty}).`
    );
  }

  try {
    const keyObject = createPublicKey({ format: "jwk", key: jwk });
    const spkiDer = keyObject.export({ format: "der", type: "spki" });
    return {
      algorithm,
      publicKeySpki: Buffer.from(spkiDer).toString("base64url"),
    };
  } catch {
    throw new WebAuthnVerificationError(
      "Impossible d'importer la clé publique de l'authentificateur."
    );
  }
}

/** Analyse la structure binaire `authenticatorData` (WebAuthn §6.1). */
export function parseAuthenticatorData(
  authData: Uint8Array
): ParsedAuthenticatorData {
  if (authData.length < AUTH_DATA_MIN_LENGTH) {
    throw new WebAuthnVerificationError(
      "Données d'authentificateur trop courtes."
    );
  }

  const buf = Buffer.from(authData);
  const rpIdHash = buf.subarray(0, 32);
  const flagByte = buf[32];
  const signCount = buf.readUInt32BE(33);

  const flags = {
    at: (flagByte & FLAG_AT) !== 0,
    be: (flagByte & FLAG_BE) !== 0,
    bs: (flagByte & FLAG_BS) !== 0,
    up: (flagByte & FLAG_UP) !== 0,
    uv: (flagByte & FLAG_UV) !== 0,
  };

  let attestedCredentialData: ParsedAuthenticatorData["attestedCredentialData"];
  if (flags.at) {
    if (buf.length < AUTH_DATA_MIN_LENGTH + 18) {
      throw new WebAuthnVerificationError(
        "Données de credential attesté tronquées."
      );
    }
    const aaguid = formatAaguid(buf.subarray(37, 53));
    const credIdLen = buf.readUInt16BE(53);
    const credIdEnd = 55 + credIdLen;
    if (credIdLen === 0 || credIdEnd >= buf.length) {
      throw new WebAuthnVerificationError(
        "Identifiant de clé WebAuthn invalide."
      );
    }
    const credentialId = buf.subarray(55, credIdEnd);
    const cosePublicKeyBytes = buf.subarray(credIdEnd);
    attestedCredentialData = {
      aaguid,
      cosePublicKeyBytes,
      credentialId,
    };
  }

  return {
    ...(attestedCredentialData ? { attestedCredentialData } : {}),
    flags,
    rpIdHash,
    signCount,
  };
}

function verifyClientDataJson(params: {
  clientDataJSON: Buffer;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedType: "webauthn.create" | "webauthn.get";
}): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.clientDataJSON.toString("utf8"));
  } catch {
    throw new WebAuthnVerificationError("clientDataJSON malformé.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new WebAuthnVerificationError("clientDataJSON invalide.");
  }

  const data = parsed as {
    challenge?: unknown;
    crossOrigin?: unknown;
    origin?: unknown;
    type?: unknown;
  };

  if (data.type !== params.expectedType) {
    throw new WebAuthnVerificationError("Type de cérémonie WebAuthn invalide.");
  }
  if (
    typeof data.challenge !== "string" ||
    !timingSafeCompare(data.challenge, params.expectedChallenge)
  ) {
    throw new WebAuthnVerificationError(
      "Le défi cryptographique ne correspond pas ou a expiré."
    );
  }
  if (typeof data.origin !== "string") {
    throw new WebAuthnVerificationError("Origine WebAuthn manquante.");
  }
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(data.origin).origin;
  } catch {
    throw new WebAuthnVerificationError("Origine WebAuthn invalide.");
  }
  if (!timingSafeCompare(parsedOrigin, params.expectedOrigin)) {
    throw new WebAuthnVerificationError("Origine WebAuthn non autorisée.");
  }
  if (data.crossOrigin === true) {
    throw new WebAuthnVerificationError(
      "Les appels WebAuthn cross-origin sont interdits."
    );
  }
}

/**
 * Vérifie une réponse d'enregistrement WebAuthn (`navigator.credentials.create`).
 */
export function verifyWebAuthnRegistration(params: {
  attestationObjectBase64Url: string;
  clientDataJSONBase64Url: string;
  credentialIdBase64Url: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  requireUserVerification?: boolean;
}): VerifiedPasskeyRegistration {
  const clientDataJSON = decodeBase64Url(params.clientDataJSONBase64Url);
  verifyClientDataJson({
    clientDataJSON,
    expectedChallenge: params.expectedChallenge,
    expectedOrigin: params.expectedOrigin,
    expectedType: "webauthn.create",
  });

  const attestationBytes = decodeBase64Url(params.attestationObjectBase64Url);
  const attestation = decodeCbor(attestationBytes);
  if (!isCborMap(attestation)) {
    throw new WebAuthnVerificationError("Objet d'attestation CBOR invalide.");
  }

  const rawAuthData = attestation.get("authData");
  if (!(rawAuthData instanceof Uint8Array)) {
    throw new WebAuthnVerificationError(
      "Champ authData absent de l'attestation."
    );
  }

  const parsedAuthData = parseAuthenticatorData(rawAuthData);
  const expectedRpIdHash = sha256(params.expectedRpId);
  if (
    !timingSafeCompare(
      parsedAuthData.rpIdHash.toString("hex"),
      expectedRpIdHash.toString("hex")
    )
  ) {
    throw new WebAuthnVerificationError("Domaine (rpIdHash) incohérent.");
  }

  if (!parsedAuthData.flags.up) {
    throw new WebAuthnVerificationError("Présence utilisateur non confirmée.");
  }
  if (params.requireUserVerification && !parsedAuthData.flags.uv) {
    throw new WebAuthnVerificationError(
      "Vérification biométrique ou PIN de l'appareil requise."
    );
  }
  if (!parsedAuthData.attestedCredentialData) {
    throw new WebAuthnVerificationError(
      "Aucune clé publique attestée dans la réponse."
    );
  }

  const attestedCredId = encodeBase64Url(
    parsedAuthData.attestedCredentialData.credentialId
  );
  if (!timingSafeCompare(attestedCredId, params.credentialIdBase64Url)) {
    throw new WebAuthnVerificationError(
      "L'identifiant de clé d'accès ne correspond pas à l'attestation."
    );
  }

  const { algorithm, publicKeySpki } = parseCosePublicKeyToSpki(
    parsedAuthData.attestedCredentialData.cosePublicKeyBytes
  );

  const aaguid =
    parsedAuthData.attestedCredentialData.aaguid ===
    "00000000-0000-0000-0000-000000000000"
      ? null
      : parsedAuthData.attestedCredentialData.aaguid;

  return {
    aaguid,
    algorithm,
    backedUp: parsedAuthData.flags.bs,
    counter: parsedAuthData.signCount,
    credentialId: attestedCredId,
    deviceType: parsedAuthData.flags.be ? "multiDevice" : "singleDevice",
    publicKeySpki,
    userVerified: parsedAuthData.flags.uv,
  };
}

/**
 * Vérifie une assertion d'authentification WebAuthn (`navigator.credentials.get`).
 */
export function verifyWebAuthnAuthentication(params: {
  algorithm: number;
  authenticatorDataBase64Url: string;
  clientDataJSONBase64Url: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  publicKeySpkiBase64Url: string;
  requireUserVerification?: boolean;
  signatureBase64Url: string;
  storedCounter: number;
}): VerifiedPasskeyAuthentication {
  const clientDataJSON = decodeBase64Url(params.clientDataJSONBase64Url);
  verifyClientDataJson({
    clientDataJSON,
    expectedChallenge: params.expectedChallenge,
    expectedOrigin: params.expectedOrigin,
    expectedType: "webauthn.get",
  });

  const authDataBytes = decodeBase64Url(params.authenticatorDataBase64Url);
  const parsedAuthData = parseAuthenticatorData(authDataBytes);

  const expectedRpIdHash = sha256(params.expectedRpId);
  if (
    !timingSafeCompare(
      parsedAuthData.rpIdHash.toString("hex"),
      expectedRpIdHash.toString("hex")
    )
  ) {
    throw new WebAuthnVerificationError("Domaine (rpIdHash) incohérent.");
  }

  if (!parsedAuthData.flags.up) {
    throw new WebAuthnVerificationError("Présence utilisateur non confirmée.");
  }
  if (params.requireUserVerification && !parsedAuthData.flags.uv) {
    throw new WebAuthnVerificationError(
      "Vérification biométrique ou code de l'appareil requise."
    );
  }

  // Anti-clonage (WebAuthn §7.2) : si un compteur non nul existe, il doit
  // progresser strictement. Les passkeys synchronisées gardent 0 → 0.
  if (
    (params.storedCounter > 0 || parsedAuthData.signCount > 0) &&
    parsedAuthData.signCount <= params.storedCounter
  ) {
    throw new WebAuthnVerificationError(
      "Anomalie de compteur détectée sur la clé d'accès."
    );
  }

  const signature = decodeBase64Url(params.signatureBase64Url);
  const publicKeyDer = decodeBase64Url(params.publicKeySpkiBase64Url);
  const publicKey = createPublicKey({
    format: "der",
    key: publicKeyDer,
    type: "spki",
  });

  const clientDataHash = sha256(clientDataJSON);
  const signedData = Buffer.concat([authDataBytes, clientDataHash]);

  let valid = false;
  if (params.algorithm === -7) {
    valid = verifySignature("sha256", signedData, publicKey, signature);
  } else if (params.algorithm === -35) {
    valid = verifySignature("sha384", signedData, publicKey, signature);
  } else if (params.algorithm === -36) {
    valid = verifySignature("sha512", signedData, publicKey, signature);
  } else if (params.algorithm === -257) {
    valid = verifySignature(
      "sha256",
      signedData,
      { key: publicKey, padding: constants.RSA_PKCS1_PADDING },
      signature
    );
  } else if (params.algorithm === -8) {
    valid = verifySignature(null, signedData, publicKey, signature);
  } else {
    throw new WebAuthnVerificationError(
      `Algorithme de signature non supporté (${params.algorithm}).`
    );
  }

  if (!valid) {
    throw new WebAuthnVerificationError(
      "Signature cryptographique de la clé d'accès invalide."
    );
  }

  return {
    nextCounter: parsedAuthData.signCount,
    userVerified: parsedAuthData.flags.uv,
  };
}
