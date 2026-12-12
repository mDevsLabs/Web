import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SECRET = "revocation-hardening-secret-32bytes!";

function signSessionJwt(claims: Record<string, unknown> = {}): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    aud: ["mai-web"],
    email: "alice@example.com",
    exp: now + 3600,
    iat: now - 30,
    id: "42",
    iss: "mai",
    jti: `jti-${Math.random().toString(36).slice(2)}`,
    sub: "42",
    tier: "Plus",
    typ: "JWT",
    ver: 0,
    ...claims,
  });
  const sig = createHmac("sha256", SECRET)
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${sig}`;
}

describe("F-11 & F-20 — révocation Redis prioritaire / fail-closed et zéro JWT brut en SQL", () => {
  const prevEnv = { ...process.env };
  const redisStore = new Map<string, string>();
  let redisThrows = false;
  const capturedSqlParams: unknown[] = [];

  const mockRedis = {
    isReady: true,
    mGet: vi.fn(async (keys: string[]) => {
      if (redisThrows) {
        throw new Error("Redis ECONNRESET");
      }
      return keys.map((k) => redisStore.get(k) ?? null);
    }),
    set: vi.fn(async (key: string, val: string) => {
      if (redisThrows) {
        throw new Error("Redis ECONNRESET");
      }
      redisStore.set(key, val);
      return "OK";
    }),
  };

  beforeEach(() => {
    vi.resetModules();
    redisStore.clear();
    redisThrows = false;
    capturedSqlParams.length = 0;
    process.env = {
      ...prevEnv,
      DATABASE_URL: "postgres://user:pass@localhost:5432/mai",
      MAI_JWT_SECRET: SECRET,
      REDIS_URL: "redis://localhost:6379",
      TEST_WITH_REAL_DB: "1",
    };

    vi.doMock("@/lib/cache/redis-client", () => ({
      getRedisClient: vi.fn(async () => (redisThrows ? null : mockRedis)),
    }));
    vi.doMock("next/headers", () => ({
      cookies: vi.fn(async () => ({
        delete: vi.fn(),
        get: vi.fn(() => undefined),
      })),
    }));
    vi.doMock("@/lib/auth/account-state", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/auth/account-state")>();
      return {
        ...actual,
        evaluateSessionAuthority: vi.fn(async () => "ok"),
      };
    });
    vi.doMock("@/lib/db/queries", () => ({
      dbReady: vi.fn(async () => undefined),
      getRawClient: () => {
        const fn = async (
          _strings: TemplateStringsArray,
          ...values: unknown[]
        ) => {
          capturedSqlParams.push(...values);
          return [
            {
              avatar_url: null,
              email: "alice@example.com",
              id: "42",
              is_blocked: false,
              phone: "",
              revoked: false,
              tier: "Plus",
              token_version: 0,
              tokens_used: 0,
              username: "alice",
            },
          ];
        };
        return fn;
      },
    }));
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.restoreAllMocks();
  });

  it("F-11 : un jeton déjà en cache mémoire local est rejeté immédiatement après révocation Redis", {
    timeout: 15_000,
  }, async () => {
    const token = signSessionJwt({ jti: "jti-cache-race" });
    const { revokeTokenInRedis } = await import(
      "@/lib/auth/session-revocation"
    );
    const { resolveMaiSession } = await import("@/lib/auth/session");

    // 1. Remplit le cache mémoire 60 s (`userCache`).
    const first = await resolveMaiSession(token);
    expect(first.status).toBe("ok");

    // 2. Révoqué dans Redis (par une autre instance).
    await revokeTokenInRedis(token);

    // 3. Dans la même instance, le cache positif ne doit pas masquer Redis.
    const second = await resolveMaiSession(token);
    expect(second.status).toBe("refused");
  });

  it("F-11 : en panne Redis avec REDIS_URL configuré, ne passe pas en fail-open sur le fast-path", async () => {
    const token = signSessionJwt({ jti: "jti-redis-down" });
    // Simuler une indisponibilité Redis (et pas de DB disponible pour fast-path).
    vi.doMock("@/lib/db/queries", () => ({
      dbReady: vi.fn(async () => undefined),
      getRawClient: () => null,
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("upstream unreachable");
      })
    );

    const { resolveMaiSession, resolveMaiSessionStrict } = await import(
      "@/lib/auth/session"
    );

    redisThrows = true;

    const strictRes = await resolveMaiSessionStrict(token);
    expect(strictRes.status).toBe("unreachable");

    const fastRes = await resolveMaiSession(token);
    expect(fastRes.status).toBe("unreachable");
  });

  it("F-20 : resolveUserFromDb (session.ts) ne transmet jamais le JWT brut en paramètre SQL", async () => {
    const token = signSessionJwt({ jti: "jti-no-raw-sql" });
    const { resolveMaiSessionStrict } = await import("@/lib/auth/session");

    const res = await resolveMaiSessionStrict(token);
    expect(res.status).toBe("ok");
    expect(capturedSqlParams.length).toBeGreaterThan(0);
    expect(capturedSqlParams).not.toContain(token);
  });

  it("F-20 : verifyToken (Vibe config.ts) ne transmet jamais le JWT brut en paramètre SQL", async () => {
    const vibeParams: unknown[] = [];
    vi.doMock("@neondatabase/serverless", () => ({
      neon:
        () =>
        async (_strings: TemplateStringsArray, ...values: unknown[]) => {
          vibeParams.push(...values);
          return [];
        },
    }));

    const { signToken, verifyToken } = await import(
      "@/lib/vibe/server/api/backend/config"
    );
    const vibeToken = await signToken({
      exp: Math.floor(Date.now() / 1000) + 60,
      sub: "42",
      tier: "Plus",
    });

    await verifyToken(vibeToken).catch(() => null);
    expect(vibeParams.length).toBeGreaterThan(0);
    expect(vibeParams).not.toContain(vibeToken);
  });
});
