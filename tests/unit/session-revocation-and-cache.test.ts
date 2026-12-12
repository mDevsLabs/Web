/**
 * Tests unitaires — Modification 6 : révocation de session distribuée Redis,
 * verrou Redis de réplication des notifications et revalidation de cache Next.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redisStore = new Map<string, string>();
const revalidateTagMock = vi.fn();

const mockRedis = {
  mGet: vi.fn(async (keys: string[]) =>
    keys.map((key) => redisStore.get(key) ?? null)
  ),
  set: vi.fn(
    async (
      key: string,
      value: string,
      options?: { EX?: number; NX?: boolean }
    ) => {
      if (options?.NX && redisStore.has(key)) {
        return null;
      }
      redisStore.set(key, value);
      return "OK";
    }
  ),
};

vi.mock("server-only", () => ({}));

vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () => mockRedis),
}));

// L'état du compte est une AUTRE autorité (Neon) : ici on teste Redis. En
// VITEST hermétique il est indisponible, et le fail-closed (M-05) refuserait
// la session avant même de consulter la révocation.
vi.mock("@/lib/auth/account-state", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/auth/account-state")>();
  return { ...actual, evaluateSessionAuthority: async () => "ok" };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    delete: vi.fn(),
    get: vi.fn(() => undefined),
  })),
}));

const SECRET = "redis-revocation-test-secret-32-bytes!";

function signJwt(claims: Record<string, unknown>) {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    aud: ["mai-web"],
    iss: "mai",
    jti: `jti-${String(claims.id || claims.sub || "test")}`,
    typ: "JWT",
    ver: 0,
    ...claims,
  });
  const sig = createHmac("sha256", SECRET)
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${sig}`;
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  redisStore.clear();
  revalidateTagMock.mockReset();
  mockRedis.set.mockClear();
  mockRedis.mGet.mockClear();
  process.env = {
    ...ORIGINAL_ENV,
    CRON_SECRET: "admin-cron-secret",
    MAI_JWT_SECRET: SECRET,
    REDIS_URL: "redis://localhost:6379",
  };
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("Révocation distribuée Redis et revalidation cache", () => {
  it("refuse un jeton HS256 valide dès qu'il est révoqué dans Redis", async () => {
    const token = signJwt({
      email: "user@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000) - 60,
      id: "user-redis-1",
      tier: "Pro",
    });

    const { revokeTokenInRedis } = await import(
      "@/lib/auth/session-revocation"
    );
    const { resolveMaiSession } = await import("@/lib/auth/session");

    // Avant révocation : résolution locale OK.
    const valid = await resolveMaiSession(token);
    expect(valid.status).toBe("ok");

    // Révocation sur une autre instance -> refus immédiat même avec un cache mémoire neuf.
    await revokeTokenInRedis(token);
    vi.resetModules();
    const { resolveMaiSession: resolveFresh } = await import(
      "@/lib/auth/session"
    );
    const revoked = await resolveFresh(token);
    expect(revoked.status).toBe("refused");
  });

  it("refuse un jeton dont iat précède une révocation globale utilisateur Redis", async () => {
    const iatSeconds = Math.floor(Date.now() / 1000) - 120;
    const token = signJwt({
      email: "user2@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: iatSeconds,
      id: "user-revoked-all",
      tier: "Max",
    });

    const { revokeUserSessionsInRedis } = await import(
      "@/lib/auth/session-revocation"
    );
    const { resolveMaiSession } = await import("@/lib/auth/session");

    await revokeUserSessionsInRedis("user-revoked-all");
    const result = await resolveMaiSession(token);
    expect(result.status).toBe("refused");
  });

  it("rejette /api/admin/cache/revalidate sans secret et invalide les tags autorisés avec secret", async () => {
    const { POST } = await import("@/app/api/admin/cache/revalidate/route");

    const unauthRes = await POST(
      new Request("https://mai.example.com/api/admin/cache/revalidate", {
        body: JSON.stringify({ tags: ["models"] }),
        method: "POST",
      })
    );
    expect(unauthRes.status).toBe(401);
    expect(revalidateTagMock).not.toHaveBeenCalled();

    const authRes = await POST(
      new Request("https://mai.example.com/api/admin/cache/revalidate", {
        body: JSON.stringify({ tags: ["models", "plugins"] }),
        headers: { Authorization: "Bearer admin-cron-secret" },
        method: "POST",
      })
    );
    expect(authRes.status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledWith("models", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("plugins", { expire: 0 });
  });
});
