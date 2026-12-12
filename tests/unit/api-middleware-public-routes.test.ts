import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

/**
 * Frontière d'authentification du middleware backend (`api-middleware.ts`).
 *
 * Trois défauts corrigés ici, et figés par ces tests :
 *  - `isPublicRoute` était un préfixe sans méthode : `POST /v1/posts` passait
 *    sans identité, et `/searchXYZ` héritait de `/search` ;
 *  - une clé épuisée sur une route publique laissait `userId`/`userPlan` dans
 *    le contexte, si bien que le handler s'exécutait avec le forfait complet ;
 *  - un JWT valide sans `sub` franchissait la garde 401 avec `userId = null`.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");

type MiddlewareModule = {
  isPublicApiRoute: (pathname: string, method: string) => boolean;
  registerMiddleware: (app: { use: unknown }, database?: () => unknown) => void;
};

function loadMiddleware(stubs: Record<string, unknown>): MiddlewareModule {
  const source = readFileSync(path.join(ROOT, "api-middleware.ts"), "utf8");
  const { code } = transformSync(source, {
    format: "cjs",
    loader: "ts",
    sourcefile: "api-middleware.ts",
    target: "es2022",
  });
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  runInNewContext(code, {
    console: { error: () => undefined, warn: () => undefined },
    exports: mod.exports,
    module: mod,
    require: (name: string) => {
      if (!Object.hasOwn(stubs, name)) {
        throw new Error(`Dépendance non stubbée : ${name}`);
      }
      return stubs[name];
    },
  });
  return mod.exports as unknown as MiddlewareModule;
}

function baseStubs(
  overrides: {
    config?: Record<string, unknown>;
    quota?: Record<string, unknown>;
  } = {}
) {
  return {
    "./api-quota.ts": {
      releaseApiRequestQuota: vi.fn(),
      reserveApiQuotaOrRefuse: vi.fn(),
      shouldReleaseQuota: () => false,
      ...overrides.quota,
    },
    "./auth-revocation.ts": {
      AccountBlockedError: class AccountBlockedError extends Error {},
      AccountNotFoundError: class AccountNotFoundError extends Error {},
      AuthAuthorityUnavailableError: class AuthAuthorityUnavailableError extends Error {},
    },
    "./config.ts": {
      getDb: () => vi.fn().mockResolvedValue([]),
      getTierRequestLimit: () => 500,
      getUserQuotaBoost: async () => 0,
      getWeekData: () => ({
        nextResetIso: "2026-12-14T00:00:00.000Z",
        weekStartStr: "2026-12-07",
      }),
      normalizeTier: (tier: string) => tier || "Free",
      rateLimitShared: async () => true,
      verifyToken: async () => ({ sub: "1", tier: "Plus" }),
      ...overrides.config,
    },
  };
}

function context(
  pathname: string,
  method = "GET",
  headers: Record<string, string> = {}
) {
  const store = new Map<string, unknown>();
  return {
    json: (body: unknown, status = 200) => ({ body, status }),
    req: {
      header: (name: string) => headers[name.toLowerCase()],
      method,
      path: pathname,
      query: () => undefined,
    },
    res: { status: 200 },
    set: (key: string, value: unknown) => store.set(key, value),
    get: (key: string) => store.get(key),
    store,
  };
}

describe("Middleware backend — routes publiques par méthode", () => {
  const { isPublicApiRoute } = loadMiddleware(baseStubs());

  it("n'expose QUE la lecture des ressources publiques", () => {
    expect(isPublicApiRoute("/v1/posts", "GET")).toBe(true);
    expect(isPublicApiRoute("/v1/posts", "HEAD")).toBe(true);
    expect(isPublicApiRoute("/v1/posts", "POST")).toBe(false);
    expect(isPublicApiRoute("/v1/posts/123", "DELETE")).toBe(false);
    expect(isPublicApiRoute("/v1/profiles", "PATCH")).toBe(false);
    expect(isPublicApiRoute("/v1/feed", "POST")).toBe(false);
  });

  it("n'accepte pas un préfixe sans délimiteur", () => {
    expect(isPublicApiRoute("/searchXYZ", "GET")).toBe(false);
    expect(isPublicApiRoute("/v1/searchXYZ", "GET")).toBe(false);
    expect(isPublicApiRoute("/v1/postsXYZ", "GET")).toBe(false);
    expect(isPublicApiRoute("/search", "GET")).toBe(true);
    expect(isPublicApiRoute("/v1/search", "GET")).toBe(true);
    expect(isPublicApiRoute("/v1/search/deep", "GET")).toBe(true);
  });

  it("garde les points d'authentification publics, toutes méthodes", () => {
    expect(isPublicApiRoute("/v1/login", "POST")).toBe(true);
    expect(isPublicApiRoute("/v1/register", "POST")).toBe(true);
    expect(isPublicApiRoute("/v1/verify-login", "POST")).toBe(true);
  });
});

describe("Middleware backend — garde d'identité", () => {
  it("refuse POST /v1/posts sans authentification", async () => {
    const { registerMiddleware } = loadMiddleware(baseStubs());
    const use = vi.fn();
    registerMiddleware({ use });
    const middleware = use.mock.calls[0][1];
    const next = vi.fn();
    const response = await middleware(context("/v1/posts", "POST"), next);
    expect(response.status).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("refuse un JWT sans `sub`", async () => {
    const { registerMiddleware } = loadMiddleware(
      baseStubs({ config: { verifyToken: async () => ({ tier: "Plus" }) } })
    );
    const use = vi.fn();
    registerMiddleware({ use });
    const middleware = use.mock.calls[0][1];
    const next = vi.fn();
    const response = await middleware(
      context("/v1/chat/completions", "POST", {
        authorization: "Bearer jeton",
      }),
      next
    );
    expect(response.status).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("efface l'identité quand une clé épuisée retombe en accès public", async () => {
    const sql = vi.fn().mockResolvedValue([
      {
        api_key: "mai-max-abc",
        is_active: true,
        u_id: "42",
        user_blocked: false,
        user_tier: "Max",
      },
    ]);
    const { registerMiddleware } = loadMiddleware(
      baseStubs({
        config: { getDb: () => sql },
        quota: {
          reserveApiQuotaOrRefuse: vi.fn(async () => ({
            limit: 7500,
            status: "key_exhausted",
            used: 7500,
          })),
        },
      })
    );
    const use = vi.fn();
    registerMiddleware({ use }, () => sql);
    const middleware = use.mock.calls[0][1];
    const next = vi.fn();
    const c = context("/v1/posts", "GET", {
      authorization: "Bearer mai-max-abc",
    });

    await middleware(c, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(c.store.get("userId")).toBeNull();
    expect(c.store.get("userPlan")).toBe("Free");
    expect(c.store.get("apiKey")).toBeNull();
    expect(c.store.get("matchedApiKey")).toBeNull();
  });
});
