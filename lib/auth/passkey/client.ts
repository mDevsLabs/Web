/**
 * Helpers WebAuthn côté navigateur (sans import `server-only`).
 *
 * Encapsule les conversions `base64url ↔ ArrayBuffer`, les appels natifs
 * `navigator.credentials.create` / `get` et la traduction des erreurs DOM en
 * messages clairs en français.
 */

export type SerializedRegistrationOptions = {
  attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria;
  challenge: string;
  excludeCredentials: Array<{
    id: string;
    transports?: AuthenticatorTransport[];
    type: "public-key";
  }>;
  pubKeyCredParams: Array<{ alg: number; type: "public-key" }>;
  rp: { id: string; name: string };
  timeout: number;
  user: { displayName: string; id: string; name: string };
};

export type SerializedAuthenticationOptions = {
  allowCredentials: Array<{
    id: string;
    transports?: AuthenticatorTransport[];
    type: "public-key";
  }>;
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: UserVerificationRequirement;
};

export type SerializedRegistrationCredential = {
  id: string;
  rawId: string;
  response: {
    attestationObject: string;
    clientDataJSON: string;
    transports?: string[];
  };
  type: "public-key";
};

export type SerializedAuthenticationCredential = {
  id: string;
  rawId: string;
  response: {
    authenticatorData: string;
    clientDataJSON: string;
    signature: string;
    userHandle: string | null;
  };
  type: "public-key";
};

export function isPasskeySupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

export function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding =
    padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const binary = window.atob(padded + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/[=]+$/g, "");
}

/** Propose un nom lisible par défaut selon l'appareil courant. */
export function suggestPasskeyName(): string {
  if (typeof navigator === "undefined") {
    return "Clé d'accès";
  }
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
  if (/Android/i.test(ua)) return "Appareil Android";
  if (/Windows/i.test(ua)) return "PC Windows";
  if (/Linux/i.test(ua)) return "Ordinateur Linux";
  return "Cet appareil";
}

export function describePasskeyClientError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError":
        return "La vérification par clé d'accès a été annulée ou a expiré.";
      case "InvalidStateError":
        return "Cette clé d'accès est déjà enregistrée sur votre compte.";
      case "NotSupportedError":
        return "Votre navigateur ou appareil ne prend pas en charge ce type de clé d'accès.";
      case "SecurityError":
        return "L'utilisation des clés d'accès requiert un contexte sécurisé (HTTPS).";
      case "AbortError":
        return "L'opération a été interrompue.";
      default:
        return "Impossible d'utiliser la clé d'accès sur cet appareil.";
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Impossible d'utiliser la clé d'accès sur cet appareil.";
}

const VALID_TRANSPORTS = new Set([
  "ble",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
]);

export async function createPasskeyCredential(
  options: SerializedRegistrationOptions
): Promise<SerializedRegistrationCredential> {
  if (!isPasskeySupported()) {
    throw new Error(
      "Les clés d'accès (WebAuthn) ne sont pas prises en charge par ce navigateur."
    );
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    attestation: options.attestation,
    authenticatorSelection: options.authenticatorSelection,
    challenge: base64UrlToUint8Array(options.challenge),
    excludeCredentials: options.excludeCredentials.map((cred) => ({
      id: base64UrlToUint8Array(cred.id),
      ...(cred.transports ? { transports: cred.transports } : {}),
      type: "public-key",
    })),
    pubKeyCredParams: options.pubKeyCredParams,
    rp: options.rp,
    timeout: options.timeout,
    user: {
      displayName: options.user.displayName,
      id: base64UrlToUint8Array(options.user.id),
      name: options.user.name,
    },
  };

  const created = await navigator.credentials.create({ publicKey });
  if (!(created instanceof PublicKeyCredential)) {
    throw new Error("Aucune clé d'accès n'a été créée.");
  }
  const response = created.response as AuthenticatorAttestationResponse;
  const rawTransports =
    typeof response.getTransports === "function"
      ? response.getTransports()
      : [];
  const transports = rawTransports.filter((t) => VALID_TRANSPORTS.has(t));

  return {
    id: created.id,
    rawId: arrayBufferToBase64Url(created.rawId),
    response: {
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      ...(transports.length > 0 ? { transports } : {}),
    },
    type: "public-key",
  };
}

export async function getPasskeyAssertion(
  options: SerializedAuthenticationOptions
): Promise<SerializedAuthenticationCredential> {
  if (!isPasskeySupported()) {
    throw new Error(
      "Les clés d'accès (WebAuthn) ne sont pas prises en charge par ce navigateur."
    );
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    allowCredentials: options.allowCredentials.map((cred) => ({
      id: base64UrlToUint8Array(cred.id),
      ...(cred.transports ? { transports: cred.transports } : {}),
      type: "public-key",
    })),
    challenge: base64UrlToUint8Array(options.challenge),
    rpId: options.rpId,
    timeout: options.timeout,
    userVerification: options.userVerification,
  };

  const assertion = await navigator.credentials.get({ publicKey });
  if (!(assertion instanceof PublicKeyCredential)) {
    throw new Error("Aucune clé d'accès n'a été sélectionnée.");
  }
  const response = assertion.response as AuthenticatorAssertionResponse;

  return {
    id: assertion.id,
    rawId: arrayBufferToBase64Url(assertion.rawId),
    response: {
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle
        ? arrayBufferToBase64Url(response.userHandle)
        : null,
    },
    type: "public-key",
  };
}
