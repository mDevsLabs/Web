import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markMaiSessionRevoked } from "@/lib/auth/session";
import { MAI_SESSION_COOKIE } from "@/lib/constants";
import {
  authenticateSession,
  resolveSessionIdentity,
  resolveSessionIdentityStrict,
  verifyMaiSessionToken,
} from "@/lib/site/session-auth";

/**
 * Ces tests sont hermétiques : aucune requête sortante n'est effectuée vers une
 * API distante supprimée. Neon est l'autorité stricte ; la signature HS256
 * locale est validée sans réveiller /usage.
 */

describe("Authentification Site — resolveSessionIdentity et authenticateSession", () => {
  const secretKey = "test_super_secret_mai_jwt_32_bytes_len!";
  const secretBytes = new TextEncoder().encode(secretKey);
  const originalEnvSecret = process.env.MAI_JWT_SECRET;

  beforeEach(() => {
    process.env.MAI_JWT_SECRET = secretKey;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.MAI_JWT_SECRET = originalEnvSecret;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function makeToken(sub: string, tier = "Pro"): Promise<string> {
    // Claims de session EXIGÉS par le vérificateur : sans `iss`/`aud`/`typ`,
    // un jeton d'un autre usage (SSE signé avec le même secret) passait pour
    // une session.
    return new SignJWT({ jti: `jti-${sub}`, sub, tier, typ: "JWT", ver: 0 })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("mai")
      .setAudience(["mai-web", "apps/site"])
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 3600)
      .sign(secretBytes);
  }

  function stubUsageResponse(user: Record<string, unknown>) {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(user), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("authentifie un token JWT HS256 valide localement sans appel réseau (/usage supprimé)", async () => {
    const token = await makeToken("user_local_456", "Pro");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const identity = await resolveSessionIdentity(token);
    expect(identity).not.toBeNull();
    expect(identity?.userId).toBe("user_local_456");
    expect(identity?.tier).toBe("Pro");
    expect(fetchMock).not.toHaveBeenCalled();

    // En mode strict sans Neon disponible, la résolution échoue fermé (null).
    const strictIdentity = await resolveSessionIdentityStrict(token);
    expect(strictIdentity).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const req = new NextRequest("https://localhost/api/site/test", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const authResult = await authenticateSession(req);
    expect(authResult.ok).toBe(true);
    if (authResult.ok) {
      expect(authResult.identity.userId).toBe("user_local_456");
      expect(authResult.identity.tier).toBe("Pro");
    }
  });

  it("refuse définitivement un token révoqué même si sa signature locale est valide", async () => {
    const token = await makeToken("user_revoked_1", "Max");
    expect(await verifyMaiSessionToken(token)).not.toBeNull();

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    markMaiSessionRevoked(token, 60_000);

    expect(await resolveSessionIdentity(token)).toBeNull();
    expect(await resolveSessionIdentityStrict(token)).toBeNull();

    const req = new NextRequest("https://localhost/api/site/test", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const authResult = await authenticateSession(req);
    expect(authResult.ok).toBe(false);
    if (!authResult.ok) {
      expect(authResult.response.status).toBe(401);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepte la signature locale valide en mode non strict quand l'autorité base est indisponible", async () => {
    const token = await makeToken("user_offline_1", "Plus");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const identity = await resolveSessionIdentity(token);
    expect(identity).not.toBeNull();
    expect(identity?.userId).toBe("user_offline_1");
    expect(identity?.tier).toBe("Plus");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retourne null et 401 pour un token invalide, sans aucun appel réseau", async () => {
    delete process.env.MAI_JWT_SECRET;

    const invalidToken = `completely_invalid_garbage_token_${Math.random()}`;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const identity = await resolveSessionIdentity(invalidToken);
    expect(identity).toBeNull();

    const req = new NextRequest("https://localhost/api/site/test", {
      headers: { Authorization: `Bearer ${invalidToken}` },
    });
    const authResult = await authenticateSession(req);
    expect(authResult.ok).toBe(false);
    if (!authResult.ok) {
      expect(authResult.response.status).toBe(401);
      const body = await authResult.response.json();
      expect(body.error?.code).toBe("unauthorized");
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retourne null et 401 en l'absence totale de session (aucun token)", async () => {
    const identity = await resolveSessionIdentity(null);
    expect(identity).toBeNull();

    const emptyIdentity = await resolveSessionIdentity("");
    expect(emptyIdentity).toBeNull();

    const req = new NextRequest("https://localhost/api/site/test");
    const authResult = await authenticateSession(req);
    expect(authResult.ok).toBe(false);
    if (!authResult.ok) {
      expect(authResult.response.status).toBe(401);
    }
  });

  it("lit le cookie mai_session signé localement sans promouvoir un en-tête ni appeler /usage", async () => {
    const token = await makeToken("user_cookie_1", "Max");
    const fetchMock = stubUsageResponse({
      id: "user_cookie_1",
      limit: 100_000_000,
      tier: "Max",
      tokensUsed: 0,
      username: "cookie",
    });

    const req = new NextRequest("https://localhost/api/site/test", {
      headers: { cookie: `${MAI_SESSION_COOKIE}=${token}` },
    });
    const authResult = await authenticateSession(req);
    expect(authResult.ok).toBe(true);
    if (authResult.ok) {
      expect(authResult.identity.userId).toBe("user_cookie_1");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
