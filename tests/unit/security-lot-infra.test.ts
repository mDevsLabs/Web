import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authorizeCronRequest,
  isDeployedRuntime,
} from "@/lib/security/cron-auth";

const LOCAL_SECRET = "local-secret-for-tests-at-least-32-bytes";

function signJwt(claims: Record<string, unknown>, secret: string): string {
  const head = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const data = `${head}.${body}`;
  const sig = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${sig}`;
}

describe("S-04 — résolution d'identité polymorphe gatée et ordonnée", () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("getUserQuotaBoost bloque les variantes héritées par défaut et impose ORDER BY exact-id en mode legacy", async () => {
    const { getUserQuotaBoost } = await import("@/lib/site/tiers");
    const queries: { sql: string; values: unknown[] }[] = [];

    const makeSql = (legacyRows: Record<string, unknown>[]) => {
      return (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sqlText = strings.join("?");
        queries.push({ sql: sqlText, values });
        if (sqlText.includes("FROM users")) {
          // Simule une base ordonnée où la ligne `id = '42'` gagne devant `username = '42'`.
          return Promise.resolve(legacyRows);
        }
        return Promise.resolve([{ total_boost: 25 }]);
      };
    };

    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    const boostDefault = await getUserQuotaBoost(makeSql([]), "42", "mai");
    expect(boostDefault).toBe(25);
    expect(queries.some((q) => q.sql.includes("FROM users"))).toBe(false);
    expect(queries[0]?.values).toEqual([["42"], "mai"]);

    queries.length = 0;
    process.env.CHAT_OWNER_LEGACY_MATCH = "true";
    const boostLegacy = await getUserQuotaBoost(
      makeSql([{ email: "real42@example.com", id: "42", username: "real42" }]),
      "42",
      "mai"
    );
    expect(boostLegacy).toBe(25);
    expect(queries[0]?.sql).toContain("ORDER BY (id::text = ?::text) DESC, id");
    expect(queries[1]?.values[0]).toEqual([
      "42",
      "real42@example.com",
      "real42",
    ]);
  });

  it("getGhostMemoryEnabled n'interroge que id::text par défaut et trie sur id::text exact en mode legacy", async () => {
    vi.resetModules();
    const captured: string[] = [];
    vi.doMock("@/lib/db/queries/connection", () => ({
      _rawClient: (strings: TemplateStringsArray) => {
        captured.push(strings.join("?"));
        return Promise.resolve([{ ghost_memory_enabled: true }]);
      },
      dbReady: async () => ({}),
    }));

    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    const { getGhostMemoryEnabled } = await import("@/lib/db/queries/memories");
    expect(await getGhostMemoryEnabled("42")).toBe(true);
    expect(captured[0]).not.toContain("LOWER(username)");

    captured.length = 0;
    process.env.CHAT_OWNER_LEGACY_MATCH = "true";
    expect(await getGhostMemoryEnabled("42")).toBe(true);
    expect(captured[0]).toContain("ORDER BY (id::text = ?::text) DESC, id");
  });
});

describe("S-06 — cache mémoire des jetons révoqués borné et zéro appel sur signature forgée", {
  timeout: 60_000,
}, () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("10 000 jetons forgés distincts laissent revokedTokens à 0 et déclenchent 0 appel réseau", async () => {
    vi.resetModules();
    process.env.MAI_API_URL = "https://mai.test";
    process.env.MAI_JWT_SECRET = LOCAL_SECRET;

    const cookieState = { current: "" };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    vi.doMock("next/headers", () => ({
      cookies: vi.fn(async () => ({
        get: (name: string) =>
          name === "mai_session_token"
            ? { value: cookieState.current }
            : undefined,
      })),
    }));
    vi.doMock("@/lib/auth/account-state", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/auth/account-state")>();
      return { ...actual, evaluateSessionAuthority: async () => "ok" };
    });

    const { getMaiUser, getRevokedTokensCacheSize } = await import(
      "@/lib/auth/session"
    );

    expect(getRevokedTokensCacheSize()).toBe(0);
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    for (let i = 0; i < 10_000; i++) {
      cookieState.current = signJwt(
        {
          aud: ["mai-web"],
          exp: futureExp,
          iat: futureExp - 3600,
          id: `forged-${i}`,
          iss: "mai",
          tier: "Max",
          typ: "JWT",
        },
        "forged-wrong-secret-0123456789abcdef0123"
      );
      const user = await getMaiUser();
      expect(user).toBeNull();
    }

    expect(getRevokedTokensCacheSize()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("plafonne strictement revokedTokens <= 5 000 en mode réplication distante sans secret local", async () => {
    vi.resetModules();
    process.env.MAI_API_URL = "https://mai.test";
    delete process.env.MAI_JWT_SECRET;

    const cookieState = { current: "" };
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ error: "revoked" }),
      ok: false,
      status: 401,
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    vi.doMock("next/headers", () => ({
      cookies: vi.fn(async () => ({
        get: (name: string) =>
          name === "mai_session_token"
            ? { value: cookieState.current }
            : undefined,
      })),
    }));
    vi.doMock("@/lib/auth/account-state", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/auth/account-state")>();
      return { ...actual, evaluateSessionAuthority: async () => "ok" };
    });

    const { getMaiUser, getRevokedTokensCacheSize } = await import(
      "@/lib/auth/session"
    );

    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const body = Buffer.from(JSON.stringify({ exp: futureExp })).toString(
      "base64url"
    );
    for (let i = 0; i < 5050; i++) {
      cookieState.current = `hdr.${body}.sig_${i}`;
      await getMaiUser();
    }

    expect(getRevokedTokensCacheSize()).toBeLessThanOrEqual(5000);
    expect(getRevokedTokensCacheSize()).toBeGreaterThan(4900);
  });
});

describe("S-07 — rate-limit IP du chat via getClientIp et TRUSTED_PROXY_COUNT", () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("ignore un x-real-ip falsifié et honore TRUSTED_PROXY_COUNT", async () => {
    vi.resetModules();
    const seenIps: string[] = [];
    vi.doMock("@/lib/ratelimit", () => ({
      RateLimitUnavailableError: class RateLimitUnavailableError extends Error {},
      checkIpRateLimit: async (ip: string) => {
        seenIps.push(ip);
      },
    }));

    const { enforceChatRateLimit } = await import("@/lib/chat/auth");

    // 1 proxy de confiance : l'entrée la plus à droite de XFF (client) prime sur x-real-ip.
    process.env.TRUSTED_PROXY_COUNT = "1";
    await enforceChatRateLimit(
      new Request("https://mai.test/api/chat", {
        headers: {
          "x-forwarded-for": "198.51.100.10, 203.0.113.77",
          "x-real-ip": "127.0.0.1",
        },
      }),
      "u-1"
    );
    expect(seenIps.at(-1)).toBe("203.0.113.77");

    // 2 proxys de confiance (ex. Cloudflare + Vercel) : l'avant-dernière entrée
    // de XFF est retenue, et x-real-ip falsifié est ignoré.
    process.env.TRUSTED_PROXY_COUNT = "2";
    await enforceChatRateLimit(
      new Request("https://mai.test/api/chat", {
        headers: {
          "x-forwarded-for": "198.51.100.99, 203.0.113.88, 10.0.0.2",
          "x-real-ip": "8.8.8.8",
        },
      }),
      "u-1"
    );
    expect(seenIps.at(-1)).toBe("203.0.113.88");
  });
});

describe("S-09 — confinement loopback strict pour Aperçu Dev et routes Cron", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/mai",
      MAI_DEV_PREVIEW: "true",
      NODE_ENV: "development",
    };
    delete process.env.VITEST;
    delete process.env.CI;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.MAI_DEV_BIND_HOST;
    delete process.env.MAI_DEV_PREVIEW_SECRET;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("refuse Host: localhost quand des en-têtes proxy ou --host 0.0.0.0 ou conteneur sont présents", async () => {
    const { isAllowedDevPreviewRequest, isDevPreviewEnabled } = await import(
      "@/lib/dev/preview"
    );

    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({ host: "localhost:3000" }),
      })
    ).toBe(true);

    // En-tête Forwarded ou X-Forwarded-Host non loopback -> refus
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({
          host: "localhost:3000",
          "x-forwarded-host": "evil.attacker.test",
        }),
      })
    ).toBe(false);
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({
          forwarded: "for=198.51.100.4;host=localhost",
          host: "localhost:3000",
        }),
      })
    ).toBe(false);
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({
          host: "localhost:3000",
          "x-real-ip": "203.0.113.5",
        }),
      })
    ).toBe(false);

    // Exposition LAN (--host 0.0.0.0) -> Aperçu Dev désactivé même avec Host: localhost
    process.env.MAI_DEV_BIND_HOST = "0.0.0.0";
    expect(isDevPreviewEnabled()).toBe(false);
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({ host: "localhost:3000" }),
      })
    ).toBe(false);
    delete process.env.MAI_DEV_BIND_HOST;

    // Marqueur de conteneur (CONTAINER/DOCKER_CONTAINER/K_SERVICE) -> refus
    process.env.DOCKER_CONTAINER = "1";
    expect(isDevPreviewEnabled()).toBe(false);
    delete process.env.DOCKER_CONTAINER;

    // Secret explicite MAI_DEV_PREVIEW_SECRET requis si configuré
    process.env.MAI_DEV_PREVIEW_SECRET = "dev-secret-local";
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({ host: "localhost:3000" }),
      })
    ).toBe(false);
    expect(
      isAllowedDevPreviewRequest({
        headers: new Headers({
          host: "localhost:3000",
          "x-mai-dev-preview-secret": "dev-secret-local",
        }),
      })
    ).toBe(true);
  });

  it("scripts/dev.mjs lie par défaut 127.0.0.1 sans argument --host", async () => {
    const { resolveDevLaunch } = await import("@/scripts/dev.mjs");
    expect(resolveDevLaunch([])).toEqual({
      boundHost: "127.0.0.1",
      forwardedArgs: ["--hostname", "127.0.0.1"],
    });
    expect(resolveDevLaunch(["--host"])).toEqual({
      boundHost: "0.0.0.0",
      forwardedArgs: ["--hostname", "0.0.0.0"],
    });
  });

  it("cron-auth est fail-closed sur NODE_ENV != development, conteneurs et Host: localhost relayé", () => {
    expect(isDeployedRuntime({ NODE_ENV: "production" })).toBe(true);
    expect(isDeployedRuntime({ NODE_ENV: "test" })).toBe(true);
    expect(isDeployedRuntime({})).toBe(true);
    expect(
      isDeployedRuntime({ DOCKER_CONTAINER: "1", NODE_ENV: "development" })
    ).toBe(true);
    expect(isDeployedRuntime({ NODE_ENV: "development" })).toBe(false);

    const envLocalBypass = {
      ALLOW_LOCAL_CRON_BYPASS: "true",
      NODE_ENV: "development",
    };

    expect(
      authorizeCronRequest(
        new Request("http://localhost:3000/api/cron/agent", {
          headers: { host: "localhost:3000" },
        }),
        envLocalBypass
      )
    ).toEqual({ ok: true });

    // Requête distante usurpant Host: localhost via x-forwarded-for ou x-forwarded-host -> refus
    expect(
      authorizeCronRequest(
        new Request("http://localhost:3000/api/cron/agent", {
          headers: {
            host: "localhost:3000",
            "x-forwarded-for": "198.51.100.42",
          },
        }),
        envLocalBypass
      )
    ).toEqual({ ok: false, reason: "bypass_refused" });

    expect(
      authorizeCronRequest(
        new Request("http://localhost:3000/api/cron/agent", {
          headers: {
            host: "localhost:3000",
            "x-forwarded-host": "evil.example.com",
          },
        }),
        envLocalBypass
      )
    ).toEqual({ ok: false, reason: "bypass_refused" });

    expect(
      authorizeCronRequest(
        new Request("http://localhost:3000/api/cron/agent", {
          headers: { host: "localhost:3000" },
        }),
        { ...envLocalBypass, MAI_DEV_BIND_HOST: "0.0.0.0" }
      )
    ).toEqual({ ok: false, reason: "bypass_refused" });
  });
});
