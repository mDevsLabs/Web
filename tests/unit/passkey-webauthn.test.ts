import {
  constants,
  createHash,
  generateKeyPairSync,
  type KeyObject,
  sign as signData,
} from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { CborDecodeError, decodeCbor } from "@/lib/auth/passkey/cbor";
import {
  encodeBase64Url,
  verifyWebAuthnAuthentication,
  verifyWebAuthnRegistration,
  WebAuthnVerificationError,
} from "@/lib/auth/passkey/webauthn";

// ─── Encodeur CBOR minimal pour fabriquer des vecteurs WebAuthn réels ───────

function cborHead(major: number, length: number): Buffer {
  const prefix = major << 5;
  if (length < 24) {
    return Buffer.from([prefix | length]);
  }
  if (length < 256) {
    return Buffer.from([prefix | 24, length]);
  }
  const buf = Buffer.alloc(3);
  buf[0] = prefix | 25;
  buf.writeUInt16BE(length, 1);
  return buf;
}

function cborInt(n: number): Buffer {
  if (n >= 0) {
    return cborHead(0, n);
  }
  return cborHead(1, -1 - n);
}

function cborBytes(buf: Buffer): Buffer {
  return Buffer.concat([cborHead(2, buf.length), buf]);
}

function cborText(str: string): Buffer {
  const bytes = Buffer.from(str, "utf8");
  return Buffer.concat([cborHead(3, bytes.length), bytes]);
}

function cborMap(entries: [Buffer, Buffer][]): Buffer {
  return Buffer.concat([cborHead(5, entries.length), ...entries.flat()]);
}

function buildAttestationFixtures(params: {
  alg: -7 | -8 | -257;
  challenge: string;
  credId: Buffer;
  flags?: number;
  origin: string;
  rpId: string;
  signCount?: number;
}): {
  attestationObjectBase64Url: string;
  clientDataJSONBase64Url: string;
  credentialIdBase64Url: string;
  privateKey: KeyObject;
} {
  let privateKey: KeyObject;
  let coseKey: Buffer;

  if (params.alg === -7) {
    const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    privateKey = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    coseKey = cborMap([
      [cborInt(1), cborInt(2)], // kty = EC2
      [cborInt(3), cborInt(-7)], // alg = ES256
      [cborInt(-1), cborInt(1)], // crv = P-256
      [cborInt(-2), cborBytes(Buffer.from(String(jwk.x), "base64url"))],
      [cborInt(-3), cborBytes(Buffer.from(String(jwk.y), "base64url"))],
    ]);
  } else if (params.alg === -8) {
    const pair = generateKeyPairSync("ed25519");
    privateKey = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    coseKey = cborMap([
      [cborInt(1), cborInt(1)], // kty = OKP
      [cborInt(3), cborInt(-8)], // alg = EdDSA
      [cborInt(-1), cborInt(6)], // crv = Ed25519
      [cborInt(-2), cborBytes(Buffer.from(String(jwk.x), "base64url"))],
    ]);
  } else {
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    privateKey = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    coseKey = cborMap([
      [cborInt(1), cborInt(3)], // kty = RSA
      [cborInt(3), cborInt(-257)], // alg = RS256
      [cborInt(-1), cborBytes(Buffer.from(String(jwk.n), "base64url"))],
      [cborInt(-2), cborBytes(Buffer.from(String(jwk.e), "base64url"))],
    ]);
  }

  const rpIdHash = createHash("sha256").update(params.rpId).digest();
  // UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10) | AT (0x40)
  const flagsByte = Buffer.from([params.flags ?? 0x5d]);
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(params.signCount ?? 0, 0);
  const aaguid = Buffer.alloc(16, 0xaa);
  const credIdLen = Buffer.alloc(2);
  credIdLen.writeUInt16BE(params.credId.length, 0);

  const authData = Buffer.concat([
    rpIdHash,
    flagsByte,
    signCountBuf,
    aaguid,
    credIdLen,
    params.credId,
    coseKey,
  ]);

  const attestationObject = cborMap([
    [cborText("fmt"), cborText("none")],
    [cborText("attStmt"), cborMap([])],
    [cborText("authData"), cborBytes(authData)],
  ]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      challenge: params.challenge,
      crossOrigin: false,
      origin: params.origin,
      type: "webauthn.create",
    }),
    "utf8"
  );

  return {
    attestationObjectBase64Url: encodeBase64Url(attestationObject),
    clientDataJSONBase64Url: encodeBase64Url(clientDataJSON),
    credentialIdBase64Url: encodeBase64Url(params.credId),
    privateKey,
  };
}

function buildAssertionFixtures(params: {
  alg: -7 | -8 | -257;
  challenge: string;
  crossOrigin?: boolean;
  flags?: number;
  origin: string;
  privateKey: KeyObject;
  rpId: string;
  signCount?: number;
}): {
  authenticatorDataBase64Url: string;
  clientDataJSONBase64Url: string;
  signatureBase64Url: string;
} {
  const rpIdHash = createHash("sha256").update(params.rpId).digest();
  const flagsByte = Buffer.from([params.flags ?? 0x05]); // UP | UV
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(params.signCount ?? 0, 0);
  const authenticatorData = Buffer.concat([rpIdHash, flagsByte, signCountBuf]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      challenge: params.challenge,
      crossOrigin: params.crossOrigin ?? false,
      origin: params.origin,
      type: "webauthn.get",
    }),
    "utf8"
  );

  const clientDataHash = createHash("sha256").update(clientDataJSON).digest();
  const signedData = Buffer.concat([authenticatorData, clientDataHash]);

  let signature: Buffer;
  if (params.alg === -7) {
    signature = signData("sha256", signedData, params.privateKey);
  } else if (params.alg === -8) {
    signature = signData(null, signedData, params.privateKey);
  } else {
    signature = signData("sha256", signedData, {
      key: params.privateKey,
      padding: constants.RSA_PKCS1_PADDING,
    });
  }

  return {
    authenticatorDataBase64Url: encodeBase64Url(authenticatorData),
    clientDataJSONBase64Url: encodeBase64Url(clientDataJSON),
    signatureBase64Url: encodeBase64Url(signature),
  };
}

describe("Décodeur CBOR WebAuthn", () => {
  it("décode un dictionnaire CBOR valide avec entiers négatifs et octets", () => {
    const encoded = cborMap([
      [cborInt(1), cborInt(2)],
      [cborInt(-7), cborBytes(Buffer.from([1, 2, 3]))],
      [cborText("ok"), cborText("val")],
    ]);
    const decoded = decodeCbor(encoded);
    expect(decoded).toBeInstanceOf(Map);
    const map = decoded as Map<number | string, unknown>;
    expect(map.get(1)).toBe(2);
    expect(map.get("ok")).toBe("val");
    expect(Buffer.from(map.get(-7) as Uint8Array)).toEqual(
      Buffer.from([1, 2, 3])
    );
  });

  it("rejette un tampon CBOR tronqué", () => {
    expect(() => decodeCbor(Buffer.from([0x45, 0x01, 0x02]))).toThrow(
      CborDecodeError
    );
  });
});

describe("Vérification cryptographique WebAuthn (ES256, EdDSA, RS256)", () => {
  const origin = "https://m-ai.fr";
  const rpId = "m-ai.fr";
  const regChallenge = "defi-enregistrement-base64url-test";
  const authChallenge = "defi-authentification-base64url-test";

  for (const [label, alg] of [
    ["ES256 (P-256)", -7],
    ["EdDSA (Ed25519)", -8],
    ["RS256 (RSA 2048)", -257],
  ] as const) {
    it(`valide l'enregistrement et l'authentification ${label}`, () => {
      const credId = Buffer.from(`cred-${alg}-1234567890`);
      const reg = buildAttestationFixtures({
        alg,
        challenge: regChallenge,
        credId,
        origin,
        rpId,
      });

      const registered = verifyWebAuthnRegistration({
        attestationObjectBase64Url: reg.attestationObjectBase64Url,
        clientDataJSONBase64Url: reg.clientDataJSONBase64Url,
        credentialIdBase64Url: reg.credentialIdBase64Url,
        expectedChallenge: regChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        requireUserVerification: true,
      });

      expect(registered.algorithm).toBe(alg);
      expect(registered.credentialId).toBe(reg.credentialIdBase64Url);
      expect(registered.deviceType).toBe("multiDevice");
      expect(registered.backedUp).toBe(true);
      expect(registered.userVerified).toBe(true);

      const assertion = buildAssertionFixtures({
        alg,
        challenge: authChallenge,
        origin,
        privateKey: reg.privateKey,
        rpId,
        signCount: 0,
      });

      const verified = verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: assertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: assertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: assertion.signatureBase64Url,
        storedCounter: 0,
      });

      expect(verified.userVerified).toBe(true);
      expect(verified.nextCounter).toBe(0);
    });
  }

  it("refuse une origine différente, crossOrigin=true, mauvais défi, UV absent, compteur cloné ou signature altérée", () => {
    const credId = Buffer.from("cred-security-check");
    const reg = buildAttestationFixtures({
      alg: -7,
      challenge: regChallenge,
      credId,
      origin,
      rpId,
    });
    const registered = verifyWebAuthnRegistration({
      attestationObjectBase64Url: reg.attestationObjectBase64Url,
      clientDataJSONBase64Url: reg.clientDataJSONBase64Url,
      credentialIdBase64Url: reg.credentialIdBase64Url,
      expectedChallenge: regChallenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
      requireUserVerification: true,
    });

    const validAssertion = buildAssertionFixtures({
      alg: -7,
      challenge: authChallenge,
      origin,
      privateKey: reg.privateKey,
      rpId,
      signCount: 5,
    });

    // Mauvaise origine
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: validAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: validAssertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: "https://evil.example",
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: validAssertion.signatureBase64Url,
        storedCounter: 4,
      })
    ).toThrow(WebAuthnVerificationError);

    // Mauvais challenge
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: validAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: validAssertion.clientDataJSONBase64Url,
        expectedChallenge: "autre-defi",
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: validAssertion.signatureBase64Url,
        storedCounter: 4,
      })
    ).toThrow(WebAuthnVerificationError);

    // Compteur non croissant (clonage)
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: validAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: validAssertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: validAssertion.signatureBase64Url,
        storedCounter: 5,
      })
    ).toThrow(WebAuthnVerificationError);

    // UV manquant (flags = 0x01 uniquement UP)
    const noUvAssertion = buildAssertionFixtures({
      alg: -7,
      challenge: authChallenge,
      flags: 0x01,
      origin,
      privateKey: reg.privateKey,
      rpId,
      signCount: 6,
    });
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: noUvAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: noUvAssertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: noUvAssertion.signatureBase64Url,
        storedCounter: 5,
      })
    ).toThrow(WebAuthnVerificationError);

    // crossOrigin = true
    const crossOriginAssertion = buildAssertionFixtures({
      alg: -7,
      challenge: authChallenge,
      crossOrigin: true,
      origin,
      privateKey: reg.privateKey,
      rpId,
      signCount: 6,
    });
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url:
          crossOriginAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: crossOriginAssertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: crossOriginAssertion.signatureBase64Url,
        storedCounter: 5,
      })
    ).toThrow(WebAuthnVerificationError);

    // Signature altérée
    const tamperedSig = Buffer.from(
      validAssertion.signatureBase64Url,
      "base64url"
    );
    tamperedSig[tamperedSig.length - 1] ^= 0xff;
    expect(() =>
      verifyWebAuthnAuthentication({
        algorithm: registered.algorithm,
        authenticatorDataBase64Url: validAssertion.authenticatorDataBase64Url,
        clientDataJSONBase64Url: validAssertion.clientDataJSONBase64Url,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        publicKeySpkiBase64Url: registered.publicKeySpki,
        requireUserVerification: true,
        signatureBase64Url: encodeBase64Url(tamperedSig),
        storedCounter: 4,
      })
    ).toThrow(WebAuthnVerificationError);
  });
});

// ─── Tests des routes de gestion des clés d'accès dans Paramètres ───────────

const mockRequireSensitiveUser = vi.fn();
const mockHasLocalPassword = vi.fn();
const mockVerifyUserPasswordById = vi.fn();
const mockSetUserPasskeysEnabled = vi.fn();
const mockDeleteUserPasskey = vi.fn();
const mockEnforceApiRateLimit = vi.fn(async () => null);

vi.mock("@/lib/auth/require-user", () => ({
  requireSensitiveUser: () => mockRequireSensitiveUser(),
  requireUser: () => mockRequireSensitiveUser(),
  unauthorizedResponse: () => new Response("Unauthorized", { status: 401 }),
}));
vi.mock("@/lib/auth/oauth/repository", () => ({
  extractPgErrorInfo: () => ({}),
  hasLocalPassword: (id: string) => mockHasLocalPassword(id),
}));
vi.mock("@/lib/auth/server-auth", () => ({
  verifyUserPasswordById: (id: string, pwd: string) =>
    mockVerifyUserPasswordById(id, pwd),
}));
vi.mock("@/lib/auth/passkey/store", () => ({
  deleteUserPasskey: (p: unknown) => mockDeleteUserPasskey(p),
  renameUserPasskey: vi.fn(),
  setUserPasskeysEnabled: (id: string, enabled: boolean) =>
    mockSetUserPasskeysEnabled(id, enabled),
}));
vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: () => mockEnforceApiRateLimit(),
}));
vi.mock("@/lib/security/origine-confiance", () => ({
  refuserMutationCrossOrigin: () => null,
}));

import { DELETE as passkeyDeleteRoute } from "@/app/(auth)/api/auth/passkeys/[id]/route";
import { POST as passkeyToggleRoute } from "@/app/(auth)/api/auth/passkeys/toggle/route";

describe("Routes Paramètres — Clés d'accès protégées par mot de passe", () => {
  beforeEach(() => {
    mockRequireSensitiveUser.mockReset().mockResolvedValue({
      user: { email: "alice@exemple.fr", id: "user-alice" },
      userId: "user-alice",
    });
    mockHasLocalPassword.mockReset().mockResolvedValue(true);
    mockVerifyUserPasswordById.mockReset().mockResolvedValue(true);
    mockSetUserPasskeysEnabled.mockReset().mockResolvedValue({
      enabled: true,
      updatedAt: new Date().toISOString(),
    });
    mockDeleteUserPasskey.mockReset().mockResolvedValue(true);
  });

  it("refuse l'activation si le compte OAuth n'a pas de mot de passe local (403)", async () => {
    mockHasLocalPassword.mockResolvedValueOnce(false);
    const res = await passkeyToggleRoute(
      new Request("https://m-ai.fr/api/auth/passkeys/toggle", {
        body: JSON.stringify({ enabled: true, password: "AnyPassword123!" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(403);
    expect(mockSetUserPasskeysEnabled).not.toHaveBeenCalled();
  });

  it("refuse l'activation si le mot de passe actuel est incorrect (403)", async () => {
    mockVerifyUserPasswordById.mockResolvedValueOnce(false);
    const res = await passkeyToggleRoute(
      new Request("https://m-ai.fr/api/auth/passkeys/toggle", {
        body: JSON.stringify({ enabled: true, password: "MauvaisPassword" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(403);
    expect(mockSetUserPasskeysEnabled).not.toHaveBeenCalled();
  });

  it("active les clés d'accès après vérification du mot de passe actuel (200)", async () => {
    const res = await passkeyToggleRoute(
      new Request("https://m-ai.fr/api/auth/passkeys/toggle", {
        body: JSON.stringify({ enabled: true, password: "BonPassword123!" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(200);
    expect(mockSetUserPasskeysEnabled).toHaveBeenCalledWith("user-alice", true);
  });

  it("exige le mot de passe actuel pour supprimer une clé d'accès", async () => {
    mockVerifyUserPasswordById.mockResolvedValueOnce(false);
    const keyUuid = "11111111-1111-4111-8111-111111111111";
    const badRes = await passkeyDeleteRoute(
      new Request(`https://m-ai.fr/api/auth/passkeys/${keyUuid}`, {
        body: JSON.stringify({ password: "WrongPassword" }),
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: keyUuid }) }
    );
    expect(badRes.status).toBe(403);
    expect(mockDeleteUserPasskey).not.toHaveBeenCalled();

    mockVerifyUserPasswordById.mockResolvedValueOnce(true);
    const okRes = await passkeyDeleteRoute(
      new Request(`https://m-ai.fr/api/auth/passkeys/${keyUuid}`, {
        body: JSON.stringify({ password: "BonPassword123!" }),
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: keyUuid }) }
    );
    expect(okRes.status).toBe(200);
    expect(mockDeleteUserPasskey).toHaveBeenCalledWith({
      id: keyUuid,
      userId: "user-alice",
    });
  });
});
