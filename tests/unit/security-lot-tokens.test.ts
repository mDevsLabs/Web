import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const dbUserRow = {
  is_blocked: false,
  token_version: 0,
};

const sqlMock = vi.fn(async (strings: TemplateStringsArray) => {
  const sql = strings.join("?");
  if (sql.includes("token_blacklist")) {
    return [];
  }
  return [dbUserRow];
});

vi.mock("@neondatabase/serverless", () => ({
  neon: () => sqlMock,
}));

import {
  createChatUnlockToken,
  isChatUnlockConfigured,
  verifyChatUnlockToken,
} from "@/lib/chat/unlock-token";
import { verifyMaiSessionToken } from "@/lib/site/session-auth";
import {
  getJwtSecret,
  verifyToken,
} from "@/lib/vibe/server/api/backend/config";
import { issueSseStreamToken } from "@/lib/vibe/server/api/backend/realtime";
import { mintLocalVibeToken } from "@/lib/vibe/server/api/local-auth";

vi.mock("@/lib/vibe/server/identity", () => ({
  resolveVibeIdentity: vi.fn(async () => ({
    tier: "Plus",
    userId: "42",
    username: "alice",
  })),
}));

const VALID_SECRET = "test-secret-32-bytes-minimum-len!";

describe("F-09 — verifyToken Vibe refuse les jetons hors contexte (SSE, algo, iss/aud)", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.MAI_JWT_SECRET = VALID_SECRET;
    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/mai";
    sqlMock.mockClear();
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("refuse un jeton SSE (typ: sse_stream) sur l'API Vibe standard", async () => {
    const sseToken = await issueSseStreamToken("42");
    expect(sseToken).toBeTruthy();

    await expect(verifyToken(sseToken as string)).rejects.toThrow();
  });

  it("refuse un jeton signé sans issuer/audience/type Vibe valides", async () => {
    const foreignToken = await new SignJWT({ sub: "42" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(VALID_SECRET));

    await expect(verifyToken(foreignToken)).rejects.toThrow();
  });

  it("accepte un jeton local Vibe émis par mintLocalVibeToken", async () => {
    const minted = await mintLocalVibeToken();
    expect(minted).not.toBeNull();
    const payload = await verifyToken(minted?.token as string);
    expect(payload.sub).toBe("42");
  });

  it("A-07 : refuse JWT_SECRET en repli en production dans getJwtSecret", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", "");
    vi.stubEnv("JWT_SECRET", VALID_SECRET);

    expect(() => getJwtSecret()).toThrow(/MAI_JWT_SECRET/);
  });

  it("A-07 : refuse un jeton Vibe sans sub (ou sub vide)", async () => {
    const noSubToken = await new SignJWT({ typ: "vibe_auth", ver: 0 })
      .setProtectedHeader({ alg: "HS256", typ: "vibe_auth" })
      .setIssuer("mai-vibe")
      .setAudience("mai-vibe-api")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(VALID_SECRET));

    await expect(verifyToken(noSubToken)).rejects.toThrow();

    const emptySubToken = await new SignJWT({
      sub: "   ",
      typ: "vibe_auth",
      ver: 0,
    })
      .setProtectedHeader({ alg: "HS256", typ: "vibe_auth" })
      .setIssuer("mai-vibe")
      .setAudience("mai-vibe-api")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(VALID_SECRET));

    await expect(verifyToken(emptySubToken)).rejects.toThrow();
  });

  it("A-07 : refuse un jeton Vibe avec un ver non numérique (fail-closed)", async () => {
    const badVerToken = await new SignJWT({
      sub: "42",
      typ: "vibe_auth",
      ver: "not-a-number",
    })
      .setProtectedHeader({ alg: "HS256", typ: "vibe_auth" })
      .setIssuer("mai-vibe")
      .setAudience("mai-vibe-api")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(VALID_SECRET));

    await expect(verifyToken(badVerToken)).rejects.toThrow(
      /Token Vibe invalide/
    );
  });
});

describe("F-10 — jeton de déverrouillage PIN : secret >= 32 octets, pas de JWT_SECRET en prod, HKDF", () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("refuse un secret de moins de 32 octets", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MAI_JWT_SECRET", "court");
    vi.stubEnv("JWT_SECRET", "");

    expect(isChatUnlockConfigured()).toBe(false);
    expect(
      await createChatUnlockToken({
        chatId: "chat-1",
        pinVersion: 1,
        userId: "user-1",
      })
    ).toBeNull();
  });

  it("refuse JWT_SECRET seul en production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", "");
    vi.stubEnv("JWT_SECRET", VALID_SECRET);

    expect(isChatUnlockConfigured()).toBe(false);
    expect(
      await createChatUnlockToken({
        chatId: "chat-1",
        pinVersion: 1,
        userId: "user-1",
      })
    ).toBeNull();
  });

  it("isole cryptographiquement la clé de déverrouillage via HKDF (rejette le secret brut)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", VALID_SECRET);

    const forgedWithRawSecret = await new SignJWT({
      cid: "chat-1",
      pinv: 1,
      uid: "user-1",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setAudience("mai-chat-unlock")
      .setIssuedAt()
      .setExpirationTime("12h")
      .sign(new TextEncoder().encode(VALID_SECRET));

    expect(
      await verifyChatUnlockToken({
        chatId: "chat-1",
        pinVersion: 1,
        token: forgedWithRawSecret,
        userId: "user-1",
      })
    ).toBe(false);
  });
});

describe("F-25 — verifyMaiSessionToken borne exp - iat <= 7 jours", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.MAI_JWT_SECRET = VALID_SECRET;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("rejette un JWT valide dont exp - iat dépasse 7 jours (ex. 30 jours)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const thirtyDaysToken = await new SignJWT({
      jti: "jti-long-lived",
      sub: "user-1",
      tier: "Max",
      typ: "JWT",
      ver: 0,
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("mai")
      .setAudience(["mai-web", "apps/site"])
      .setIssuedAt(now)
      .setExpirationTime(now + 30 * 24 * 60 * 60)
      .sign(new TextEncoder().encode(VALID_SECRET));

    expect(await verifyMaiSessionToken(thirtyDaysToken)).toBeNull();
  });
});
